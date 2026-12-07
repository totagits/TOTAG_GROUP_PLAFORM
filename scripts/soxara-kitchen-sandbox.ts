import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
const linkSchema = z.object({id:identifier,link_code:identifier,amount:z.number().int(),currency:z.string()});
const paymentSchema = z.object({
  id:identifier, payment_link_id:identifier, amount:z.number().int(), currency:z.string(),
  environment:z.literal("test"), status:z.enum(["pending","completed","failed"]),
});
type TestPayment = z.infer<typeof paymentSchema>;
type Checkout = { linkId:string; amount:number; currency:string };

export function matchSoxaraTestPayment(checkout:Checkout,input:unknown) {
  const payment=paymentSchema.parse(input);
  if (payment.payment_link_id!==checkout.linkId || payment.amount!==checkout.amount || payment.currency!==checkout.currency)
    throw new Error("The provider payment did not match the test checkout.");
  return payment;
}

export function readSoxaraTestNotification(raw:Buffer,signature:string,secret:string,nowSeconds:number) {
  const parts=signature.split(",");
  const times=parts.filter(part=>part.startsWith("t="));
  const signatures=parts.filter(part=>part.startsWith("v1="));
  const timestamp=times[0]?.slice(2) ?? "";
  if (!secret || times.length!==1 || !/^\d{1,12}$/.test(timestamp) || Math.abs(nowSeconds-Number(timestamp))>300)
    throw new Error("Invalid notification timestamp.");
  const expected=createHmac("sha256",secret).update(timestamp+".").update(raw).digest();
  if (!signatures.some(part=>{
    const hex=part.slice(3);
    return /^[0-9a-f]{64}$/i.test(hex) && timingSafeEqual(expected,Buffer.from(hex,"hex"));
  })) throw new Error("Invalid notification signature.");
  const event=z.object({
    type:z.enum(["payment.completed","payment.failed"]),
    data:z.object({payment:paymentSchema}),
  }).parse(JSON.parse(raw.toString("utf8")));
  if (event.type!=="payment."+event.data.payment.status) throw new Error("Notification status did not match its event.");
  return event.data.payment;
}

// In-memory pilot ledger. The application database is outside this evaluation.
export function createPilotLedger(checkout:Checkout) {
  let settled:TestPayment|null=null;
  return (input:unknown)=>{
    const payment=matchSoxaraTestPayment(checkout,input);
    if (payment.status!=="completed") return "pending";
    if (settled) {
      if (settled.id!==payment.id) throw new Error("More than one completed payment for the same test order.");
      return "duplicate";
    }
    settled=payment;
    return "applied";
  };
}

function soxaraTestApi(key:string,request:typeof fetch) {
  if (!/^sxm_test_[A-Za-z0-9_-]+$/.test(key)) throw new Error("A Soxara test key is required.");
  return async (path:string,body?:unknown,idempotencyKey?:string) => {
    const response=await request("https://api.soxara.com/v1/api"+path,{
      method:body===undefined?"GET":"POST",
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",
        ...(idempotencyKey?{"X-Idempotency-Key":idempotencyKey}:{})},
      body:body===undefined?undefined:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Soxara sandbox request returned HTTP "+response.status+".");
    return z.object({success:z.literal(true),data:z.unknown()}).parse(await response.json()).data;
  };
}

export async function createSoxaraTestLink(key:string, orderId:string, amount:number, existingLinkId?:string, request:typeof fetch=fetch) {
  const call = soxaraTestApi(key, request);
  // Keep an existing checkout usable and preserve its association with payment notifications.
  const redirect = new URL("https://kitchen-staging.totaggroup.com/catering/kitchen/track");
  redirect.searchParams.set("order", orderId);
  const link = linkSchema.parse(existingLinkId
    ? await call("/payment-links/" + encodeURIComponent(existingLinkId))
    : await call("/payment-links", {
    title:"TOTAG Kitchen sandbox checkout", amount, currency:"USD", accepted_methods:["momo"], metadata:{order_id:orderId},
    redirect_url:redirect.toString(),
  }, orderId));
  if (link.amount !== amount || link.currency !== "USD" || (existingLinkId && link.id !== existingLinkId))
    throw new Error("SoXara checkout did not match the order.");
  return {id:link.id, checkoutUrl:"https://checkout.soxara.com/" + link.link_code};
}

export async function runSoxaraKitchenSandbox(key:string,request:typeof fetch=fetch) {
  const call = soxaraTestApi(key, request);
  const results=[];
  for (const outcome of ["completed","failed"] as const) {
    const orderId=randomUUID();
    const amount=1250;
    const currency="USD";
    const requestBody={title:"TOTAG Kitchen sandbox checkout",amount,currency,accepted_methods:["momo"],metadata:{order_id:orderId}};
    const created=linkSchema.parse(await call("/payment-links",requestBody,orderId));
    const retried=linkSchema.parse(await call("/payment-links",requestBody,orderId));
    if (created.id!==retried.id || created.amount!==amount || created.currency!==currency)
      throw new Error("Sandbox checkout amount, currency or idempotency did not match.");
    const checkout={linkId:created.id,amount,currency};
    const simulation=await call("/payment-links/"+created.id+"/simulate",{method:"momo",outcome});
    const result=z.union([z.object({id:identifier}),z.object({payment:z.object({id:identifier})})]).parse(simulation);
    const paymentId="payment" in result?result.payment.id:result.id;
    const read=matchSoxaraTestPayment(checkout,await call("/payments/"+paymentId));
    if (read.id!==paymentId || read.status!==outcome) throw new Error("The reconciliation lookup did not match the simulation.");
    const apply=createPilotLedger(checkout);
    const first=apply(read), retry=apply(read);
    if (outcome==="completed" ? first!=="applied" || retry!=="duplicate" : first!=="pending" || retry!=="pending")
      throw new Error("Unexpected pilot ledger outcome.");
    results.push({outcome,first,retry});
  }
  return results;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await runSoxaraKitchenSandbox(process.env.SOXARA_TEST_API_KEY ?? "")));
  } catch(error) {
    console.error(error instanceof Error && /^(A Soxara test key|Soxara sandbox request)/.test(error.message)
      ? error.message : "Soxara sandbox evaluation failed. No provider payload was logged.");
    process.exitCode=1;
  }
}
