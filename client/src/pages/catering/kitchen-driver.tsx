import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { cateringSessionHeaders, getApiUrl } from "@/lib/config";

type Delivery = {
  id: string;
  customer_name: string;
  phone: string;
  delivery_address: string | null;
  status: "ready" | "dispatched";
};

async function deliveryRequest(path = "", status?: "dispatched" | "delivered") {
  const token = localStorage.getItem("catering_token");
  if (!token) throw new Error("Sign in to see your assigned deliveries.");
  const response = await fetch(getApiUrl("/api/kitchen/driver/orders" + path), {
    method: status ? "PATCH" : "GET",
    headers: { ...cateringSessionHeaders(token), "Content-Type": "application/json" },
    body: status ? JSON.stringify({ status }) : undefined,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) throw new Error(body?.error ?? "Delivery request failed.");
  return body;
}

export default function KitchenDriver() {
  const [, navigate] = useLocation();
  const [orders, setOrders] = useState<Delivery[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  async function refresh() {
    try {
      setOrders((await deliveryRequest()).orders);
      setLoaded(true);
      setError("");
    } catch (err) {
      setOrders([]);
      setError(err instanceof Error ? err.message : "Could not load your deliveries.");
    }
  }

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 15000);
    return () => window.clearInterval(interval);
  }, []);

  async function advance(order: Delivery) {
    setBusy(order.id);
    setError("");
    try {
      await deliveryRequest("/" + encodeURIComponent(order.id) + "/status",
        order.status === "ready" ? "dispatched" : "delivered");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update delivery.");
    } finally {
      setBusy(null);
    }
  }

  function signOut() {
    localStorage.removeItem("catering_token");
    localStorage.removeItem("catering_user");
    navigate("/catering/kitchen/login");
  }

  return <main className="min-h-screen bg-[#fffaf0] px-4 py-6 text-slate-900">
    <div className="mx-auto max-w-xl space-y-4">
      <header className="flex items-center justify-between gap-2 rounded-2xl bg-green-950 px-4 py-5 text-white">
        <h1 className="text-xl font-bold">My Kitchen deliveries</h1>
        <button className="rounded-lg border px-3 py-2 text-sm" onClick={signOut}>Sign out</button>
      </header>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-800">{error} <Link className="underline" href="/catering/kitchen/login">Staff sign-in</Link></p>}
      {!loaded && !error && <p role="status">Loading assigned deliveries…</p>}
      {loaded && !error && orders.length === 0 && <p role="status" className="rounded-lg bg-white p-4">No active deliveries assigned to you.</p>}
      {orders.map(order => <article className="space-y-3 rounded-2xl border border-green-100 bg-white p-4" key={order.id}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-bold">{order.customer_name}</h2>
          <span className="rounded-lg bg-green-50 px-2 py-1 text-sm text-green-950">{order.status === "ready" ? "Ready for pickup" : "Out for delivery"}</span>
        </div>
        {order.delivery_address && <p>{order.delivery_address}</p>}
        <div className="flex flex-wrap gap-3 text-sm font-semibold text-green-900">
          <a href={"tel:" + order.phone} className="underline">Call customer</a>
          {order.delivery_address && <a className="underline" target="_blank" rel="noreferrer"
            href={"https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(order.delivery_address)}>Navigate</a>}
        </div>
        <button className="w-full rounded-lg bg-green-800 px-4 py-3 font-semibold text-white disabled:opacity-50"
          disabled={busy !== null} onClick={() => void advance(order)}>
          {order.status === "ready" ? "Confirm kitchen pickup" : "Confirm delivery"}
        </button>
      </article>)}
    </div>
  </main>;
}
