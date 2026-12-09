import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const endpoint = "/api/tgm/quote-requests/staff/accepted";
export const acceptedQuotationsPath = "/general-merchandise?view=accepted-quotes";
const stageLabel = {
  accepted: "Accepted",
  finance: "Finance review",
  fulfillment: "Fulfillment",
  completed: "Handoff complete",
};
type Stage = keyof typeof stageLabel;
const actions: Record<Stage, string> = {
  accepted: "Accepted", finance: "Send to Finance", fulfillment: "Release to Fulfillment", completed: "Complete handoff",
};
type Summary = {
  id: string; offer: string; quotation_number: string | null; handoff_id: string; stage: Stage;
  accepted_at: string; assignee: string | null;
};
type Details = {
  record: Summary & { assigned_to: number | null; accepted_version: number };
  nextStage: Stage | null; canDownload: boolean; canArchive: boolean; canReassign: boolean; canOpenConversation: boolean;
  finance: { total_cents: string; payment_terms: string } | null;
  fulfillment: { scope: string; delivery: string; items: { description: string; quantity: number }[] } | null;
  assignees: { id: number; name: string }[];
  history: { id: number; stage: Stage | null; created_at: string; actor: string; previous: string | null; assignee: string | null }[];
};

async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(endpoint + path, {
    signal, cache: "no-store", ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || data?.message || "Accepted quotations are temporarily unavailable.");
  return data;
}

export default function AcceptedMerchandiseQuotations() {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(() => new URLSearchParams(window.location.search).get("request") || "");
  const client = useQueryClient();
  const list = useQuery({
    queryKey: [endpoint, "list", search.trim()],
    queryFn: ({ signal }) => request<{ records: Summary[] }>("?q=" + encodeURIComponent(search.trim()), undefined, signal),
    retry: false,
  });
  const detail = useQuery({
    queryKey: [endpoint, "detail", selected],
    queryFn: ({ signal }) => request<Details>("/" + encodeURIComponent(selected), undefined, signal),
    enabled: Boolean(selected), retry: false,
  });

  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-8">
    <nav className="flex flex-wrap gap-3" aria-label="Accepted quotation navigation">
      <Button variant="outline" asChild><a href="/merchant-dashboard-new">Merchandise dashboard</a></Button>
      <Button variant="outline" asChild><a href="/tgm-enterprise-dashboard">Enterprise dashboard</a></Button>
    </nav>
    <header className="rounded-2xl bg-slate-950 p-6 text-white">
      <h1 className="text-3xl font-semibold">Accepted Quotations</h1>
    </header>
    <label className="grid max-w-md gap-2 text-sm font-medium">Search accepted quotations
      <Input type="search" value={search} onChange={event => setSearch(event.target.value)} maxLength={100}
        placeholder="Quote number, offer, or handoff reference" />
    </label>
    {list.isPending && <p role="status">Loading accepted quotations.</p>}
    {list.error && <div role="alert" className="space-y-2">
      <p>{list.error.message}</p><a className="underline" href="/tgm-enterprise-login">Merchandise staff sign-in</a>
    </div>}
    {list.data && !list.isError && <div className="grid gap-5 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
      <aside className="space-y-2" aria-label="Accepted quotations">
        {list.data.records.length === 0 && <p>No accepted quotations found.</p>}
        {list.data.records.map(row => <button type="button" key={row.id} aria-pressed={selected === row.id}
          className="block w-full rounded-lg border bg-white p-4 text-left hover:bg-slate-50 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50"
          onClick={() => setSelected(row.id)}>
          <span className="block font-semibold">{row.offer}</span>
          <span className="mt-1 block text-sm text-slate-600">{row.quotation_number && row.quotation_number + " · "}{stageLabel[row.stage]}</span>
        </button>)}
      </aside>
      <section className="rounded-xl border bg-white p-5" aria-label="Handoff details">
        {!selected && <p>Select an accepted quotation to see its handoff.</p>}
        {detail.isLoading && <p role="status">Loading handoff details.</p>}
        {detail.error && <p role="alert">{detail.error.message}</p>}
        {detail.data && !detail.isError && <QuoteHandoff key={selected} data={detail.data} refresh={() => client.invalidateQueries({ queryKey: [endpoint] })} />}
      </section>
    </div>}
  </main>;
}

