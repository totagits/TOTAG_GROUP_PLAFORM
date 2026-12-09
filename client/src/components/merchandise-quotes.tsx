import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CustomerAccountForm, useCustomerLogout, useCustomerSession } from "./customer-account";
import { acceptedQuotationsPath } from "./merchandise-accepted-quotations";

const quoteEndpoint = "/api/tgm/quote-requests";
export const quotesPath = "/general-merchandise?view=quotes";

export async function startQuoteSession() {
  const response = await fetch(quoteEndpoint + "/customer/session", { method: "POST" });
  if (!response.ok) throw new Error("Your quote session could not be started.");
}

export async function quoteRequest<T>(path = "", body?: object, staff = false): Promise<T> {
  const response = await fetch(quoteEndpoint + (staff ? "/staff" : "/customer") + path, body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Quote requests are unavailable.");
  return data;
}

type RequestRow = {
  id: string; offer: string; brief: string | null; sales_contact: string | null; latest_version: number;
  handoff_id: string | null; handoff_kind: string | null; accepted_version: number | null; created_at: string;
  quotation_number: string | null;
};
type Item = { description: string; quantity: number; unitCents: number };
type Quote = {
  version: number; line_items: Item[]; total_cents: string; scope: string; delivery: string;
  payment_terms: string; expires_on: string;
};
type Detail = {
  request: RequestRow; messages: { id: string; author: string; body: string; created_at: string }[];
  versions: Quote[]; canReply: boolean; canIssue: boolean; canClaim: boolean; canAccept: boolean; canArchive: boolean;
};
const money = (cents: number | string) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(cents) / 100);
const label = (row: RequestRow) => row.handoff_id ? "Accepted" : row.latest_version ? "Quote issued" : row.sales_contact ? "In discussion" : "Awaiting Sales";
export default function MerchandiseQuotes({ staff = false }: { staff?: boolean }) {
  const session = useCustomerSession(!staff);
  if (staff) return <QuoteWorkspace staff />;
  if (session.isError) return <main className="mx-auto max-w-xl space-y-4 p-8">
    <p role="alert">Customer sign-in is temporarily unavailable.</p>
    <Button onClick={() => void session.refetch()}>Try again</Button>
  </main>;
  if (!session.data) return <p role="status" className="p-8">Loading My Account.</p>;
  if (!session.data.enabled) return <QuoteWorkspace staff={false} />;
  const customer = session.data.account;
  if (customer) return <QuoteWorkspace key={customer.id} staff={false} customer={customer} />;
  return <main className="mx-auto max-w-xl space-y-5 p-8">
    <Button asChild variant="outline"><a href="/general-merchandise">Back to storefront</a></Button>
    <section className="space-y-4 rounded-xl border bg-white p-6">
      <h1 className="text-2xl font-semibold">My Account</h1>
      <p className="text-sm text-slate-600">Sign in to read replies, review quotations, and manage your requests.</p>
      <CustomerAccountForm />
    </section>
  </main>;
}

