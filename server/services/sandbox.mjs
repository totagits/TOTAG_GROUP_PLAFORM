import { randomUUID } from "node:crypto";
import { verifySoxaraSignature } from "../soxaraPayments.ts";
export const sandboxReady = () => /^sxm_test_[A-Za-z0-9_-]+$/.test(process.env.SERVICE_SOXARA_TEST_KEY || "");
export async function simulate(db,actor,request=fetch) {
  if (!sandboxReady()) throw Error("Test key unavailable");
  const key=process.env.SERVICE_SOXARA_TEST_KEY;
  for (const expected of ["failed","completed"]) {
    const id=randomUUID();
    await db.query("INSERT INTO service_simulations(id,actor,expected,created) VALUES($1,$2,$3,$4)",[id,actor,expected,Date.now()]);
    const post=async (path,body)=>{
      const response=await request("https://api.soxara.com/v1/api/payment-links"+path,{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
        headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","X-Idempotency-Key":"services-test-"+id+(path?"-simulate":"")},
        body:JSON.stringify(body)
      });
      if (!response.ok) throw Error("Test API HTTP "+response.status);
      const data=await response.json();
      if (!data.success) throw Error("Test API refused");
      return data.data;
    };
    let result;
    try {
      const link=await post("",{title:"TOTAG sandbox "+expected,amount:1500,currency:"USD"});
      if (!/^[a-zA-Z0-9_-]{1,200}$/.test(link?.id||"") || link.amount!==1500 || link.currency!=="USD" || (link.environment && link.environment!=="test")) throw Error("Unexpected test response");
      await db.query("UPDATE service_simulations SET link=$1 WHERE id=$2",[link.id,id]);
      const data=await post("/"+link.id+"/simulate",{method:"momo",outcome:expected});
      const payment=data?.payment??data;
      result=payment?.environment==="test" && payment.status===expected && payment.payment_link_id===link.id ? expected : "Submitted";
    } catch(e) {result=/^Test API HTTP [0-9]{3}$/.test(e.message)?e.message:"Unconfirmed";}
    await db.query("UPDATE service_simulations SET result=$1 WHERE id=$2",[result,id]);
  }
}
export async function sandboxNotice(pool,raw,sig,secret) {
  verifySoxaraSignature(raw,sig,secret,Math.floor(Date.now()/1000));
  const event=JSON.parse(raw.toString("utf8")),p=event?.data?.payment;
  if (p?.environment!=="test") return false;
  if (["failed","completed"].includes(p.status)&&event.type==="payment."+p.status&&p.currency==="USD"&&p.amount===1500&&p.payment_link_id===event.data.link?.id)
    await pool.query("UPDATE service_simulations SET signed_result=$1 WHERE link=$2 AND expected=$1",[p.status,p.payment_link_id]);
  return true;
}
