import { kitchenDisplayStatus, kitchenStatusLabel } from "@shared/kitchenFulfillment";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { getApiUrl } from "@/lib/config";
import { kitchenMoney } from "@shared/kitchenCatalog";
import { Copy, Truck, CheckCircle, WalletCards, RefreshCw } from "lucide-react";

type Order = {id:string;status:string;paymentStatus:string;paymentMethod?:string;fulfillment:string;
  items:{name:string;variant:string;quantity:number;unitPriceCents:number|null;sides:string[]}[];
  subtotalCents:number|null;deliveryFeeCents:number|null;totalCents:number|null;
  driverName:string|null;driverPhone:string|null;createdAt:string;
  soxaraCheckoutReady?:boolean;soxaraPaymentId?:string|null;paymentCurrency?:string|null;paymentAmountMinor?:number|null;cblRateDate?:string|null;cblRateSource?:string|null;exchangeRate?:number|null;
  manualPayment?:{merchant_number:string;merchant_name:string;submitted:boolean}|null;
  events:{status:string;note:string|null;at:string}[]};
const commonFlow=["awaiting_quote","awaiting_payment","paid","accepted","preparing","ready"];
const pickupFlow=[...commonFlow,"collected"];
const deliveryFlow=[...commonFlow,"dispatched","delivered"];
function price(n:number|null){return n===null?"To be confirmed":kitchenMoney(n);}
type TrackingReference = {id:string;token:string};
const savedTrackingKey = "totag_kitchen_saved_order";

function readSavedRef(): TrackingReference | null {
  try {
    const saved = JSON.parse(localStorage.getItem(savedTrackingKey) || "null");
    return typeof saved?.id === "string" && typeof saved?.token === "string" ? saved : null;
  } catch {
    return null;
  }
}