function QuoteWorkspace({ staff, customer }: { staff: boolean; customer?: { id: string; name: string; email: string } }) {
  const client = useQueryClient();
  const logout = useCustomerLogout();
  const scope = [quoteEndpoint, staff, customer?.id ?? (staff ? "staff" : "guest")];
  const previous = useQuery({
    queryKey: [...scope, "legacy"], queryFn: () => quoteRequest<{available: boolean}>("/legacy"),
    enabled: Boolean(customer), retry: false,
  });
  const linkPrevious = useMutation({
    mutationFn: () => quoteRequest<{linked: number}>("/legacy", {}),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: scope }); },
  });
  const [selected, setSelected] = useState(() => new URLSearchParams(window.location.search).get("request") ?? "");
  const list = useQuery({ queryKey: [...scope, "list"], queryFn: () => quoteRequest<{requests: RequestRow[]}>("", undefined, staff), retry: false, refetchInterval: 12000 });
  const detail = useQuery({ queryKey: [...scope, "detail", selected], queryFn: () => quoteRequest<Detail>("/" + encodeURIComponent(selected), undefined, staff), enabled: !!selected, retry: false, refetchInterval: 12000 });
  const action = useMutation({
    mutationFn: ({ name, body }: { name: string; body: object }) => quoteRequest<{id: string; version?: number}>("/" + encodeURIComponent(selected) + "/" + name, body, staff),
    onSuccess: async () => { await Promise.all([list.refetch(), detail.refetch()]); },
    onError: () => { void Promise.all([list.refetch(), detail.refetch()]); },
  });
  const [editing, setEditing] = useState(false);
  const [reply, setReply] = useState("");
  const replyAttempt = useRef<{id: string; body: string}>();
  const current = detail.isError ? undefined : detail.data;
  const latest = current?.versions[0];

  function select(id: string) {
    setSelected(id);
    setEditing(false);
    setReply("");
    replyAttempt.current = undefined;
    action.reset();
  }

  function replyToRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body=reply.trim();
    if (!body) return;
    if (replyAttempt.current?.body !== body) replyAttempt.current={id:crypto.randomUUID(),body};
    action.mutate({name:"reply",body:replyAttempt.current}, {
      onSuccess: () => { setReply(""); replyAttempt.current=undefined; },
    });
  }

  return <main className="mx-auto max-w-7xl px-4 py-10 sm:px-8">
    <nav aria-label="Quote workspace navigation" className="mb-6 flex flex-wrap gap-3">
      <Button asChild variant="outline"><a href="/">Back to website</a></Button>
      <Button asChild variant="outline"><a href="/general-merchandise">Storefront</a></Button>
      {staff && <Button asChild variant="outline"><a href="/merchant-dashboard-new">Staff dashboard</a></Button>}
      {staff && <Button asChild variant="outline"><a href={acceptedQuotationsPath}>Accepted Quotations</a></Button>}
      {customer && <Button variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}>Sign out</Button>}
    </nav>
    <header className="rounded-2xl bg-slate-950 p-6 text-white">
      <h1 className="text-3xl font-semibold">{staff ? "Merchandise Sales Inbox" : customer ? "My Account" : "My Quote Requests"}</h1>
      {customer && <p className="mt-2 text-sm text-slate-300">{customer.name} · {customer.email}</p>}
      {!staff && !customer && <p className="mt-2 text-sm text-slate-300">Return in this browser to read replies and review your quotation.</p>}
    </header>
    {customer && <h2 className="mt-6 text-xl font-semibold">Quotes</h2>}
    {logout.error && <p role="alert" className="my-3 text-red-700">{logout.error.message}</p>}
    {customer && previous.data?.available && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border bg-white p-4">
      <p className="text-sm">Add quote requests previously made in this browser to your account.</p>
      <Button variant="outline" disabled={linkPrevious.isPending} onClick={() => linkPrevious.mutate()}>Link previous quote requests</Button>
    </div>}
    {linkPrevious.data && <p role="status" className="my-3">{linkPrevious.data.linked} previous quote requests linked.</p>}
    {linkPrevious.error && <p role="alert" className="my-3 text-red-700">{linkPrevious.error.message}</p>}
    {list.isLoading && <p className="my-5" role="status">Loading quote requests…</p>}
    {list.error && <p className="my-5" role="alert">{list.error.message}{staff && <> <a className="underline" href="/merchant-login">Staff sign-in</a></>}</p>}
    {list.data && !list.isError && <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
      <aside aria-label="Quote requests" className="space-y-2">
        {!list.data.requests.length && <p className="rounded-lg border bg-white p-4">No quote requests yet.</p>}
        {list.data.requests.map(row => <button key={row.id} type="button" aria-pressed={selected === row.id} onClick={() => select(row.id)}
          className="block w-full rounded-lg border bg-white p-4 text-left hover:bg-slate-50 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50">
          <span className="block font-semibold">{row.offer}</span>
          <span className="mt-1 block text-sm text-slate-600">{label(row)}</span>
        </button>)}
      </aside>
      <section aria-label="Quote details" className="space-y-5 rounded-xl border bg-white p-5">
        {!selected && <p>Select a quote request to see its details.</p>}
        {detail.isLoading && selected && <p role="status">Loading request…</p>}
        {detail.error && <p role="alert">{detail.error.message}</p>}
        {current && <>
          <div>
            <h2 className="text-xl font-semibold">{current.request.offer}</h2>
            <p className="mt-1 text-sm text-slate-600">{label(current.request)}{current.request.sales_contact && " · " + current.request.sales_contact}</p>
            {current.request.brief && <p className="mt-3 whitespace-pre-wrap break-words">{current.request.brief}</p>}
          </div>
          {current.canClaim && <Button disabled={action.isPending} onClick={() => action.mutate({name:"claim",body:{}})}>Claim request</Button>}
          {current.request.handoff_id && <section className="space-y-3 rounded-lg bg-emerald-50 p-4">
            <p>Quote v{current.request.accepted_version} accepted. {current.request.handoff_kind === "project" ? "Project" : "Order"} handoff reference {current.request.handoff_id}.</p>
            {current.request.quotation_number && <Button variant="outline" asChild>
              <a href={`${quoteEndpoint}/${staff ? "staff" : "customer"}/${encodeURIComponent(current.request.id)}/accepted-quotation.pdf`} download>
                Download accepted quotation · {current.request.quotation_number}
              </a>
            </Button>}
            {current.canArchive && <Button variant="outline" disabled={action.isPending} onClick={() => action.mutate({name:"archive",body:{}})}>
              Generate accepted quotation PDF
            </Button>}
          </section>}
          {(current.canReply || current.messages.length > 0) && <div className="space-y-3 border-t pt-4">
            <h3 className="font-semibold">Customer and Sales conversation</h3>
            {current.messages.map(message => <article key={message.id} className="rounded-lg bg-slate-50 p-3">
              <p className="text-sm font-medium">{message.author} · {new Date(message.created_at).toLocaleString()}</p>
              <p className="mt-1 whitespace-pre-wrap break-words">{message.body}</p>
            </article>)}
            {current.canReply && <form onSubmit={replyToRequest} className="grid gap-2">
              <label className="grid gap-1">Reply<Textarea required maxLength={4000} value={reply} onChange={e=>setReply(e.target.value)} /></label>
              <Button className="justify-self-start" disabled={action.isPending}>Send reply</Button>
            </form>}
          </div>}
          {current.versions.length > 0 && <div className="space-y-3 border-t pt-4">
            <h3 className="font-semibold">Issued quotations</h3>
            {current.versions.map(version => <details key={version.version} open={version === latest ? true : undefined} className="rounded-lg border p-3">
              <summary className="cursor-pointer font-medium">Quote v{version.version} · {money(version.total_cents)}{version.version === current.request.accepted_version && " · Accepted"}</summary>
              <ul className="my-3 space-y-1 text-sm">
                {version.line_items.map((item,index)=><li key={index}>{item.description} · {item.quantity} × {money(item.unitCents)}</li>)}
              </ul>
              <dl className="space-y-2 text-sm">
                <div><dt className="font-medium">Scope</dt><dd className="whitespace-pre-wrap">{version.scope}</dd></div>
                <div><dt className="font-medium">Delivery or implementation</dt><dd>{version.delivery}</dd></div>
                <div><dt className="font-medium">Payment terms</dt><dd>{version.payment_terms}</dd></div>
                <div><dt className="font-medium">Valid through</dt><dd>{version.expires_on} UTC</dd></div>
              </dl>
              {current.canAccept && version === latest && version.expires_on >= new Date().toISOString().slice(0,10) &&
                <Button className="mt-3" disabled={action.isPending} onClick={() => action.mutate({name:"accept",body:{version:version.version}})}>Accept quote v{version.version}</Button>}
            </details>)}
          </div>}
          {current.canIssue && !editing && <Button onClick={()=>setEditing(true)}>{latest ? "Draft revision" : "Draft quotation"}</Button>}
          {current.canIssue && editing && <QuoteForm key={current.request.id} latest={latest} pending={action.isPending}
            cancel={()=>setEditing(false)} issue={body=>action.mutate({name:"issue",body},{onSuccess:()=>setEditing(false)})} />}
          {action.error && <p role="alert" className="text-sm text-red-700">{action.error.message}</p>}
        </>}
      </section>
    </div>}
  </main>;
}

