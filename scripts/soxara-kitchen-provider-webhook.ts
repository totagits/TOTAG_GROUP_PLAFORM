import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { createSoxaraWebhookPilot } from "./soxara-kitchen-webhook-pilot";
import { matchSoxaraTestPayment } from "./soxara-kitchen-sandbox";

const id=z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
const amount=1250;
const currency="USD";

export async function runProviderWebhookPilot(
  key:string, publicOrigin:string, request:typeof fetch=fetch, waitMs=30_000,
) {
  if (!/^sxm_test_[A-Za-z0-9_-]+$/.test(key)) throw new Error("A Soxara test key is required.");
  const publicUrl=new URL(publicOrigin);
  if (publicUrl.protocol!=="https:" || publicUrl.origin!==publicOrigin)
    throw new Error("Supply the public HTTPS origin of the isolated receiver.");
  const endpoint=publicUrl.origin+"/webhooks/soxara";
  async function call(path:string,method:string,body?:unknown,idempotencyKey?:string) {
    const response=await request("https://api.soxara.com/v1/api"+path,{
      method,headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",
        ...(idempotencyKey?{"X-Idempotency-Key":idempotencyKey}:{})},
      body:body===undefined?undefined:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(method+" "+path.split("/")[1]+" returned HTTP "+response.status+".");
    if (method==="DELETE") return null;
    return z.object({success:z.literal(true),data:z.unknown()}).parse(await response.json()).data;
  }

  const directory=await mkdtemp(join(tmpdir(),"totag-soxara-provider-"));
  const db=new DatabaseSync(join(directory,"sandbox.sqlite"));
  let endpointId:string|undefined;
  let server: ReturnType<typeof createSoxaraWebhookPilot>|undefined;
  try {
    const orderId=randomUUID();
    const link=z.object({id,amount:z.literal(amount),currency:z.literal(currency)}).parse(
      await call("/payment-links","POST",{title:"TOTAG Kitchen webhook pilot",amount,currency,
        accepted_methods:["momo"],metadata:{order_id:orderId}},orderId));
    const registration=await call("/webhook-endpoints","POST",{url:endpoint,events:["payment.completed","payment.failed"]},orderId);
    endpointId=z.object({endpoint:z.object({id})}).parse(registration).endpoint.id;
    const {secret}=z.object({secret:z.string().min(1)}).parse(registration);
    server=createSoxaraWebhookPilot(db,{linkId:link.id,amount,currency,secret}).listen(8787,"127.0.0.1");
    await once(server,"listening");

    const ingress=await request(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",
      redirect:"error",signal:AbortSignal.timeout(10_000)});
    if (ingress.status!==400 || (await ingress.json()).error!=="Invalid sandbox notification")
      throw new Error("The public URL did not reach the isolated webhook receiver.");

    const simulation=await call("/payment-links/"+link.id+"/simulate","POST",{method:"momo",outcome:"completed"});
    const payload=z.union([z.object({payment:z.object({id})}),z.object({id})]).parse(simulation);
    const paymentId="payment" in payload?payload.payment.id:payload.id;
    const read=db.prepare("SELECT payment_id,amount,currency FROM pilot_settlements WHERE link_id=?");
    const end=Date.now()+waitMs;
    while (!read.get(link.id) && Date.now()<end) await delay(250);
    const recorded=read.get(link.id);
    if (recorded?.payment_id!==paymentId || recorded.amount!==amount || recorded.currency!==currency)
      throw new Error("No matching signed webhook was recorded before the timeout.");
    const payment=matchSoxaraTestPayment({linkId:link.id,amount,currency},await call("/payments/"+paymentId,"GET"));
    if (payment.id!==recorded.payment_id || payment.status!=="completed")
      throw new Error("The provider lookup did not match the signed webhook.");
    return {webhook:"signature verified",records:1,reconciliation:"matched",amountMinor:amount,currency};
  } finally {
    try {
      if (endpointId) await call("/webhook-endpoints/"+endpointId,"DELETE");
    } catch {
      throw new Error("Soxara did not confirm endpoint cleanup. Remove the temporary test endpoint in Developers → Webhooks.");
    } finally {
      if (server?.listening) {
        server.closeAllConnections();
        await new Promise<void>(resolve=>server!.close(()=>resolve()));
      }
      db.close();
      await rm(directory,{recursive:true,force:true});
    }
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await runProviderWebhookPilot(process.env.SOXARA_TEST_API_KEY ?? "",process.argv[2] ?? "")));
  } catch(error) {
    const message=error instanceof Error?error.message:"";
    console.error(/^(A Soxara test key|Supply the public|(?:GET|POST|DELETE) [a-z-]+ returned HTTP|The public URL|No matching signed|The provider lookup|Soxara did not confirm)/.test(message)
      ? message : "The provider webhook pilot could not complete. No sensitive provider response was logged.");
    process.exitCode=1;
  }
}