function QuoteHandoff({ data, refresh }: { data: Details; refresh: () => Promise<void> }) {
  const { record, finance, fulfillment, history } = data;
  const [assignee, setAssignee] = useState("");
  const mutation = useMutation({
    mutationFn: (body: object) => request("/" + encodeURIComponent(record.id), body),
    onSuccess: async () => { setAssignee(""); await refresh(); },
    onError: () => { void refresh(); },
  });
  return <div className="space-y-5">
    <div className="space-y-1">
      <h2 className="text-xl font-semibold">{record.offer}</h2>
      <p className="text-sm text-slate-600">{stageLabel[record.stage]} · {record.assignee || "Unassigned"}</p>
      <p className="break-all text-sm">Handoff {record.handoff_id}</p>
      <p className="text-sm">Accepted version {record.accepted_version} on {new Date(record.accepted_at).toLocaleDateString()}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      {data.canDownload && <Button variant="outline" asChild><a download
        href={`${endpoint}/${encodeURIComponent(record.id)}/quotation.pdf`}>Download {record.quotation_number}</a></Button>}
      {data.canArchive && <Button variant="outline" disabled={mutation.isPending}
        onClick={() => mutation.mutate({ action:"archive" })}>Generate accepted quotation PDF</Button>}
      {data.canOpenConversation && <Button variant="outline" asChild><a
        href={`/general-merchandise?view=quotes&access=staff&request=${encodeURIComponent(record.id)}`}>Open customer conversation</a></Button>}
      {data.nextStage && <Button disabled={mutation.isPending}
        onClick={() => mutation.mutate({ action:"advance", stage:data.nextStage })}>{actions[data.nextStage]}</Button>}
    </div>
    {mutation.error && <p role="alert" className="text-sm text-red-700">{mutation.error.message}</p>}
    {mutation.isSuccess && <p role="status" className="text-sm text-emerald-800">Handoff updated.</p>}
    {data.canReassign && <form className="flex flex-wrap items-end gap-3 border-t pt-4"
      onSubmit={event => { event.preventDefault(); if (assignee) mutation.mutate({ action:"assign", assignee:Number(assignee), expectedAssignee:record.assigned_to }); }}>
      <label className="grid gap-2 text-sm font-medium">Reassign follow-up
        <select className="h-10 rounded-md border bg-white px-3" value={assignee} onChange={event => setAssignee(event.target.value)}>
          <option value="">Select a Sales representative</option>
          {data.assignees.filter(person => person.id !== record.assigned_to).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </label>
      <Button variant="outline" disabled={!assignee || mutation.isPending}>Reassign</Button>
    </form>}
    {finance && <section className="space-y-2 border-t pt-4">
      <h3 className="font-semibold">Financial terms</h3>
      <p>{new Intl.NumberFormat("en-US", { style:"currency", currency:"USD", currencyDisplay:"code" }).format(Number(finance.total_cents) / 100)}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{finance.payment_terms}</p>
    </section>}
    {fulfillment && <section className="space-y-2 border-t pt-4">
      <h3 className="font-semibold">Fulfillment details</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm">{fulfillment.items.map((item, index) => <li key={index}>{item.quantity} × {item.description}</li>)}</ul>
      <p className="whitespace-pre-wrap break-words text-sm">{fulfillment.scope}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{fulfillment.delivery}</p>
    </section>}
    {history.length > 0 && <section className="space-y-2 border-t pt-4">
      <h3 className="font-semibold">Handoff activity</h3>
      <ol className="space-y-2 text-sm">{history.map(event => <li key={event.id}>
        <p>{event.stage ? stageLabel[event.stage] : `Reassigned from ${event.previous || "Unassigned"} to ${event.assignee}`}</p>
        <p className="text-slate-600">{event.actor} · {new Date(event.created_at).toLocaleString()}</p>
      </li>)}</ol>
    </section>}
  </div>;
}