function QuoteForm({latest,pending,cancel,issue}: {latest?:Quote;pending:boolean;cancel:()=>void;issue:(body:object)=>void}) {
  const [expectedVersion] = useState(latest?.version ?? 0);
  const [items,setItems] = useState(() => latest?.line_items ?? [{description:"",quantity:1,unitCents:0}]);
  const [scope,setScope] = useState(latest?.scope ?? "");
  const [delivery,setDelivery] = useState(latest?.delivery ?? "");
  const [paymentTerms,setPaymentTerms] = useState(latest?.payment_terms ?? "");
  const [expiresOn,setExpiresOn] = useState(latest?.expires_on ?? "");
  function update(index:number, changes:Partial<Item>) {
    setItems(rows=>rows.map((item,i)=>i===index?{...item,...changes}:item));
  }
  function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    issue({expectedVersion,lineItems:items,scope,delivery,paymentTerms,expiresOn});
  }
  return <form onSubmit={submit} className="space-y-3 rounded-lg border p-4">
    <h3 className="font-semibold">{latest ? "Revise quotation" : "New quotation"}</h3>
    {items.map((item,i)=><fieldset key={i} className="grid gap-2 rounded-md border p-3 sm:grid-cols-3">
      <legend className="px-1 text-sm font-medium">Line {i+1}</legend>
      <label>Description<Input required maxLength={240} value={item.description} onChange={e=>update(i,{description:e.target.value})} /></label>
      <label>Quantity<Input type="number" min="1" max="10000" required value={item.quantity || ""} onChange={e=>update(i,{quantity:Number(e.target.value)})} /></label>
      <label>Unit price (USD)<Input type="number" min="0.01" max="1000000" step="0.01" required value={item.unitCents ? item.unitCents/100 : ""} onChange={e=>update(i,{unitCents:Math.round(Number(e.target.value)*100)})} /></label>
      {items.length>1 && <Button type="button" variant="outline" onClick={()=>setItems(rows=>rows.filter((_,index)=>index!==i))}>Remove line {i+1}</Button>}
    </fieldset>)}
    <Button type="button" variant="outline" disabled={items.length>=30} onClick={()=>setItems(rows=>[...rows,{description:"",quantity:1,unitCents:0}])}>Add line item</Button>
    <label className="grid gap-1">Scope<Textarea required maxLength={4000} value={scope} onChange={e=>setScope(e.target.value)} /></label>
    <label className="grid gap-1">Delivery or implementation<Input required maxLength={1000} value={delivery} onChange={e=>setDelivery(e.target.value)} /></label>
    <label className="grid gap-1">Payment terms<Input required maxLength={1000} value={paymentTerms} onChange={e=>setPaymentTerms(e.target.value)} /></label>
    <label className="grid gap-1">Expiry date (UTC)<Input type="date" required min={new Date().toISOString().slice(0,10)} value={expiresOn} onChange={e=>setExpiresOn(e.target.value)} /></label>
    <p className="font-medium">Total {money(items.reduce((sum,item)=>sum+item.quantity*item.unitCents,0))}</p>
    <div className="flex flex-wrap gap-2"><Button disabled={pending}>Issue quote</Button><Button type="button" variant="outline" onClick={cancel}>Cancel</Button></div>
  </form>;
}
