import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcrypt";
import express from "express";

test("staff independently verify Merchandise receipts and apply each transfer once", async()=>{
  const dbUrl=new URL(process.env.TGM_SETUP_TEST_DATABASE_URL ?? "postgres://invalid");
  assert.equal(dbUrl.hostname,"127.0.0.1");
  assert.equal(dbUrl.pathname,"/tgm_setup_test");
  process.env.DATABASE_URL=dbUrl.href;
  const origin="https://merchandise.test";
  process.env.TGM_STAFF_ORIGIN=origin;
  process.env.TGM_STAFF_SESSION_SECRET="disposable-merchandise-test-secret-bigger-than-32";
  process.env.TGM_MANUAL_MTN_NAME="Synthetic merchant";
  process.env.TGM_MANUAL_MTN_NUMBER="231770000001";
  const {pool}=await import("../server/db");
  const {storage}=await import("../server/storage");
  const {merchandiseStaffLogin}=await import("../server/merchandiseStaff");
  const {default:payments}=await import("../server/merchandisePayments");
  const app=express().use(express.json());
  app.post("/login",merchandiseStaffLogin);
  app.use(payments);
  const server=app.listen(0,"127.0.0.1");
  try {
    await new Promise<void>(resolve=>server.once("listening",resolve));
    const address=server.address();
    assert.ok(address && typeof address!=="string");
    const request=(route:string,body?:unknown,cookie?:string)=>fetch("http://127.0.0.1:"+address.port+route,{
      method:body===undefined?"GET":"POST",headers:{Origin:origin,"Content-Type":"application/json",...(cookie?{Cookie:cookie}:{})},
      body:body===undefined?undefined:JSON.stringify(body),
    });
    const {rows:[product]}=await pool.query("INSERT INTO products(sku,name,category,price,stock_quantity) VALUES('payment-demo','Product','Test','10.07',10) RETURNING id");
    const password="synthetic-user-password";
    const hash=await bcrypt.hash(password,10);
    const {rows:[finance]}=await pool.query("INSERT INTO users(username,password,role,department) VALUES('payment-reviewer',$1,'Finance','tgm') RETURNING id",[hash]);
    await pool.query("INSERT INTO users(username,password,role,department) VALUES('payment-sales',$1,'Sales Team','tgm')",[hash]);
    const login=async(username:string)=>{
      const response=await request("/login",{username,password});
      assert.equal(response.status,200);
      return response.headers.get("set-cookie")!.split(";")[0];
    };
    const cookie=await login("payment-reviewer");
    const sales=await login("payment-sales");
    const checkout={customerInfo:{firstName:"Test",lastName:"Buyer",phone:"231770000008",address:"Test Street",city:"Monrovia"},
      cartItems:[{id:product.id,quantity:1}],paymentMethod:"mtn_money",deliveryOption:"pickup"};
    const first=await storage.createOrder(checkout);
    const second=await storage.createOrder(checkout);
    assert.equal(first.manualPayment.number,"231770000001");
    assert.equal(second.order.total,"10.07");
    const receipt="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRfkAAAAASUVORK5CYII=";
    const proof={reference:"demo-transfer",sender:"231770000008",type:"image/png",receipt};
    assert.equal((await request("/receipt",{...proof,token:"0".repeat(43)})).status,409);
    assert.equal((await request("/receipt",{...proof,token:first.manualPayment.token,receipt:"AAAA"})).status,400);
    for(const order of [first,second]){
      assert.equal((await request("/receipt",{...proof,token:order.manualPayment.token})).status,201);
      assert.equal(await storage.updateDeliveryStatus(order.trackingNumber,"delivered"),undefined);
    }
    assert.equal((await request("/receipt",{...proof,token:first.manualPayment.token})).status,201);
    assert.equal((await request("/receipt",{...proof,reference:"different-reference",token:first.manualPayment.token})).status,409);
    const approve=(orderId:number,amount:string,session=cookie)=>request("/staff/"+orderId+"/confirm",{
      reference:proof.reference,sender:proof.sender,recipient:"231770000001",amount,currency:"USD",
    },session);
    assert.equal((await request("/staff",undefined,sales)).status,403);
    assert.equal((await approve(first.order.id,"10.07",sales)).status,403);
    assert.equal((await approve(first.order.id,"10.06")).status,409);
    const queue=await (await request("/staff",undefined,cookie)).json();
    assert.equal(queue.payments.length,2);
    const download=await request("/staff/"+first.order.id+"/receipt",undefined,cookie);
    assert.match(download.headers.get("content-disposition") ?? "",/^attachment/);
    assert.equal(Buffer.from(await download.arrayBuffer()).toString("base64"),receipt);
    const results=await Promise.all([approve(first.order.id,"10.07"),approve(second.order.id,"10.07")]);
    assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
    const winner=results[0].status===200?first:second;
    const loser=winner===first?second:first;
    assert.equal((await pool.query("SELECT payment_status FROM orders WHERE id=$1",[winner.order.id])).rows[0].payment_status,"paid");
    assert.equal((await pool.query("SELECT payment_status FROM orders WHERE id=$1",[loser.order.id])).rows[0].payment_status,"pending");
    assert.equal((await pool.query("SELECT confirmed_by FROM merchandise_manual_payments WHERE order_id=$1",[winner.order.id])).rows[0].confirmed_by,finance.id);
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM payments WHERE transaction_id='DEMO-TRANSFER'")).rows[0].count,1);
    assert.equal((await storage.updateDeliveryStatus(winner.trackingNumber,"in_transit")).status,"in_transit");
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    await pool.end();
  }
});
