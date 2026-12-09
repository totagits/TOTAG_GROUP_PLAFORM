import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { registerCustomerAccounts, type CustomerMail } from '../server/customerAccounts';
import { registerMerchandiseRfqs } from '../server/merchandiseRfqs';
import { deliverQuoteNotification } from '../server/merchandiseQuoteNotifications';
import { registerOperationsSessions } from '../server/operationsSessions';
import { pool } from '../server/db';

const mail: Parameters<CustomerMail>[0][] = [];
const deliver: CustomerMail = async message => { mail.push(message); return true; };
const app = express();
app.use(express.json());
registerCustomerAccounts(app, deliver);
registerOperationsSessions(app);
registerMerchandiseRfqs(app);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
function request(path: string, body?: object, cookie?: string, site = origin) {
  return fetch(origin + '/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: { origin: site, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const quotes = '/tgm/quote-requests';
const accounts = quotes + '/account';
const guest = quotes + '/customer';
const staffQuotes = quotes + '/staff';
const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0];
const email = 'account-a@example.invalid';
const password = 'synthetic-customer-fixture';
const draft = { id: randomUUID(), offer: 'School benches', brief: 'Legacy bench request' };

async function verify(response: Response, status: number) {
  assert.equal(response.status, status, await response.clone().text());
  return response;
}

async function emailCode(address: string, purpose: 'register' | 'reset') {
  await verify(await request(accounts + '/email-code', { email: address, purpose }), 204);
  const last = mail.at(-1)!;
  assert.equal(last.to, address);
  const code = /<strong>([A-Za-z0-9_-]{22})<\/strong>/.exec(last.htmlContent)?.[1];
  assert.ok(code);
  return code;
}

try {
  delete process.env.TOTAG_CUSTOMER_ACCOUNTS;
  const legacy = cookieOf(await verify(await request(guest + '/session', {}), 204));
  await verify(await request(guest, draft, legacy), 201);
  await verify(await request(guest + '/' + draft.id + '/reply', { id: randomUUID(), body: 'Original guest message' }, legacy), 200);
  process.env.TOTAG_CUSTOMER_ACCOUNTS = 'true';
  await verify(await request(guest, { ...draft, id: randomUUID() }, legacy), 401);
  await verify(await request(guest + '/legacy', {}, legacy), 401);
  await verify(await request(accounts + '/session', undefined, undefined, 'https://unrelated.example.invalid'), 403);
  await verify(await request(accounts + '/email-code', { email, purpose: 'register' }, undefined, 'https://unrelated.example.invalid'), 403);

  const create = { email, purpose: 'register', name: 'Browser Customer', password };
  const code = await emailCode(email, 'register');
  await verify(await request(accounts + '/password', { ...create, code: 'invalid_verifier_code1' }), 400);
  const signup = await verify(await request(accounts + '/password', { ...create, code }), 200);
  assert.match(signup.headers.get('set-cookie')!, /HttpOnly/i);
  const customer = cookieOf(signup);
  await verify(await request(accounts + '/password', { ...create, code }), 400);

  const otherEmail = 'account-b@example.invalid';
  const otherCode = await emailCode(otherEmail, 'register');
  const other = cookieOf(await verify(await request(accounts + '/password', { ...create, email: otherEmail, code: otherCode }), 200));
  await verify(await request(guest + '/' + draft.id, undefined, customer), 404);
  assert.deepEqual(await (await request(guest + '/legacy', undefined, customer)).json(), { available: false });
  assert.deepEqual(await (await request(guest + '/legacy', undefined, customer + '; ' + legacy)).json(), { available: true });
  assert.deepEqual(await (await request(guest + '/legacy', {}, customer + '; ' + legacy)).json(), { linked: 1 });
  assert.deepEqual(await (await request(guest + '/legacy', {}, other + '; ' + legacy)).json(), { linked: 0 });
  await verify(await request(guest + '/' + draft.id, undefined, other), 404);

  const device = cookieOf(await verify(await request(accounts + '/login', { email: email.toUpperCase(), password }), 200));
  const restored = await (await verify(await request(guest + '/' + draft.id, undefined, device), 200)).json();
  assert.equal(restored.messages[0].author, 'Customer');
  assert.equal(restored.messages[0].body, 'Original guest message');
  await verify(await request(guest + '/' + draft.id, undefined, device, 'https://unrelated.example.invalid'), 403);

  const sales = cookieOf(await verify(await request('/auth/login', {
    username: 'merchant-sales', password: 'synthetic-operations-fixture', workspace: 'tgm',
  }), 200));
  await verify(await request(staffQuotes + '/' + draft.id + '/claim', {}, sales), 200);
  const reply = { id: randomUUID(), body: 'Synthetic staff reply' };
  await verify(await request(staffQuotes + '/' + draft.id + '/reply', reply, sales), 200);
  await verify(await request(staffQuotes + '/' + draft.id + '/reply', reply, sales), 200);
  const offer = {
    expectedVersion: 0, lineItems: [{ description: 'Bench', quantity: 1, unitCents: 10000 }],
    scope: 'One bench', delivery: 'Pickup', paymentTerms: 'Agreed at handoff', expiresOn: '2099-12-31',
  };
  await verify(await request(staffQuotes + '/' + draft.id + '/issue', offer, sales), 200);
  await verify(await request(staffQuotes + '/' + draft.id + '/issue', { ...offer, expectedVersion: 1 }, sales), 200);
  await verify(await request(guest + '/' + draft.id + '/accept', { version: 1 }, device), 409);
  const accepted = await Promise.all([
    request(guest + '/' + draft.id + '/accept', { version: 2 }, device),
    request(guest + '/' + draft.id + '/accept', { version: 2 }, device),
  ]);
  const [firstAcceptance, retriedAcceptance] = await Promise.all(accepted.map(async response => (await verify(response, 200)).json()));
  assert.equal(firstAcceptance.id, retriedAcceptance.id);
  const download = '/' + draft.id + '/accepted-quotation.pdf';
  const file = await verify(await request(guest + download, undefined, device), 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.equal(file.headers.get('cache-control'), 'no-store');
  assert.match(file.headers.get('content-disposition')!, /TGM-Q-\d{4}-\d{6,}\.pdf/);
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
  assert.deepEqual(Buffer.from(await (await verify(await request(staffQuotes + download, undefined, sales), 200)).arrayBuffer()), bytes);
  await verify(await request(guest + download, undefined, other), 404);
  await verify(await request(guest + download), 401);

  const failSend: CustomerMail = async () => false;
  assert.equal(await deliverQuoteNotification(failSend), true);
  assert.equal((await pool.query(`SELECT 1 FROM public.merchandise_quote_notifications
    WHERE rfq_id=$1 AND attempts=1 AND sent_at IS NULL AND next_attempt_at>now()`, [draft.id])).rowCount, 1);
  await pool.query('UPDATE public.merchandise_quote_notifications SET next_attempt_at=now() WHERE rfq_id=$1', [draft.id]);
  const mailStart = mail.length;
  for (let index = 0; index < 4; index++) assert.equal(await deliverQuoteNotification(deliver), true);
  assert.equal(await deliverQuoteNotification(deliver), false);
  assert.equal(mail.slice(mailStart).filter(message => message.subject.includes('reply')).length, 1);
  const formal = mail.slice(mailStart).filter(message => message.subject.startsWith('Accepted TOTAG Merchandise quotation'));
  assert.equal(formal.length, 1);
  assert.deepEqual(formal[0].attachments?.[0].content, bytes);
  assert.equal(formal[0].requireAttachments, true);
  for (const notice of mail.slice(mailStart)) {
    assert.equal(notice.to, email);
    assert.match(notice.htmlContent, /https:\/\/totaggroup\.com\/general-merchandise\?view=quotes&amp;request=/);
    assert.ok(!notice.htmlContent.includes(reply.body));
  }

  // Rehearse an acceptance already on record before documents were available.
  await pool.query('DELETE FROM public.merchandise_accepted_quotations WHERE handoff_id=$1', [firstAcceptance.id]);
  const historical = await (await verify(await request(staffQuotes + '/' + draft.id + '/archive', {}, sales), 200)).json();
  const repeatedArchive = await (await verify(await request(guest + '/' + draft.id + '/archive', {}, device), 200)).json();
  assert.match(historical.quotationNumber, /^TGM-Q-/);
  assert.deepEqual(historical, repeatedArchive);
  assert.equal(await deliverQuoteNotification(deliver), false);

  await pool.query(`INSERT INTO public.users(username,password,role,department)
    SELECT fixture.username,u.password,fixture.role,fixture.department
    FROM public.users u CROSS JOIN (VALUES
      ('quote-gm','general_manager','merchandise'), ('quote-backup','Sales Team','tgm'),
      ('quote-finance','finance_hr','tgm'), ('quote-delivery','delivery_staff','merchandise'),
      ('quote-other','sales_team','corporate')
    ) AS fixture(username,role,department) WHERE u.username='merchant-sales'`);
  const staffLogin = async (username: string) => cookieOf(await verify(await request('/auth/login', {
    username, password:'synthetic-operations-fixture', workspace:'tgm',
  }),200));
  const gm = await staffLogin('quote-gm');
  const backup = await staffLogin('quote-backup');
  const finance = await staffLogin('quote-finance');
  const delivery = await staffLogin('quote-delivery');
  const register = staffQuotes + '/accepted';
  const entry = register + '/' + draft.id;
  // Simulate deployment against the dedicated CI database before the handoff migration has been applied.
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.DATABASE_URL === 'postgresql://operations_test:operations_test@127.0.0.1:5432/operations_test') {
    assert.equal((await pool.query('SELECT 1 FROM public.merchandise_handoff_activity LIMIT 1')).rowCount,0);
    await pool.query('DROP TABLE public.merchandise_handoff_activity');
  }
  const original = await (await verify(await request(entry,undefined,gm),200)).json();
  assert.equal(original.record.quotation_number,historical.quotationNumber);
  assert.equal(original.finance.total_cents,'10000');
  assert.equal(original.fulfillment.items[0].quantity,1);
  assert.equal(original.canOpenConversation,false);
  assert.equal((await (await verify(await request(register + '?q=' + historical.quotationNumber,undefined,backup),200)).json()).records.length,1);
  const beforeReassign = Buffer.from(await (await verify(await request(entry + '/quotation.pdf',undefined,backup),200)).arrayBuffer());
  await verify(await request(entry,undefined,finance),404);
  await verify(await request(entry,undefined,delivery),404);
  await verify(await request(entry + '/quotation.pdf',undefined,finance),404);
  await verify(await request(entry + '/quotation.pdf',undefined,other),401);
  await verify(await request(staffQuotes + '/' + draft.id,undefined,backup),404);
  const backupId = original.assignees.find((person: {name:string}) => person.name === 'quote-backup').id;
  assert.ok(!original.assignees.some((person: {name:string}) => person.name === 'quote-other'));
  const reassignment = { action:'assign', assignee:backupId, expectedAssignee:original.record.assigned_to };
  await verify(await request(entry,reassignment,sales),403);
  await verify(await request(entry,reassignment,gm),200);
  await verify(await request(entry,reassignment,gm),200);
  const transferred = await (await verify(await request(entry,undefined,backup),200)).json();
  assert.equal(transferred.canOpenConversation,true);
  assert.equal(transferred.history.length,1);
  assert.equal(transferred.history[0].assignee,'quote-backup');
  const followUp = { id:randomUUID(), body:'Synthetic follow-up from the backup representative' };
  await verify(await request(staffQuotes + '/' + draft.id + '/reply',followUp,sales),404);
  await verify(await request(staffQuotes + '/' + draft.id + '/reply',followUp,backup),200);
  const next = (stage: string) => ({ action:'advance',stage });
  await verify(await request(entry,next('completed'),backup),409);
  await verify(await request(entry,next('finance'),backup),200);
  const financeView = await (await verify(await request(entry,undefined,finance),200)).json();
  assert.equal(financeView.fulfillment,null);
  assert.equal(financeView.finance.total_cents,'10000');
  assert.equal(financeView.canDownload,false);
  await verify(await request(entry,undefined,delivery),404);
  await verify(await request(entry,next('fulfillment'),finance),200);
  const deliveryView = await (await verify(await request(entry,undefined,delivery),200)).json();
  assert.equal(deliveryView.finance,null);
  assert.deepEqual(deliveryView.fulfillment.items,[{ description:'Bench',quantity:1 }]);
  await verify(await request(entry + '/quotation.pdf',undefined,delivery),404);
  await verify(await request(entry,next('completed'),delivery),200);
  assert.deepEqual(Buffer.from(await (await verify(await request(entry + '/quotation.pdf',undefined,gm),200)).arrayBuffer()),beforeReassign);

  await verify(await request(accounts + '/logout', {}, device), 204);
  await verify(await request(guest + '/' + draft.id, undefined, device), 401);
  const reset = await emailCode(email, 'reset');
  await verify(await request(accounts + '/password', {
    email, purpose: 'reset', code: reset, password: 'synthetic-changed-customer-password',
  }), 200);
  await verify(await request(guest + '/' + draft.id, undefined, customer), 401);
  await verify(await request(accounts + '/login', { email, password }), 401);
  console.log('Customer registration, recovery, quote privacy, cross-device history, and mail delivery passed.');
} finally {
  await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.end();
}
