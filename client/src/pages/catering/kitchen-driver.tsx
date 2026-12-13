import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { cateringSessionHeaders, getApiUrl } from "@/lib/config";

type Delivery = {
  id: string;
  customer_name: string | null;
  phone: string | null;
  delivery_address: string | null;
  status: "preparing" | "ready" | "dispatched" | "delivered";
};

const stages = [
  { status: "preparing", label: "Preparing" },
  { status: "ready", label: "Ready" },
  { status: "dispatched", label: "Picked up" },
  { status: "delivered", label: "Delivered" },
] as const;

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
  const [actionError, setActionError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const latestRefresh = useRef(0);

  async function refresh() {
    const version = ++latestRefresh.current;
    try {
      const result = await deliveryRequest();
      if (version !== latestRefresh.current) return;
      setOrders(result.orders);
      setLoaded(true);
      setError("");
    } catch (err) {
      if (version !== latestRefresh.current) return;
      setOrders([]);
      setError(err instanceof Error ? err.message : "Could not load your deliveries.");
    }
  }

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 15000);
    return () => { window.clearInterval(interval); latestRefresh.current++; };
  }, []);

  async function advance(order: Delivery) {
    if (order.status !== "ready" && order.status !== "dispatched") return;
    setBusy(order.id);
    setActionError("");
    try {
      await deliveryRequest("/" + encodeURIComponent(order.id) + "/status",
        order.status === "ready" ? "dispatched" : "delivered");
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update delivery.");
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
      <details className="rounded-xl border border-green-100 bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-green-950">Install on your phone</summary>
        <p className="mt-2">On Android, open this page in Chrome and choose <strong>Install app</strong> or <strong>Add to Home screen</strong> from the browser menu. On iPhone, open it in Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. If the app opens on the homepage, go to TOTAG Kitchen and choose <strong>Driver workspace</strong>.</p>
      </details>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-800">{error} <Link className="underline" href="/catering/kitchen/login">Staff sign-in</Link></p>}
      {actionError && <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-800">{actionError}</p>}
      <button className="text-sm font-semibold text-green-900 underline" onClick={() => void refresh()}>Refresh deliveries</button>
      {!loaded && !error && <p role="status">Loading assigned deliveries…</p>}
      {loaded && !error && orders.length === 0 && <p role="status" className="rounded-lg bg-white p-4">No active deliveries assigned to you.</p>}
      {orders.map(order => {
        const currentStage = stages.findIndex(stage => stage.status === order.status);
        return <article className="space-y-3 rounded-2xl border border-green-100 bg-white p-4" key={order.id}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-bold">Order {order.id.slice(0, 8).toUpperCase()}</h2>
        </div>
        <ol aria-label="Order progress" className="grid grid-cols-4 gap-1 text-center text-xs font-semibold">
          {stages.map((stage, index) => <li key={stage.status} aria-current={index === currentStage ? "step" : undefined}
            className={index <= currentStage ? "rounded bg-green-800 p-2 text-white" : "rounded bg-slate-100 p-2 text-slate-600"}>
            {stage.label}
          </li>)}
        </ol>
        {order.status === "preparing" && <p className="text-sm">The kitchen is preparing this order. Pickup opens when it is ready.</p>}
        {order.customer_name && <p className="font-semibold">{order.customer_name}</p>}
        {order.delivery_address && <p>{order.delivery_address}</p>}
        <div className="flex flex-wrap gap-3 text-sm font-semibold text-green-900">
          {order.phone && <a href={"tel:" + order.phone} className="underline">Call customer</a>}
          {order.delivery_address && <a className="underline" target="_blank" rel="noreferrer"
            href={"https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(order.delivery_address)}>Navigate</a>}
        </div>
        {(order.status === "ready" || order.status === "dispatched") && <button className="w-full rounded-lg bg-green-800 px-4 py-3 font-semibold text-white disabled:opacity-50"
          disabled={busy !== null} onClick={() => void advance(order)}>
          {order.status === "ready" ? "Confirm kitchen pickup" : "Confirm delivery"}
        </button>}
      </article>;
      })}
    </div>
  </main>;
}
