import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createSoxaraWebhookPilot } from "../scripts/soxara-kitchen-webhook-pilot";

test("signed HTTP deliveries reconcile once across retries and receiver restarts",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"soxara-pilot-"));
  const file=join(dir,"pilot.sqlite");
  const pilot={linkId:"fixture-link",amount:1250,currency:"USD",secret:"synthetic-webhook-secret"};
  const payment={id:"fixture-payment",payment_link_id:pilot.linkId,amount:1250,currency:"USD",
    environment:"test",status:"completed"};
  async function withReceiver(run:(url:string)=>Promise<void>) {
    const db=new DatabaseSync(file);
    const server=createSoxaraWebhookPilot(db,pilot).listen(0,"127.0.0.1");
    try {
      await once(server,"listening");
      const address=server.address();
      assert.ok(address && typeof address!=="string");
      await run("http://127.0.0.1:"+address.port+"/webhooks/soxara");
    } finally {
      await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
      db.close();
    }
  }
  async function send(url:string,record=payment,signed=true,delivery="fixture-delivery",age=0) {
    const at=Math.floor(Date.now()/1000)-age;
    const type="payment."+record.status;
    const body=JSON.stringify({type,data:{payment:record}});
    const hash=signed?createHmac("sha256",pilot.secret).update(at+"."+body).digest("hex"):"0".repeat(64);
    return fetch(url,{method:"POST",headers:{"Content-Type":"application/json",
      "Soxara-Signature":"t="+at+",v1="+hash,"Soxara-Event":type,"Soxara-Delivery":delivery},body});
  }
  try {
    await withReceiver(async url=>{
      assert.equal((await send(url,payment,false)).status,400);
      assert.equal((await send(url,payment,true,"fixture-delivery",301)).status,400);
      assert.equal((await send(url,{...payment,environment:"live"})).status,400);
      assert.equal((await send(url,{...payment,currency:"LRD"})).status,400);
      assert.equal((await send(url,{...payment,amount:1249})).status,400);
      assert.equal((await send(url,{...payment,payment_link_id:"other-link"})).status,400);
      assert.deepEqual(await (await send(url,{...payment,status:"failed"})).json(),{result:"pending"});
      const responses=await Promise.all([send(url),send(url)]);
      assert.deepEqual((await Promise.all(responses.map(async r=>(await r.json()).result))).sort(),["applied","duplicate"]);
    });
    await withReceiver(async url=>{
      assert.deepEqual(await (await send(url,payment,true,"new-delivery-id")).json(),{result:"duplicate"});
      assert.equal((await send(url,{...payment,id:"other-payment"})).status,409);
    });
  } finally {await rm(dir,{recursive:true,force:true});}
});
