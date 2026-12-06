import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { kitchenMoney } from "@shared/kitchenCatalog";
import { ManualPaymentReview, secured } from "./kitchen-ops";

type PendingPayment = { id: string; method: string; payment_amount_minor: number; payment_currency: string };

export default function KitchenFinance() {
  const [, navigate] = useLocation();
  const [payments, setPayments] = useState<PendingPayment[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");

  async function refresh() {
    try {
      const result = await secured("/staff/manual-payments");
      setPayments(result.payments);
      setSelected(id => result.payments.some((payment: PendingPayment) => payment.id === id) ? id : null);
      setError("");
    } catch (err) {
      setPayments([]);
      setSelected(null);
      setError(err instanceof Error ? err.message : "Unable to load payments.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  function signOut() {
    localStorage.removeItem("catering_token");
    localStorage.removeItem("catering_user");
    navigate("/catering/kitchen/login");
  }

  return <main className="min-h-screen bg-[#fffaf0] px-4 py-6 text-slate-900">
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="flex items-center justify-between gap-3 rounded-2xl bg-green-950 p-5 text-white">
        <h1 className="text-xl font-bold">Kitchen payment review</h1>
        <button className="rounded-lg border px-3 py-2 text-sm" onClick={signOut}>Sign out</button>
      </header>
      <button className="rounded-lg border bg-white px-3 py-2" onClick={() => void refresh()}>Refresh payment queue</button>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">{error} <Link className="underline" href="/catering/kitchen/login">Staff sign-in</Link></p>}
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-green-950">{notice}</p>}
      {loading && <p role="status">Loading receipts…</p>}
      {!loading && !error && payments.length === 0 && <p>No receipts are waiting for review.</p>}
      {payments.length > 0 && <ul className="space-y-2">
        {payments.map(payment => <li key={payment.id}>
          <button className="w-full rounded-lg border bg-white p-3 text-left aria-pressed:border-green-800" aria-pressed={selected === payment.id}
            onClick={() => { setSelected(payment.id); setNotice(""); }}>
            <strong>{payment.method === "mtn_manual" ? "MTN Mobile Money" : "Orange Money"} · {kitchenMoney(payment.payment_amount_minor)}</strong>
            <span className="mt-1 block break-all text-sm">Order {payment.id}</span>
          </button>
        </li>)}
      </ul>}
      {selected && <ManualPaymentReview key={selected} orderId={selected} onConfirmed={async () => {
        setSelected(null);
        setNotice("Payment verified.");
        await refresh();
      }} />}
    </div>
  </main>;
}
