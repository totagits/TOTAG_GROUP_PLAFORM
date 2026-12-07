import { useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";

const path="/api/merchandise/customer";
const button="rounded bg-purple-700 px-4 py-2 font-medium text-white disabled:opacity-50";

export async function merchandiseAccountRequest(route:string,body?:unknown) {
  const response=await fetch(path+route,body===undefined ? undefined : {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  });
  if (response.status===401) return null;
  const data=await response.json();
  if (!response.ok || !data.success) throw new Error(data.error || "Customer account request failed.");
  return data;
}

type Account = {email:string;orders:{order_number:string;total:string;status:string;payment_status:string}[]};

export default function MerchandiseAccount() {
  const [account,setAccount]=useState<Account|null>(null);
  const [verifyToken,setVerifyToken]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get("verify"));
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);

  useEffect(()=>{
    if (verifyToken) {
      window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);
      return;
    }
    merchandiseAccountRequest("/orders").then(setAccount)
      .catch(error=>setMessage(error instanceof Error?error.message:"Unable to load your orders."));
  },[verifyToken]);

  async function run(operation:()=>Promise<void>) {
    setBusy(true);
    setMessage("");
    try {await operation();}
    catch(error){setMessage(error instanceof Error?error.message:"Customer account request failed.");}
    finally{setBusy(false);}
  }

  function requestLink(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email=new FormData(event.currentTarget).get("email");
    void run(async()=>{
      await merchandiseAccountRequest("/link",{email});
      setMessage("If an account exists for that address, check your inbox for a sign-in link.");
    });
  }

  return <main className="mx-auto max-w-2xl space-y-4 px-5 py-8">
    <Link className="underline" href="/general-merchandise">Back to General Merchandise</Link>
    <h1 className="text-2xl font-bold">{account ? "Your Merchandise orders" : "Merchandise customer account"}</h1>
    {verifyToken ? <button className={button} disabled={busy} onClick={()=>void run(async()=>{
      await merchandiseAccountRequest("/verify",{token:verifyToken});
      setVerifyToken(null);
    })}>Verify email and continue</button>
      : account ? <div className="space-y-4">
        <p>{account.email}</p>
        {account.orders.length ? <ul className="grid gap-3">{account.orders.map(order=>
          <li key={order.order_number} className="rounded border p-3">
            <strong>{order.order_number} · US${order.total}</strong>
            <p>Order {order.status} · Payment {order.payment_status}</p>
          </li>)}</ul> : <p>No orders linked to this account.</p>}
        <button className={button} disabled={busy} onClick={()=>void run(async()=>{
          await merchandiseAccountRequest("/logout",{});
          setAccount(null);
        })}>Sign out</button>
      </div> : <form onSubmit={requestLink} className="grid gap-3">
        <label>Email address <input className="block w-full rounded border p-2" type="email" name="email" required autoComplete="email"/></label>
        <button className={button} disabled={busy}>Email a sign-in link</button>
      </form>}
    {message && <p role="status">{message}</p>}
  </main>;
}
