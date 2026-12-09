import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { pool } from '../server/db';
import { hashPassword } from '../server/core/passwords';
import { registerRoutes } from '../server/routes';
import { CBL_RATES_URL, clearCblCacheForTests } from '../server/cblRates';

const app = express();
app.use(express.json());
const server = await registerRoutes(app);

try {
  const password = 'synthetic-operations-fixture';
  const hash = await hashPassword(password);
  await pool.query(`
    INSERT INTO users (username, password, role, department) VALUES
      ('farm-member', $1, 'staff', 'farm'),
      ('merchant-gm', $1, 'General Manager', 'tgm'),
      ('merchant-sales', $1, 'sales_team', 'tgm'),
      ('hq-manager', $1, 'general_manager', 'corporate'),
      ('old-insecure', $2, 'general_manager', 'tgm')
  `, [hash, password]);

  await pool.query(`
    INSERT INTO catering_staff (username, password, first_name, last_name, email, role)
    VALUES ('shared-fixture', $1, 'Shared', 'Fixture', 'shared@example.invalid', 'account_manager')
  `, [hash]);
  const roster = JSON.stringify([
    { firstName: 'Shared', lastName: 'Fixture', sourceRole: 'account_manager', subsidiary: 'farm', role: 'admin' },
    { firstName: 'Shared', lastName: 'Fixture', sourceRole: 'account_manager', subsidiary: 'merchandise', role: 'sales_team' },
  ]);
  const provision = (mode: string) => execFileSync(process.execPath, [
    'node_modules/tsx/dist/cli.mjs', 'scripts/link-operations-staff.ts', mode,
  ], { input: roster, encoding: 'utf8' });
  assert.match(provision('--check'), /Rehearsed 2 new staff assignments/);
  assert.match(provision('--apply'), /Applied 2 new staff assignments/);
  assert.match(provision('--apply'), /Applied 0 new staff assignments/);

  await pool.query(`
    INSERT INTO orders (order_number, customer_name, customer_phone, status, subtotal, total, delivery_option)
    VALUES ('QA-SHARED-ORDER', 'Synthetic Private Name', '000000000', 'confirmed', 10, 10, 'pickup')
  `);

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = (path: string, cookie?: string, init?: RequestInit) =>
    fetch(address + path, { ...init, headers: { ...(cookie ? { cookie } : {}), ...init?.headers } });
  const login = (username: string, workspace: string, input = password) =>
    request('/api/auth/login', undefined, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, workspace, password: input }),
    });
  async function signIn(username: string, workspace: string) {
    const response = await login(username, workspace);
    assert.equal(response.status, 200, await response.clone().text());
    const setCookie = response.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(body.user.username, username);
    assert.equal(Object.hasOwn(body.user, 'password'), false);
    return setCookie.split(';')[0];
  }

  for (const path of ['/api/farm/livestock', '/api/tgm/inventory', '/api/orders', '/api/deliveries', '/api/creditors']) {
    assert.equal((await request(path)).status, 401, path);
  }
  assert.equal((await login('old-insecure', 'merchant')).status, 401);
  assert.equal((await login('hq-manager', 'tgm')).status, 401);
  assert.equal((await login('farm-member', 'tgm')).status, 401);
  assert.equal((await login('farm-member', 'farm', 'wrong fixture password')).status, 401);

  const sharedFarm = await signIn('shared-fixture', 'farm');
  const sharedMerch = await signIn('shared-fixture', 'merchant');
  assert.equal((await request('/api/farm/livestock', sharedFarm)).status, 200);
  assert.equal((await request('/api/tgm/wholesale-orders', sharedFarm)).status, 403);
  assert.equal((await request('/api/tgm/wholesale-orders', sharedMerch)).status, 200);
  assert.equal((await request('/api/tgm/inventory', sharedMerch)).status, 403);
  assert.equal((await request('/api/farm/livestock', sharedMerch)).status, 403);
  await pool.query("UPDATE catering_staff SET is_active = false WHERE username = 'shared-fixture'");
  assert.equal((await request('/api/farm/livestock', sharedFarm)).status, 401);
  assert.equal((await request('/api/tgm/wholesale-orders', sharedMerch)).status, 401);

  const farm = await signIn('farm-member', 'farm');
  const merchant = await signIn('merchant-gm', 'merchant');
  const sales = await signIn('merchant-sales', 'tgm');
  assert.equal((await request('/api/farm/livestock', farm)).status, 200);
  assert.equal((await request('/api/tgm/inventory', farm)).status, 403);
  assert.equal((await request('/api/auth/session?workspace=tgm', farm)).status, 403);
  assert.equal((await request('/api/farm/livestock', merchant)).status, 403);
  assert.equal((await request('/api/tgm/inventory', merchant)).status, 200);
  assert.equal((await request('/api/tgm/inventory', sales)).status, 403);
  assert.equal((await request('/api/tgm/wholesale-orders', sales)).status, 200);
  assert.equal((await request('/api/orders', merchant)).status, 200);
  assert.equal((await request('/api/auth/session?workspace=merchant', merchant)).status, 200);
  assert.equal((await request('/api/auth/logout', merchant, {
    method: 'POST', headers: { origin: 'https://other.example.invalid' },
  })).status, 403);
  assert.equal((await request('/api/orders', merchant)).status, 200);

  await pool.query(`
    INSERT INTO products (sku, name, category, price, stock_quantity, status, supplier_info)
    VALUES ('QA-PUBLISHED', 'Synthetic published item', 'Test', 25, 2, 'active', '{"private":true}'),
           ('QA-HIDDEN', 'Synthetic inactive item', 'Test', 10, 1, 'inactive', '{}'),
           ('QA-UNAVAILABLE', 'Synthetic unavailable item', 'Test', 20, 3, 'out_of_stock', '{}'),
           ('QA-QUOTATION', 'Synthetic quotation item', 'Test', 35, 3, 'quote_only', '{}')
  `);
  const catalog = await request('/api/merchandise/catalog');
  assert.equal(catalog.status, 200);
  assert.equal(catalog.headers.get('cache-control'), 'no-store');
  const items = (await catalog.json()).products;
  assert.deepEqual(items.map((item: { sku: string }) => item.sku), ['QA-PUBLISHED', 'QA-QUOTATION', 'QA-UNAVAILABLE']);
  assert.equal(items[0].inStock, true);
  assert.equal(items[1].inStock, false);
  assert.equal(items[1].quoteOnly, true);
  assert.equal(items[1].price, null);
  assert.equal(items[1].wholeSalePrice, null);
  assert.equal(items[2].quoteOnly, false);
  const quoteCheckout = await request('/api/orders', undefined, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cartItems: [{ id: items[1].id }] }),
  });
  assert.equal(quoteCheckout.status, 409);
  assert.equal(items[0].price, '25.00');
  assert.equal(Object.hasOwn(items[0], 'supplierInfo'), false);
  assert.equal(Object.hasOwn(items[0], 'stockQuantity'), false);
  assert.equal((await request('/api/admin/products')).status, 401);

  const publication='/api/admin/products/publication';
  const publish=(body:object,cookie?:string)=>request(publication,cookie,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  });
  const priceDate=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(Date.now()-86400000));
  const originalFetch=globalThis.fetch;
  globalThis.fetch=(input,init)=>String(input)===CBL_RATES_URL?Promise.resolve(new Response(
    `<table><tr><td>${priceDate}</td><td>L$164.0000 / US$1</td><td>L$165.1200 / US$1</td></tr></table>`,
  )):originalFetch(input,init);
  try {
    const png={type:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfcwAAAAASUVORK5CYII='};
    const draft={sku:'QA-USD-ROTATION',name:'Synthetic USD product',category:'Test',description:'Synthetic fixture',
      specifications:'Test dimensions',price:'35.00',currency:'USD',stockQuantity:1,imageUrl:null,quoteOnly:false,
      featured:true,featureSlot:null,mediaMode:'spin',images:[png,png,png,png]};
    assert.equal((await publish(draft)).status,401);
    assert.equal((await publish(draft,sales)).status,403);
    assert.equal((await publish({...draft,images:[png]},merchant)).status,400);
    assert.equal((await publish({...draft,images:[{...png,data:Buffer.from('not an actual image').toString('base64')}]},merchant)).status,400);
    const created=await publish(draft,merchant);
    assert.equal(created.status,201,await created.clone().text());
    const {product}=await created.json();
    const expanded=(await (await request('/api/merchandise/catalog')).json()).products.find((row:{id:number})=>row.id===product.id);
    assert.equal(expanded.price,'5779.20');
    assert.equal(expanded.usdPrice,'35.00');
    assert.equal(expanded.cblRate,'165.1200');
    assert.equal(expanded.mediaUrls.length,4);
    assert.equal(Object.hasOwn(expanded,'images'),false);
    const media=await request(expanded.mediaUrls[0]);
    assert.equal(media.status,200);
    assert.equal(media.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await media.arrayBuffer()),Buffer.from(png.data,'base64'));
    const upload=randomUUID();
    const encoded=JSON.stringify(draft.images);
    const stage=(index:number,payload:string,cookie=merchant)=>request(publication+'/upload/'+upload+'/'+index,cookie,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload}),
    });
    assert.equal((await stage(0,encoded.slice(0,128),sales)).status,403);
    assert.equal((await stage(0,encoded.slice(0,128))).status,204);
    assert.equal((await stage(0,encoded.slice(0,128))).status,204);
    const saveUpload=()=>request(publication+'/'+product.id,merchant,{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...draft,featured:false,images:undefined,upload:{id:upload,parts:2}})});
    assert.equal((await saveUpload()).status,400);
    assert.equal((await stage(1,encoded.slice(128))).status,204);
    const edit=await saveUpload();
    assert.equal(edit.status,200);
    assert.equal((await pool.query('SELECT 1 FROM public.merchandise_catalog_upload_parts WHERE upload_id=$1',[upload])).rowCount,0);
    await pool.query("UPDATE public.products SET status='inactive' WHERE id=$1",[product.id]);
    assert.equal((await request(expanded.mediaUrls[0])).status,404);
  } finally { globalThis.fetch=originalFetch;clearCblCacheForTests(); }

  const publicOrder = await request('/api/orders/QA-SHARED-ORDER');
  assert.equal(publicOrder.status, 200);
  assert.equal(publicOrder.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await publicOrder.json(), {
    success: true,
    order: { orderNumber: 'QA-SHARED-ORDER', status: 'confirmed', estimatedDelivery: null },
    delivery: null,
  });
  assert.equal((await request('/api/customer/orders')).status, 503);
  assert.equal((await request('/api/farm/market/products')).status, 200);

  const quoteBase = '/api/tgm/quote-requests';
  const customerQuote = quoteBase + '/customer';
  const staffQuote = quoteBase + '/staff';
  const send = (path: string, cookie: string | undefined, body: object) => request(path, cookie, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const newQuote = { id: randomUUID(), offer: 'Dryers', brief: 'Forty kilograms of fruit per batch' };
  assert.equal((await send(customerQuote, undefined, newQuote)).status, 401);
  assert.equal((await request(staffQuote)).status, 401);
  assert.equal((await request(staffQuote, farm)).status, 403);
  const customerSession = await send(customerQuote + '/session', undefined, {});
  assert.equal(customerSession.status, 204);
  const quoteCookie = customerSession.headers.get('set-cookie')!.split(';')[0];
  const secondSession = await send(customerQuote + '/session', undefined, {});
  const anotherCustomer = secondSession.headers.get('set-cookie')!.split(';')[0];
  const productQuote={id:randomUUID(),productId:items[1].id,brief:'Synthetic in-app product quotation'};
  assert.equal((await send(customerQuote,quoteCookie,productQuote)).status,201);
  assert.equal((await (await request(customerQuote+'/'+productQuote.id,quoteCookie)).json()).request.offer,'Synthetic quotation item');
  assert.equal((await send(customerQuote,quoteCookie,{...productQuote,id:randomUUID(),productId:items[0].id})).status,400);
  assert.equal((await send(customerQuote, quoteCookie, newQuote)).status, 201);
  assert.equal((await send(customerQuote, quoteCookie, newQuote)).status, 200);
  const cPath = customerQuote + '/' + newQuote.id;
  const sPath = staffQuote + '/' + newQuote.id;
  assert.equal((await request(cPath, anotherCustomer)).status, 404);
  assert.equal((await send(sPath + '/reply', merchant, { id: randomUUID(), body: 'Not assigned' })).status, 403);
  assert.equal((await send(sPath + '/claim', merchant, {})).status, 200);
  assert.equal((await request(sPath, sales)).status, 404);
  const staffReply = { id: randomUUID(), body: 'How much space do you have?' };
  assert.equal((await send(sPath + '/reply', merchant, staffReply)).status, 200);
  assert.equal((await send(sPath + '/reply', merchant, staffReply)).status, 200);
  assert.equal((await send(cPath + '/reply', quoteCookie, { id: randomUUID(), body: 'Two meters of floor space' })).status, 200);
  const thread = await (await request(cPath, quoteCookie)).json();
  assert.deepEqual(thread.messages.map((message: { body: string }) => message.body), [staffReply.body, 'Two meters of floor space']);
  const terms = {
    expectedVersion: 0, lineItems: [{ description: 'Dryer unit', quantity: 2, unitCents: 35000 }],
    scope: 'Supply and installation', delivery: 'Two weeks', paymentTerms: 'Invoice after confirmation',
    expiresOn: '2099-01-01',
  };
  assert.equal((await send(sPath + '/issue', merchant, terms)).status, 200);
  assert.equal((await send(sPath + '/issue', merchant, terms)).status, 409);
  assert.equal((await send(sPath + '/issue', merchant, { ...terms, expectedVersion: 1 })).status, 200);
  assert.equal((await send(cPath + '/accept', quoteCookie, { version: 1 })).status, 409);
  assert.equal((await send(cPath + '/accept', quoteCookie, { version: 2 })).status, 200);
  assert.equal((await send(cPath + '/accept', quoteCookie, { version: 2 })).status, 200);
  const accepted = await (await request(cPath, quoteCookie)).json();
  assert.equal(accepted.request.accepted_version, 2);
  assert.equal(accepted.request.handoff_kind, 'order');
  assert.equal(Number(accepted.versions[0].total_cents), 70000);
  assert.equal(accepted.canReply, true);

  await pool.query("UPDATE users SET role = 'sales_team' WHERE username = 'merchant-gm'");
  assert.equal((await request('/api/tgm/inventory', merchant)).status, 403);
  await pool.query("UPDATE users SET is_active = false WHERE username = 'farm-member'");
  assert.equal((await request('/api/farm/livestock', farm)).status, 401);

  assert.equal((await request('/api/auth/logout', merchant, { method: 'POST' })).status, 200);
  assert.equal((await request('/api/orders', merchant)).status, 401);
} finally {
  if (server.listening) {
    await new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
  await pool.end();
}
