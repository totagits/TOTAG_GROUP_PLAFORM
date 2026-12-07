import assert from "node:assert/strict";
import test from "node:test";
import express from "express";

test("verified customer accounts claim only authorized Merchandise orders",async()=>{
  const dbUrl=new URL(process.env.TGM_SETUP_TEST_DATABASE_URL ?? "postgres://invalid");
  assert.equal(dbUrl.hostname,"127.0.0.1");
  assert.equal(dbUrl.pathname,"/tgm_setup_test");
  process.env.DATABASE_URL=dbUrl.href;
  const origin="https://merchandise.test";
  process.env.TGM_CUSTOMER_ORIGIN=origin;
  const {pool}=await import("../server/db");
  const {storage}=await import("../server/storage");
  const {createMerchandiseCustomersRouter}=await import("../server/merchandiseCustomers");
  const {merchandiseCustomerSession}=await import("../server/merchandiseCustomerIdentity");
  const sent:{email:string;url:string}[]=[];
  const app=express().use(express.json());
  app.post("/test-checkout",async(req,res)=>{
    const account=await merchandiseCustomerSession(req);
    res.json(await storage.createOrder(req.body,account));
  });
  app.use(createMerchandiseCustomersRouter(async(email,url)=>{sent.push({email,url});}));
  const server=app.listen(0,"127.0.0.1");
  try {
    await new Promise<void>(resolve=>server.once("listening",resolve));
    const address=server.address();
    assert.ok(address && typeof address!=="string");
    const call=(path:string,body?:unknown,cookie?:string,requestOrigin=origin)=>fetch("http://127.0.0.1:"+address.port+path,{
      method:body===undefined?"GET":"POST",headers:{Origin:requestOrigin,"Content-Type":"application/json",...(cookie?{Cookie:cookie}:{})},
      body:body===undefined?undefined:JSON.stringify(body),
    });
    const {rows:[product]}=await pool.query("INSERT INTO products(sku,name,category,price,stock_quantity) VALUES('customer-demo','Product','Test','10.07',10) RETURNING id");
    const checkout={customerInfo:{firstName:"Test",lastName:"Buyer",phone:"231770000008",address:"Test Street",city:"Monrovia",email:"Buyer@example.test"},
      cartItems:[{id:product.id,quantity:1}],paymentMethod:"cash",deliveryOption:"pickup"};
    const create=async(body=checkout,cookie?:string)=>{
      const response=await call("/test-checkout",body,cookie);
      assert.equal(response.status,200);
      return response.json();
    };
    const first=await create();
    const unclaimed=await create();
    const noEmail=await create({...checkout,customerInfo:{...checkout.customerInfo,email:""}});
    assert.equal(noEmail.checkoutToken,null);
    assert.equal((await pool.query("SELECT id FROM merchandise_customer_accounts")).rowCount,0);
    assert.equal((await call("/orders")).status,401);
    assert.equal((await call("/link",{checkoutToken:"0".repeat(43)})).status,200);
    assert.equal(sent.length,0);
    assert.equal((await call("/link",{checkoutToken:first.checkoutToken},undefined,"https://wrong.test")).status,403);
    assert.equal((await call("/link",{checkoutToken:first.checkoutToken})).status,200);
    assert.equal(sent[0].email,"buyer@example.test");
    assert.equal((await call("/link",{checkoutToken:first.checkoutToken})).status,200);
    assert.equal(sent.length,1);
    const token=(index:number)=>new URL(sent[index].url).hash.slice(8);
    const responses=await Promise.all([call("/verify",{token:token(0)}),call("/verify",{token:token(0)})]);
    assert.deepEqual(responses.map(response=>response.status).sort(),[200,400]);
    const cookie=responses.find(response=>response.ok)!.headers.get("set-cookie")!.split(";")[0];
    assert.match(cookie,/^__Host-tgm-customer=/);
    const orders=async(session:string)=>(await (await call("/orders",undefined,session)).json()).orders.map((row:{order_number:string})=>row.order_number);
    assert.deepEqual(await orders(cookie),[first.orderNumber]);
    const legacyOrders=await storage.getOrdersByCustomer(checkout.customerInfo.phone,"Test Buyer");
    assert.ok(!legacyOrders.some(order=>order.orderNumber===first.orderNumber || order.orderNumber===unclaimed.orderNumber));
    const returning=await create(checkout,cookie);
    assert.equal(returning.checkoutToken,null);
    const other=await create({...checkout,customerInfo:{...checkout.customerInfo,email:"other@example.test"}},cookie);
    assert.ok(other.checkoutToken);
    assert.deepEqual(await orders(cookie),[returning.orderNumber,first.orderNumber]);
    assert.equal((await call("/logout",{},cookie)).status,200);
    assert.equal((await call("/orders",undefined,cookie)).status,401);
    assert.equal((await call("/link",{email:"buyer@example.test"})).status,200);
    const login=await call("/verify",{token:token(1)});
    assert.equal(login.status,200);
    assert.deepEqual(await orders(login.headers.get("set-cookie")!.split(";")[0]),[returning.orderNumber,first.orderNumber]);
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    await pool.end();
  }
});
