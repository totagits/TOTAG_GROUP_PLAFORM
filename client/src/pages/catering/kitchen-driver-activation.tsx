import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { getApiUrl } from "@/lib/config";

export default function KitchenDriverActivation() {
  const [, navigate] = useLocation();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("invite") ?? "");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (token) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [token]);

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (password !== confirmation) return setError("The two passwords must match.");
    setBusy(true);
    setError("");
    try {
      const response = await fetch(getApiUrl("/api/catering/auth/activate-driver"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.token || !result?.user) throw new Error(result?.error ?? "Unable to activate your account.");
      localStorage.setItem("catering_token", result.token);
      localStorage.setItem("catering_user", JSON.stringify(result.user));
      navigate("/catering/kitchen/driver");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to activate your account.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="min-h-screen bg-[#fffaf0] px-4 py-10 text-slate-900">
    <div className="mx-auto max-w-md space-y-5 rounded-2xl border border-green-100 bg-white p-6 shadow-sm">
      <h1 className="text-2xl font-bold text-green-950">Activate your driver account</h1>
      {token ? <form className="space-y-4" onSubmit={activate}>
        <p className="text-sm">Choose a password with at least 12 characters to open your TOTAG Kitchen driver workspace.</p>
        <label className="block text-sm font-semibold">New password
          <input className="mt-1 w-full rounded-lg border p-3" type="password" autoComplete="new-password"
            value={password} onChange={event => setPassword(event.target.value)} minLength={12} maxLength={72} required />
        </label>
        <label className="block text-sm font-semibold">Confirm password
          <input className="mt-1 w-full rounded-lg border p-3" type="password" autoComplete="new-password"
            value={confirmation} onChange={event => setConfirmation(event.target.value)} required />
        </label>
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-green-800 p-3 font-semibold text-white disabled:opacity-50">
          {busy ? "Activating…" : "Activate and open workspace"}
        </button>
      </form> : <p>Reopen the link from your invitation email or SMS. If it has expired, ask Kitchen Ops for a new invitation.</p>}
      <Link href="/catering/kitchen/login" className="text-sm font-semibold text-green-900 underline">Already activated? Sign in</Link>
    </div>
  </main>;
}
