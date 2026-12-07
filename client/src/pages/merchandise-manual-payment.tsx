import { useEffect, useState, type FormEvent } from "react";

export type MerchandisePaymentInstructions = {token:string;name:string;number:string};
const path="/api/merchandise/payments";
const field="block w-full rounded border p-2";
const button="rounded bg-purple-700 px-4 py-2 text-white disabled:opacity-50";

async function request(route:string,body?:unknown) {
  const response=await fetch(path+route,body===undefined ? undefined : {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  const data=await response.json();
  if (!response.ok || !data.success) throw new Error(data.error || data.message || "Payment request failed.");
  return data;
}

export function MerchandiseReceiptForm({instructions,total,onSubmitted}:{
  instructions:MerchandisePaymentInstructions;total:string;onSubmitted:()=>void;
}) {
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    const file=fields.get("receipt");
    if (!(file instanceof File) || !file.size || file.size>2_097_152) {
      setMessage("Select a JPG, PNG or PDF up to 2 MB.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const receipt=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(",")[1]);
        reader.onerror=()=>reject(new Error("Unable to read the receipt."));
        reader.readAsDataURL(file);
      });
      await request("/receipt",{token:instructions.token,sender:fields.get("sender"),
        reference:fields.get("reference"),type:file.type,receipt});
      onSubmitted();
    } catch(error) {
      setMessage(error instanceof Error?error.message:"Unable to submit receipt.");
    } finally {setBusy(false);}
  }
  return <form onSubmit={submit} className="grid gap-3">
    <p>Transfer exactly US${total} to <strong>{instructions.name} ({instructions.number})</strong>. If you already sent the payment, submit that receipt.</p>
    <label>Payment sender number<input required name="sender" type="tel" className={field}/></label>
    <label>Transaction reference<input required name="reference" maxLength={80} className={field}/></label>
    <label>Receipt up to 2 MB<input required name="receipt" type="file" accept="image/png,image/jpeg,application/pdf" className={field}/></label>
    <button className={button} disabled={busy}>Submit receipt</button>
    {message && <p role="alert">{message}</p>}
  </form>;
}

type ReviewRow = {id:number;order_number:string;total:string;provider:string;recipient_name:string;
  recipient_number:string;sender_number:string;submitted_reference:string};

export function MerchandiseFinanceReview() {
  const [payments,setPayments]=useState<ReviewRow[]>([]);
  const [message,setMessage]=useState("");
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState<number|null>(null);
  async function load() {
    try {setPayments((await request("/staff")).payments);setReady(true);}
    catch(error){setMessage(error instanceof Error?error.message:"Unable to load receipts.");}
  }
  useEffect(()=>{void load();},[]);
  async function approve(event:FormEvent<HTMLFormElement>,payment:ReviewRow) {
    event.preventDefault();
    setBusy(payment.id);
    setMessage("");
    const fields=new FormData(event.currentTarget);
    try {
      await request("/staff/"+payment.id+"/confirm",{reference:fields.get("reference"),
        amount:fields.get("amount"),sender:fields.get("sender"),recipient:fields.get("recipient"),currency:"USD"});
      setPayments(previous=>previous.filter(item=>item.id!==payment.id));
      setMessage("Payment confirmed. The order is ready for fulfillment.");
    } catch(error){setMessage(error instanceof Error?error.message:"Unable to confirm payment.");}
    finally{setBusy(null);}
  }
  return <section className="space-y-4">
    <h2 className="text-xl font-bold">Mobile money verification</h2>
    <button type="button" className={button} onClick={()=>{setMessage("");void load();}}>Refresh receipts</button>
    {message && <p role="status">{message}</p>}
    {ready && !payments.length && <p>No receipts awaiting review.</p>}
    {payments.map(payment=><article key={payment.id} className="space-y-2 rounded-lg border bg-white p-4">
      <h3 className="font-semibold">{payment.order_number} · US${payment.total}</h3>
      <p>{payment.provider==="mtn_money"?"MTN MoMo":"Orange Money"} · {payment.recipient_name} ({payment.recipient_number})</p>
      <p>Submitted reference {payment.submitted_reference} · Sender {payment.sender_number}</p>
      <a className="inline-block underline" href={path+"/staff/"+payment.id+"/receipt"}>Download receipt</a>
      <form className="grid gap-2" onSubmit={event=>void approve(event,payment)}>
        <p>Check the completed incoming transfer in the merchant account and enter the details from that record.</p>
        <label>Merchant transaction reference<input required name="reference" maxLength={80} className={field}/></label>
        <label>Amount received (USD)<input required name="amount" inputMode="decimal" className={field}/></label>
        <label>Sender number<input required name="sender" type="tel" className={field}/></label>
        <label>Receiving number<input required name="recipient" type="tel" className={field}/></label>
        <button disabled={busy!==null} className={button}>Confirm funds received</button>
      </form>
    </article>)}
  </section>;
}