function readRef(){
  const q=new URLSearchParams(window.location.search||window.location.hash.split("?")[1]||"");
  const id=q.get("order"),token=q.get("token");
  if(id&&token)return{id,token};
  try{return JSON.parse(sessionStorage.getItem("totag_kitchen_order")||"null") ?? readSavedRef();}catch{return readSavedRef();}
}
function returnedSoxaraPaymentId() {
  return new URLSearchParams(window.location.search).get("soxara_payment_id");
}
async function send(path:string,init?:RequestInit){
  const r=await fetch(getApiUrl("/api/kitchen"+path),{...init,headers:{"Content-Type":"application/json",...init?.headers}});
  const data=await r.json().catch(()=>({success:false,error:"Unexpected server response"}));
  if(!r.ok||!data.success)throw new Error(data.error||"Request failed");
  return data;
}
export default function KitchenTracking(){
  const [ref,setRef]=useState<TrackingReference|null>(null);
  const [savedRef,setSavedRef]=useState(readSavedRef);
  const [trackingMessage,setTrackingMessage]=useState("");
  const [lookup,setLookup]=useState("");const [secret,setSecret]=useState("");
  const [order,setOrder]=useState<Order|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [paymentError,setPaymentError]=useState("");
  const [payment,setPayment]=useState<"card"|"mtn">("mtn");
  const [mtnPhone,setMtnPhone]=useState("");
  const [methods,setMethods]=useState({soxaraLive:false,soxaraSandbox:false,card:false,mtn:false,manualMtn:false,manualOrange:false});
  const [sender,setSender]=useState("");
  const [transaction,setTransaction]=useState("");
  const [receipt,setReceipt]=useState<File|null>(null);
  const [manualMessage,setManualMessage]=useState("");
  const [cbl,setCbl]=useState<{date:string;buying:number;selling:number;sourceUrl:string}|null>(null);
  const [fxWarning,setFxWarning]=useState("Checking CBL exchange rates...");
  const loadCbl=async()=>{try{const rate=await send("/fx");setCbl(rate.cbl);setFxWarning("");}
    catch{setCbl(null);setFxWarning("CBL rates are not currently verifiable. LRD payments are disabled.");}};
  useEffect(()=>{const r=readRef();if(r)setRef(r);
    send("/catalog").then(x=>setMethods(x.payments)).catch(()=>{});
    loadCbl();
  },[]);
  useEffect(()=>{if(!ref)return;let active=true;
    const refresh=async()=>{try{const data=await send("/orders/"+encodeURIComponent(ref.id)+"/track?token="+encodeURIComponent(ref.token));if(active){setOrder(data.order);setError("");}}catch(e:any){if(active)setError(e.message);}};
    const paymentId = returnedSoxaraPaymentId();
    if (paymentId) {
      send("/orders/"+encodeURIComponent(ref.id)+"/verify", {
        method:"POST", body:JSON.stringify({ token:ref.token, soxaraPaymentId:paymentId }),
      }).then(data=>{if(active)setOrder(data.order);}).catch(refresh);
    } else {
      void refresh();
    }
    const t=setInterval(refresh,15000);return()=>{active=false;clearInterval(t);};
  },[ref]);
  function useLookup(e:React.FormEvent){e.preventDefault();setError("");setOrder(null);setRef({id:lookup.trim(),token:secret.trim()});}
  async function verify(){
    if(!ref)return;setLoading(true);
    try{const data=await send("/orders/"+ref.id+"/verify",{method:"POST",body:JSON.stringify({token:ref.token,soxaraPaymentId:returnedSoxaraPaymentId()})});setOrder(data.order);setError("");}
    catch(e:any){setError(e.message);}finally{setLoading(false);}
  }
  async function pay(method: "card" | "mtn" | "soxara_sandbox" | "soxara_live" = payment){
    if(!ref)return;setLoading(true);setPaymentError("");
    try{
      if(method==="mtn" && (!cbl || !order || order.totalCents===null))
        throw new Error("CBL exchange rate cannot be verified. Refresh the CBL rate before paying in LRD.");
      const amount=method==="mtn"&&order?.totalCents!==null&&cbl
        ? Math.round(order!.totalCents*Math.round(cbl.selling*10000)/10000)
        : undefined;
      const data=await send("/orders/"+ref.id+"/pay",{method:"POST",body:JSON.stringify({
        token:ref.token,method,phone:mtnPhone,expectedLrdAmountMinor:amount,
        cblDate:method==="mtn"?cbl?.date:undefined,cblSellingRate:method==="mtn"?cbl?.selling:undefined
      })});
      if(data.checkoutUrl){
        if(method==="soxara_live") sessionStorage.setItem("totag_kitchen_order", JSON.stringify(ref));
        window.location.assign(data.checkoutUrl);
        return;
      }
      await verify();
      setError(data.message||"Payment initiated. Confirm the prompt on your phone, then verify payment.");
    }catch(e:any){setPaymentError(e.message);}finally{setLoading(false);}
  }
  async function manualPayment(method?: "mtn_manual" | "orange_manual") {
    if (!ref) return;
    setLoading(true);
    setManualMessage("");
    try {
      const path = "/orders/"+encodeURIComponent(ref.id);
      if (method) {
        await send(path+"/manual-payment",{method:"POST",body:JSON.stringify({token:ref.token,method})});
      } else {
        if (!receipt || receipt.size > 2_097_152) throw new Error("Select a JPG, PNG or PDF up to 2 MB.");
        const encoded = await new Promise<string>((resolve,reject)=>{
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = () => reject(new Error("Unable to read the receipt file."));
          reader.readAsDataURL(receipt);
        });
        await send(path+"/manual-payment/receipt",{method:"POST",body:JSON.stringify({
          token:ref.token,sender,reference:transaction,type:receipt.type,receipt:encoded,
        })});
      }
      const tracked = await send(path+"/track?token="+encodeURIComponent(ref.token));
      setOrder(tracked.order);
    } catch (err) {
      setManualMessage(err instanceof Error ? err.message : "Unable to update payment.");
    } finally {
      setLoading(false);
    }
  }
  function rememberTracking() {
    if (!ref || !order) return;
    try {
      localStorage.setItem(savedTrackingKey, JSON.stringify(ref));
      setSavedRef(ref);
      setTrackingMessage("Tracking saved. You can reopen Track an order in this browser.");
    } catch {
      setTrackingMessage("This browser could not save tracking. Copy your private link to keep it.");
    }
  }

  function forgetTracking() {
    try {
      localStorage.removeItem(savedTrackingKey);
      setSavedRef(null);
      setTrackingMessage("Saved tracking removed from this browser.");
    } catch {
      setTrackingMessage("This browser could not remove saved tracking.");
    }
  }

  function copyLink(){
    if(!ref)return;
    const url=window.location.origin+"/catering/kitchen/track?order="+encodeURIComponent(ref.id)+"&token="+encodeURIComponent(ref.token);
    navigator.clipboard?.writeText(url).then(()=>setError("Private tracking link copied. Keep it secure.")).catch(()=>setError("Unable to copy automatically."));
  }
  return <div className="min-h-screen bg-[#fffaf0]"><Header/>
    <header className="bg-green-900 text-white p-8 text-center"><img src="/images/totag-logo.png" className="w-20 h-20 object-contain bg-white rounded-xl p-1 mx-auto" alt="TOTAG"/><h1 className="text-3xl font-black mt-3">TOTAG Kitchen Order Tracking</h1>
      <p className="text-green-100 mt-1">See your quotation, payment verification, kitchen progress and delivery status.</p></header>
    <main className="max-w-3xl mx-auto px-4 py-10">
      {!ref&&<form onSubmit={useLookup} className="bg-white p-6 rounded-2xl border space-y-3">
        <p className="font-bold">Open your private order tracking link, or enter the two details saved when you ordered.</p>
        <input className="border rounded-lg p-3 w-full" required placeholder="Order ID" value={lookup} onChange={e=>setLookup(e.target.value)}/>
        <input className="border rounded-lg p-3 w-full" required placeholder="Private tracking token" value={secret} onChange={e=>setSecret(e.target.value)}/>
        <button className="rounded-xl bg-green-800 text-white px-5 py-3 font-bold">Track order</button>
      </form>}
      {savedRef && !order && <button type="button" onClick={forgetTracking} className="mt-3 text-sm underline">Remove saved tracking</button>}
      {trackingMessage && <p role="status" className="my-3 text-sm">{trackingMessage}</p>}
      {error&&<p role="status" className="my-4 p-4 rounded-lg bg-amber-50 text-amber-900 border border-amber-200">{error}</p>}
      {ref&&!order&&!error&&<p className="text-center p-6">Loading order...</p>}
      {ref&&order&&<div className="space-y-5">
        <section className="bg-white rounded-2xl shadow border p-6">
          <div className="flex gap-3 justify-between items-start"><div><span className="text-xs uppercase font-bold text-orange-700">Order reference</span>
            <p className="font-mono break-all text-sm">{order.id}</p><h2 className="font-black text-2xl text-green-950 capitalize mt-2">{kitchenStatusLabel(order.status,order.fulfillment)}</h2></div>
            <button onClick={copyLink} className="border rounded-xl p-2 text-sm" title="Copy private tracking link"><Copy size={18}/></button>
          </div>
          <div className="mt-4 flex flex-wrap gap-3 text-sm">
            {savedRef?.id !== ref.id || savedRef.token !== ref.token ?
              <button type="button" onClick={rememberTracking} className="underline">Save tracking on this browser</button> :
              <button type="button" onClick={forgetTracking} className="underline">Remove saved tracking</button>}
          </div>
          <div className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-2">{(order.fulfillment==="pickup"?pickupFlow:deliveryFlow).map((step,i)=>{
            const flow=order.fulfillment==="pickup"?pickupFlow:deliveryFlow;
            const current=flow.indexOf(kitchenDisplayStatus(order)),active=current>=i;
            return <div key={step} className={"rounded-lg px-2 py-3 text-xs font-bold text-center "+(active?"bg-green-800 text-white":"bg-gray-100 text-gray-500")}>{kitchenStatusLabel(step,order.fulfillment)}</div>;
          })}</div>
        </section>
        <section className="rounded-2xl bg-white border p-6">
          <h3 className="font-bold text-xl mb-3">Order details</h3>
          <div className="divide-y">{order.items.map((item,i)=><div key={i} className="py-2 flex justify-between gap-3 text-sm"><div><strong>{item.name}</strong> · {item.variant} × {item.quantity}
            {!!item.sides.length&&<div className="text-gray-500">{item.sides.join(", ")}</div>}</div><strong>{price(item.unitPriceCents===null?null:item.unitPriceCents*item.quantity)}</strong></div>)}</div>
          <div className="pt-4 text-sm space-y-2">
            <div className="flex justify-between"><span>Food and juices</span><strong>{price(order.subtotalCents)}</strong></div>
            <div className="flex justify-between"><span>{order.fulfillment==="delivery"?"Delivery fee":"Pickup"}</span><strong>{price(order.deliveryFeeCents)}</strong></div>
            <div className="flex justify-between text-lg border-t pt-3 font-black"><span>Total (USD)</span><strong>{price(order.totalCents)}</strong></div>
            {order.paymentCurrency==="LRD"&&order.paymentAmountMinor!=null?
              <div className="flex justify-between text-lg font-bold text-green-800"><span>Paid or pending (LRD)</span><strong>L$ {(order.paymentAmountMinor/100).toFixed(2)}</strong></div>
            :cbl&&order.totalCents!==null?
              <div className="flex justify-between text-lg font-bold text-green-800"><span>CBL indicative LRD total</span><strong>L$ {(Math.round(order.totalCents*Math.round(cbl.selling*10000)/10000)/100).toFixed(2)}</strong></div>
            :<p className="text-amber-900 text-sm">LRD equivalent requires a verified official CBL rate.</p>}
            {order.cblRateDate&&order.exchangeRate?
              <p className="text-xs text-green-800">Checkout rate fixed at L$ {order.exchangeRate.toFixed(4)} / US$1 (CBL selling, published {order.cblRateDate}). <a className="underline" target="_blank" rel="noopener noreferrer" href={order.cblRateSource||"https://www.cbl.org.lr/research/buying-selling-rates?page=0"}>CBL source</a></p>
            :cbl&&<p className="text-xs text-gray-600">CBL selling rate L$ {cbl.selling.toFixed(4)} / US$1, published {cbl.date}. <a className="underline" href={cbl.sourceUrl} target="_blank" rel="noopener noreferrer">Verify rate</a>. Final amount confirmed when you initiate payment.</p>}
          </div>
        </section>
        {order.status==="awaiting_quote"&&<section aria-labelledby="kitchen-payment-heading" className="rounded-2xl border border-orange-200 bg-white p-5 shadow-sm">
          <h3 id="kitchen-payment-heading" className="flex items-center gap-2 text-xl font-black text-green-950"><WalletCards size={23} aria-hidden="true"/> Payment & checkout</h3>
          <p className="mt-2 rounded-lg bg-orange-50 p-3 font-bold text-orange-900">Step 1: Awaiting TOTAG's final quotation</p>
          <p className="mt-3 text-sm text-gray-700">Your order was saved successfully. You have already completed the customer information form. For delivery, a Kitchen manager must confirm the delivery fee and final total before payment opens. No money has been charged.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-3" aria-label="Payment process">
            <div className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm"><strong className="block text-orange-900">1. Confirm quotation</strong><span className="text-gray-700">In progress</span></div>
            <div className="rounded-xl border p-3 text-sm"><strong className="block text-gray-800">2. Choose payment</strong><span className="text-gray-600">Available after approval</span></div>
            <div className="rounded-xl border p-3 text-sm"><strong className="block text-gray-800">3. Verify payment</strong><span className="text-gray-600">Required before food preparation</span></div>
          </div>
          <p className="mt-4 text-sm font-semibold text-green-950">Supported checkout methods (subject to activation)</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border bg-gray-50 p-3 text-sm"><strong>MTN Mobile Money (LRD)</strong><p className="mt-1 text-gray-600">{methods.mtn?"Payment option enabled; final quote required first.":"Merchant payment setup not yet activated."}</p></div>
            <div className="rounded-lg border bg-gray-50 p-3 text-sm"><strong>Debit / credit card (USD)</strong><p className="mt-1 text-gray-600">{methods.card?"Payment option enabled; final quote required first.":"Merchant payment setup not yet activated."}</p></div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button type="button" onClick={verify} disabled={loading} className="rounded-xl bg-green-800 px-4 py-3 font-bold text-white disabled:opacity-50"><RefreshCw className="mr-2 inline" size={17} aria-hidden="true"/> Check for final quote</button>
            <a href="https://wa.me/231777511391" className="text-sm font-bold text-green-800 underline">Contact TOTAG about this quote</a>
          </div>
        </section>}
        {order.status==="awaiting_payment"&&<section className="bg-white rounded-2xl border p-6 space-y-3">
          <h3 className="font-black text-xl"><WalletCards className="inline"/> Secure checkout — final quotation approved</h3>
          <p className="text-sm text-gray-700">Review the confirmed total above and choose an activated payment provider. Kitchen starts your order after TOTAG confirms the payment.</p>
          {order.soxaraPaymentId && <p className="text-sm">SoXara payment reference <span className="font-mono">{order.soxaraPaymentId}</span></p>}
          {order.manualPayment ? (
            <div className="space-y-3">
              {order.manualPayment.submitted ? (
                <p role="status">Receipt received. Finance will check the merchant account before Kitchen starts your order.</p>
              ) : (
                <form className="grid gap-3" onSubmit={e=>{e.preventDefault();void manualPayment();}}>
                  <p>Send exactly <strong>{price(order.paymentAmountMinor ?? null)} USD</strong> to <strong>{order.manualPayment.merchant_name}</strong> at <strong>{order.manualPayment.merchant_number}</strong>.</p>
                  <p className="text-sm">If you already transferred funds, submit the receipt for that transfer.</p>
                  <label>Number used to send payment<input required type="tel" autoComplete="tel" className="block w-full rounded border p-2" value={sender} onChange={e=>setSender(e.target.value)}/></label>
                  <label>Transaction reference<input required maxLength={80} className="block w-full rounded border p-2" value={transaction} onChange={e=>setTransaction(e.target.value)}/></label>
                  <label>Receipt (JPG, PNG or PDF, up to 2 MB)<input required type="file" accept="image/jpeg,image/png,application/pdf" className="block w-full" onChange={e=>setReceipt(e.target.files?.[0] ?? null)}/></label>
                  <button disabled={loading} className="rounded-lg bg-green-800 px-4 py-2 text-white disabled:opacity-50">Submit receipt for review</button>
                </form>
              )}
            </div>
          ) : order.paymentMethod==="soxara_live" ?
            <p role="status">{order.paymentStatus==="failed"
              ? "SoXara reported an unsuccessful payment. Reopen checkout to retry."
              : order.soxaraCheckoutReady
                ? "Awaiting payment confirmation from SoXara."
                : "Checkout has not opened yet. Reopen SoXara checkout to continue."}</p> :
            order.paymentStatus==="failed" && order.paymentMethod==="soxara_sandbox" ?
            <><p role="status">SoXara reported that the test payment failed. You can reopen the test checkout or refresh to check for a later confirmation.</p>
              <button disabled={loading} onClick={verify} className="rounded-lg bg-green-700 text-white px-4 py-2">Refresh payment status</button></> :
            order.paymentStatus==="pending"? <><p>{order.paymentMethod==="soxara_sandbox" ? "Waiting for SoXara to confirm this test payment." : "Payment request sent; do not start a duplicate payment."}</p>
            <button disabled={loading} onClick={verify} className="rounded-lg bg-green-700 text-white px-4 py-2">{order.paymentMethod==="mtn" ? "Verify payment with provider" : "Refresh payment status"}</button></>:
            methods.soxaraLive ? null : <><div className="space-y-2"><label className="flex gap-2 items-center"><input type="radio" checked={payment==="mtn"} disabled={!methods.mtn} onChange={()=>setPayment("mtn")}/> MTN Mobile Money (LRD) {!methods.mtn&&"(not activated)"}</label>
              <label className="flex gap-2 items-center"><input type="radio" checked={payment==="card"} disabled={!methods.card} onChange={()=>setPayment("card")}/> Credit/debit card (USD) {!methods.card&&"(not activated)"}</label></div>
              {payment==="mtn"&&<><input className="border rounded-xl p-3 w-full" placeholder="MTN MoMo number: 231XXXXXXXXX" value={mtnPhone} onChange={e=>setMtnPhone(e.target.value)}/>
                {cbl&&order.totalCents!==null?<p className="bg-amber-50 border border-amber-200 p-3 rounded-lg text-sm font-semibold">MTN will request LRD {(Math.round(order.totalCents*Math.round(cbl.selling*10000)/10000)/100).toFixed(2)} at the official CBL selling rate L$ {cbl.selling.toFixed(4)} / US$1, published {cbl.date}. Approve only if the phone prompt shows this exact amount.</p>
                :<p className="bg-amber-50 border border-amber-200 p-3 rounded-lg text-sm text-amber-800">{fxWarning} <button className="underline" type="button" onClick={loadCbl}>Retry CBL verification</button></p>}</>}
              <button disabled={loading||!(payment==="mtn"?methods.mtn&&!!cbl:methods.card)} onClick={()=>void pay()} className="rounded-xl bg-orange-600 text-white font-bold px-5 py-3 disabled:opacity-40">Pay {payment==="mtn"&&cbl&&order.totalCents!==null?"L$ "+(Math.round(order.totalCents*Math.round(cbl.selling*10000)/10000)/100).toFixed(2):"US"+price(order.totalCents)} securely</button>
              {!methods.soxaraSandbox&&!methods.card&&!methods.mtn&&!methods.manualMtn&&!methods.manualOrange&&<p className="text-sm text-red-700">Digital payments are not yet configured. TOTAG will activate verified providers before accepting payment.</p>}</>}
          {methods.soxaraLive && (order.paymentStatus==="unpaid" || order.paymentMethod==="soxara_live") && (
            <button disabled={loading} onClick={()=>void pay("soxara_live")}
              className="rounded-lg bg-green-800 text-white font-bold px-5 py-3 disabled:opacity-50">
              {order.paymentMethod==="soxara_live" ? "Reopen SoXara checkout" : "Pay with SoXara"}
            </button>
          )}
          {methods.soxaraSandbox && (order.paymentStatus==="unpaid" ||
            ((order.paymentStatus==="pending" || order.paymentStatus==="failed") && order.paymentMethod==="soxara_sandbox")) && (
            <button disabled={loading} onClick={()=>void pay("soxara_sandbox")}
              className="rounded-lg border border-green-800 px-4 py-2">Open SoXara test checkout (no real money)</button>
          )}
          {order.paymentStatus==="unpaid" && !methods.soxaraLive && (methods.manualMtn || methods.manualOrange) && (
            <div className="flex flex-wrap gap-2 border-t pt-3">
              {methods.manualMtn && <button disabled={loading} onClick={()=>void manualPayment("mtn_manual")} className="rounded-lg border border-green-800 px-4 py-2">Transfer with MTN MoMo (USD)</button>}
              {methods.manualOrange && <button disabled={loading} onClick={()=>void manualPayment("orange_manual")} className="rounded-lg border border-green-800 px-4 py-2">Transfer with Orange Money (USD)</button>}
            </div>
          )}
          {paymentError && <p role="alert" className="text-sm text-red-700">{paymentError}</p>}
          {manualMessage && <p role="alert" className="text-sm text-red-700">{manualMessage}</p>}
        </section>}
        {order.fulfillment==="delivery"&&(order.status==="dispatched"||order.status==="delivered")&&<section className="bg-green-50 rounded-2xl p-5 border border-green-200">
          <h3 className="font-black"><Truck className="inline"/> Delivery update</h3>
          <p>{order.driverName?("Assigned courier: "+order.driverName):"Courier details will be shared when available."} {order.driverPhone&&<a href={"tel:"+order.driverPhone} className="underline">{order.driverPhone}</a>}</p>
          <p className="text-sm text-gray-700 mt-2">Tracking is milestone-based; live courier GPS is not currently enabled.</p>
        </section>}
        <section className="rounded-2xl border bg-white p-6"><h3 className="font-bold text-lg mb-3"><CheckCircle className="inline text-green-700"/> Progress history</h3>
          <ol className="border-l-2 border-green-300 pl-4 space-y-3">{order.events.map((ev,i)=><li key={i}><strong className="capitalize">{kitchenStatusLabel(ev.status,order.fulfillment)}</strong> <span className="text-xs text-gray-500">{new Date(ev.at).toLocaleString()}</span><p className="text-sm">{ev.note||""}</p></li>)}</ol>
          <button onClick={verify} disabled={loading} className="mt-4 px-4 py-2 border rounded-lg text-green-900"><RefreshCw className="inline" size={16}/> Refresh status</button></section>
      </div>}
      <div className="text-center mt-7"><Link href="/catering/kitchen" className="text-green-800 underline font-bold">Back to TOTAG Kitchen menu</Link></div>
    </main><Footer/></div>;
}
