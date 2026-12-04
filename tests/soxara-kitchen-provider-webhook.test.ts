import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import { runProviderWebhookPilot } from "../scripts/soxara-kitchen-provider-webhook";

test("provider pilot matches a signed delivery and deletes its endpoint",async()=>{
  const origin="https://totag-test.example";
  const secret="synthetic-endpoint-secret";
  const payment={id:"test-payment",payment_link_id:"test-link",amount:1250,currency:"USD",environment:"test",status:"completed"};
  let removed=0;
  const mock:typeof fetch=async(input,init)=>{
    const url=new URL(String(input));
    if (url.origin===origin) {
      assert.equal(init?.headers instanceof Headers?init.headers.get("Authorization"):undefined,undefined);
      return fetch("http://127.0.0.1:8787"+url.pathname,init);
    }
    assert.equal(url.origin,"https://api.soxara.com");
    if(url.pathname.endsWith("/payment-links")) return Response.json({success:true,data:{id:"test-link",amount:1250,currency:"USD"}});
    if(url.pathname.endsWith("/webhook-endpoints")) {
      assert.equal(JSON.parse(String(init?.body)).url,origin+"/webhooks/soxara");
      return Response.json({success:true,data:{endpoint:{id:"test-endpoint"},secret}});
    }
    if(url.pathname.endsWith("/simulate")) {
      const at=Math.floor(Date.now()/1000);
      const body=JSON.stringify({type:"payment.completed",data:{payment}});
      const signature=createHmac("sha256",secret).update(at+"."+body).digest("hex");
      const delivered=await fetch("http://127.0.0.1:8787/webhooks/soxara",{method:"POST",headers:{
        "Content-Type":"application/json","Soxara-Signature":"t="+at+",v1="+signature,
        "Soxara-Event":"payment.completed","Soxara-Delivery":"test-delivery",
      },body});
      assert.deepEqual(await delivered.json(),{result:"applied"});
      return Response.json({success:true,data:{id:payment.id}});
    }
    if(url.pathname.endsWith("/payments/test-payment")) return Response.json({success:true,data:payment});
    assert.equal(init?.method,"DELETE");
    assert.ok(url.pathname.endsWith("/webhook-endpoints/test-endpoint"));
    removed++;
    return new Response(null,{status:204});
  };
  await assert.rejects(()=>runProviderWebhookPilot("sxm_live_synthetic",origin,mock),/test key/);
  assert.deepEqual(await runProviderWebhookPilot("sxm_test_synthetic",origin,mock),{
    webhook:"signature verified",records:1,reconciliation:"matched",amountMinor:1250,currency:"USD",
  });
  assert.equal(removed,1);
});
