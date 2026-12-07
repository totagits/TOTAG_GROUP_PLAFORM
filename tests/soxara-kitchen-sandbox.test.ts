import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import { createPilotLedger, createSoxaraTestLink, readSoxaraTestNotification, runSoxaraKitchenSandbox } from "../scripts/soxara-kitchen-sandbox";

const checkout={linkId:"test-link",amount:1250,currency:"USD"};
const payment={id:"test-payment",payment_link_id:checkout.linkId,amount:checkout.amount,currency:"USD",environment:"test",status:"completed"};

test("reconciles a sandbox payment exactly once and rejects mismatched records",()=>{
  const apply=createPilotLedger(checkout);
  assert.equal(apply({...payment,status:"failed"}),"pending");
  assert.throws(()=>apply({...payment,amount:1299}),/did not match/);
  assert.throws(()=>apply({...payment,currency:"LRD"}),/did not match/);
  assert.throws(()=>apply({...payment,payment_link_id:"other-link"}),/did not match/);
  assert.throws(()=>apply({...payment,environment:"live"}));
  assert.equal(apply(payment),"applied");
  assert.equal(apply(payment),"duplicate");
  assert.throws(()=>apply({...payment,id:"second-payment"}),/More than one/);
});

test("authenticates raw notifications and handles retries using the provider payment ID",()=>{
  const now=1800000000, secret="disposable-pilot-secret";
  const raw=Buffer.from(JSON.stringify({type:"payment.completed",data:{payment}}));
  const hash=createHmac("sha256",secret).update(now+".").update(raw).digest("hex");
  const signature="t="+now+",v1="+hash;
  const apply=createPilotLedger(checkout);
  assert.equal(apply(readSoxaraTestNotification(raw,signature,secret,now)),"applied");
  assert.equal(apply(readSoxaraTestNotification(raw,signature,secret,now)),"duplicate");
  assert.throws(()=>readSoxaraTestNotification(Buffer.concat([raw,Buffer.from(" ")]),signature,secret,now),/signature/);
  assert.throws(()=>readSoxaraTestNotification(raw,signature,secret,now+301),/timestamp/);
});

test("sandbox probe reuses link creation keys and checks completed and failed reconciliation",async()=>{
  const links=new Map<string,{id:string;link_code:string;amount:number;currency:string}>();
  const seen=new Map<string,unknown>();
  const request:typeof fetch=async (url,init)=>{
    assert.equal(new URL(String(url)).origin,"https://api.soxara.com");
    const path=new URL(String(url)).pathname;
    const headers=new Headers(init?.headers);
    const body=init?.body ? JSON.parse(String(init.body)) : {};
    if (path.endsWith("/payment-links")) {
      const key=headers.get("X-Idempotency-Key")!;
      assert.ok(key);
      assert.deepEqual(body.accepted_methods,["momo"]);
      const link=links.get(key) ?? {id:"test-link-"+links.size,link_code:"PL-TEST",amount:body.amount,currency:body.currency};
      links.set(key,link);
      return Response.json({success:true,data:link});
    }
    if (path.endsWith("/simulate")) {
      const linkId=path.split("/").at(-2)!;
      assert.equal(body.method,"momo");
      const id="payment-"+body.outcome;
      seen.set(id,{...payment,id,payment_link_id:linkId,status:body.outcome});
      return Response.json({success:true,data:{id}});
    }
    return Response.json({success:true,data:seen.get(path.split("/").at(-1)!)});
  };
  await assert.rejects(()=>runSoxaraKitchenSandbox("sxm_live_placeholder",request),/test key/);
  assert.deepEqual(await runSoxaraKitchenSandbox("sxm_test_synthetic",request),[
    {outcome:"completed",first:"applied",retry:"duplicate"},
    {outcome:"failed",first:"pending",retry:"pending"},
  ]);
  assert.equal(links.size,2);
});

test("creates hosted checkout for the exact Kitchen order total and reuses its idempotency key", async () => {
  const request: typeof fetch = async (url, init) => {
    assert.equal(String(url), "https://api.soxara.com/v1/api/payment-links");
    assert.equal(new Headers(init?.headers).get("X-Idempotency-Key"), "order-123");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.amount, 2500);
    assert.equal(body.currency, "USD");
    assert.deepEqual(body.metadata, {order_id:"order-123"});
    assert.equal(body.redirect_url, "https://kitchen-staging.totaggroup.com/catering/kitchen/track?order=order-123");
    return Response.json({success:true,data:{id:"test-link",link_code:"PL-TEST",amount:2500,currency:"USD"}});
  };
  const expected = {id:"test-link",checkoutUrl:"https://checkout.soxara.com/PL-TEST"};
  assert.deepEqual(await createSoxaraTestLink("sxm_test_synthetic", "order-123", 2500, undefined, request), expected);
  assert.deepEqual(await createSoxaraTestLink("sxm_test_synthetic", "order-123", 2500, undefined, request), expected);
  await assert.rejects(() => createSoxaraTestLink("sxm_live_synthetic", "order-123", 2500, undefined, request), /test key/);

  const readExisting: typeof fetch = async (url, init) => {
    assert.equal(String(url), "https://api.soxara.com/v1/api/payment-links/test-link");
    assert.equal(init?.method, "GET");
    return Response.json({success:true,data:{id:"test-link",link_code:"PL-TEST",amount:2500,currency:"USD"}});
  };
  assert.deepEqual(await createSoxaraTestLink("sxm_test_synthetic", "order-123", 2500, "test-link", readExisting), expected);
  await assert.rejects(() => createSoxaraTestLink("sxm_test_synthetic", "order-123", 2501, "test-link", readExisting), /match the order/);
});
