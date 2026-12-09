import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const endpoint = "/api/tgm/quote-requests/account";
const sessionKey = [endpoint, "session"] as const;

type Customer = { id: string; name: string; email: string };
type Session = { enabled: boolean; account: Customer | null };
type Mode = "login" | "register" | "reset";

async function customerRequest<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(endpoint + path, body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The customer account service is temporarily unavailable.");
  return data;
}

export function useCustomerSession(enabled = true) {
  return useQuery({
    queryKey: sessionKey, queryFn: () => customerRequest<Session>("/session"), enabled,
    staleTime: 0, retry: false,
  });
}

export function useCustomerLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => customerRequest("/logout", {}),
    onSuccess: () => {
      client.setQueryData<Session>(sessionKey, { enabled: true, account: null });
      client.removeQueries({ queryKey: ["/api/tgm/quote-requests", false] });
    },
  });
}

export function CustomerAccountForm({ initialMode = "login", onAuthenticated }: {
  initialMode?: Mode; onAuthenticated?: () => void;
}) {
  const client = useQueryClient();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const sendCode = useMutation({
    mutationFn: () => customerRequest("/email-code", { email, purpose: mode }),
    onSuccess: () => { setCode(""); setCodeSent(true); },
  });
  const authenticate = useMutation({
    mutationFn: () => mode === "login"
      ? customerRequest<{ account: Customer }>("/login", { email, password })
      : customerRequest<{ account: Customer }>("/password", {
        email, password, code, purpose: mode, ...(mode === "register" ? { name } : {}),
      }),
    onSuccess: ({ account }) => {
      void client.cancelQueries({ queryKey: sessionKey });
      client.setQueryData<Session>(sessionKey, { enabled: true, account });
      setPassword("");
      setCode("");
      onAuthenticated?.();
    },
  });
  const pending = sendCode.isPending || authenticate.isPending;

  function changeMode(next: Mode) {
    setMode(next);
    setCodeSent(false);
    setCode("");
    setPassword("");
    sendCode.reset();
    authenticate.reset();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (mode !== "login" && !codeSent) sendCode.mutate();
    else authenticate.mutate();
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant={mode === "register" ? "default" : "outline"} disabled={pending}
        aria-pressed={mode === "register"} onClick={() => changeMode("register")}>Create account</Button>
      <Button type="button" variant={mode === "login" ? "default" : "outline"} disabled={pending}
        aria-pressed={mode === "login"} onClick={() => changeMode("login")}>Sign in</Button>
    </div>
    {mode === "reset" && <p className="font-semibold">Reset your password</p>}
    <form className="space-y-3" onSubmit={submit}>
      <label className="grid gap-1.5 text-sm font-medium">Email address
        <Input type="email" autoComplete="email" required maxLength={254} value={email} disabled={pending || codeSent}
          onChange={event => setEmail(event.target.value)} />
      </label>
      {codeSent && <>
        <p className="text-sm text-slate-600" role="status">Check your email for a verification code. It expires in 20 minutes.</p>
        <label className="grid gap-1.5 text-sm font-medium">Verification code
          <Input autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} required maxLength={22} value={code}
            onChange={event => setCode(event.target.value)} />
        </label>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="link" className="h-auto p-0" disabled={pending} onClick={() => sendCode.mutate()}>Send a new code</Button>
          <Button type="button" variant="link" className="h-auto p-0" disabled={pending} onClick={() => changeMode(mode)}>Change email address</Button>
        </div>
      </>}
      {mode === "register" && codeSent && <label className="grid gap-1.5 text-sm font-medium">Full name
        <Input autoComplete="name" required maxLength={100} value={name} onChange={event => setName(event.target.value)} />
      </label>}
      {(mode === "login" || codeSent) && <label className="grid gap-1.5 text-sm font-medium">
        {mode === "login" ? "Password" : "New password"}
        <Input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required
          minLength={mode === "login" ? undefined : 12} maxLength={72} value={password}
          onChange={event => setPassword(event.target.value)} />
        {mode !== "login" && <span className="text-xs font-normal text-slate-600">Use at least 12 characters.</span>}
      </label>}
      {(authenticate.error || sendCode.error) && <p role="alert" className="text-sm text-red-700">
        {(authenticate.error ?? sendCode.error)?.message}
      </p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Please wait…" : mode === "login" ? "Sign in to My Account" :
            !codeSent ? "Email me a verification code" : mode === "reset" ? "Set new password" : "Verify and create account"}
        </Button>
        {mode === "login" && <Button type="button" variant="link" disabled={pending} onClick={() => changeMode("reset")}>Forgot password?</Button>}
      </div>
    </form>
  </div>;
}
