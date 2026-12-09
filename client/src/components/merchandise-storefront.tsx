import offerArtwork from "../assets/merchandise-offers.webp";
import { useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Textarea } from "@/components/ui/textarea";
import { quoteRequest, quotesPath, startQuoteSession } from "./merchandise-quotes";
import { CustomerAccountForm, useCustomerSession } from "./customer-account";
import { ArrowRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const offers = [
  {name:"Locally made school armchair", category:"School furniture", summary:"Single-student seating with an attached writing surface.", quotePrompt:"Tell us the quantity, classroom size, and delivery location."},
  {name:"School benches", category:"School furniture", summary:"Bench seating for classrooms and shared spaces.", quotePrompt:"Tell us the quantity, required dimensions, and delivery location."},
  {name:"School uniforms with embroidery", category:"School uniforms", summary:"Uniforms personalized with a student name and school logo.", quotePrompt:"Describe the uniform styles, sizes, quantity, and embroidery needed."},
  {name:"Custom school website with ERP", category:"School technology", summary:"A school website with a secure administration portal.", quotePrompt:"Describe the school website, the workflows you need, and the desired rollout date."},
  {name:"Solar water pumps", category:"Solar and equipment", summary:"Solar-powered pumping sized for the site and water needs.", quotePrompt:"Describe the intended use, water source, and approximate daily water demand."},
  {name:"Dryers", category:"Solar and equipment", summary:"Drying equipment matched to the product and target capacity.", quotePrompt:"Tell us what you need to dry, the batch volume, and the available power source."},
  {name:"Solar systems", category:"Solar and equipment", summary:"Solar power and storage sized to the site’s load.", quotePrompt:"Describe the site, critical loads, and operating hours."},
];
const categories = ["All offers", ...new Set(offers.map(offer=>offer.category))];

function offerPosition(index: number) {
  return `${(index % 4) * 100 / 3}% ${index < 4 ? 0 : 100}%`;
}

export const merchandiseOfferSlides = offers.map((offer, index) => ({
  url: offerArtwork, caption: offer.name, spritePosition: offerPosition(index),
}));

export default function MerchandiseStorefront() {
  const [category, setCategory] = useState("All offers");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const offer = selected === null ? undefined : offers[selected];
  const [brief, setBrief] = useState("");
  const [showAccount, setShowAccount] = useState(false);
  const session = useCustomerSession();
  const attempt = useRef<{ id: string; offer: string; brief: string }>();
  const quote = useMutation({
    mutationFn: async (body: { id: string; offer: string; brief: string }) => {
      if (!session.data?.enabled) await startQuoteSession();
      return quoteRequest<{ id: string }>("", body);
    },
    onError: async () => {
      const refreshed = await session.refetch();
      if (refreshed.data?.enabled && !refreshed.data.account) setShowAccount(true);
    },
  });

  function openOffer(index: number) {
    attempt.current = undefined;
    setBrief("");
    setShowAccount(false);
    quote.reset();
    setSelected(index);
  }

  function submitQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const details = brief.trim();
    if (!offer || !details || !session.data || session.isError) return;
    if (session.data.enabled && !session.data.account) {
      setShowAccount(true);
      return;
    }
    if (attempt.current?.offer !== offer.name || attempt.current.brief !== details) {
      attempt.current = { id: crypto.randomUUID(), offer: offer.name, brief: details };
    }
    quote.mutate(attempt.current);
  }
  const searchTerm = search.trim().toLowerCase();
  const visible = offers.map((item, index) => ({ ...item, index })).filter(item =>
    (category === "All offers" || item.category === category) &&
    `${item.name} ${item.category} ${item.summary}`.toLowerCase().includes(searchTerm));
  const armchairPrice = "US$35.00";

  return <section id="product-catalog" aria-labelledby="merchandise-storefront-title" className="mx-auto max-w-7xl scroll-mt-40 px-4 py-12 sm:px-8">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 id="merchandise-storefront-title" className="text-3xl font-semibold tracking-tight text-slate-900">Merchandise storefront</h2>
        <p className="mt-2 text-slate-600">School essentials, education technology, and solar equipment.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" asChild><a href={quotesPath}>{session.data?.enabled ? "My Account" : "My quote requests"}</a></Button>
      </div>
    </div>
    <div className="my-7 flex flex-wrap items-center gap-3">
      <div className="relative min-w-52 flex-1">
        <Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
        <Input aria-label="Search catalog" className="bg-white pl-9" placeholder="Search catalog" type="search" value={search} onChange={event=>setSearch(event.target.value)} />
      </div>
      <select aria-label="Catalog category" className="h-10 rounded-md border bg-white px-3" value={category} onChange={event=>setCategory(event.target.value)}>
        {categories.map(name=><option key={name}>{name}</option>)}
      </select>
    </div>
    {visible.length===0 && <p role="status" className="rounded-lg border bg-white p-6">No offers match your search.</p>}
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {visible.map(item=><button key={item.name} type="button" aria-label={`View ${item.name}`} onClick={() => openOffer(item.index)}
        className="group h-full overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-700 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700">
        <OfferImage index={item.index} />
        <span className="block p-5">
          <span className="block text-xs font-medium text-slate-500">{item.category}</span>
          <span className="mt-1 block text-lg font-semibold text-slate-900">{item.name}</span>
          <span className="mt-2 block text-sm text-slate-600">{item.summary}</span>
          <span className="mt-4 flex items-center justify-between gap-2 text-sm font-semibold text-emerald-800">
            {item.index === 0 ? armchairPrice : "Price by quotation"} <ArrowRight aria-hidden className="h-4 w-4 transition group-hover:translate-x-1" />
          </span>
        </span>
      </button>)}
    </div>
    <p className="mt-4 text-xs text-slate-600">Illustrative product images.</p>

    <Dialog open={selected!==null} onOpenChange={open=>{if(!open)setSelected(null)}}>
      {offer && selected !== null && <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{offer.name}</DialogTitle>
          <DialogDescription>{offer.summary}</DialogDescription>
        </DialogHeader>
        {!showAccount && <>
          <OfferImage index={selected} />
          <strong className="text-emerald-800">{selected === 0 ? armchairPrice : "Price by quotation"}</strong>
        </>}
        {quote.isSuccess ? <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
          Quote request submitted. Follow up in <a className="underline" href={quotesPath + "&request=" + quote.data.id}>
            {session.data?.enabled ? "My Account" : "My Quote Requests"}
          </a>.
        </p> : showAccount ? <div className="space-y-4">
          <h3 className="text-lg font-semibold">Create an account or sign in</h3>
          <p className="text-sm text-slate-600">Your project requirements are ready to submit after you sign in.</p>
          <CustomerAccountForm initialMode="register" onAuthenticated={() => { quote.reset(); setShowAccount(false); }} />
          <Button type="button" variant="outline" onClick={() => setShowAccount(false)}>Back to project requirements</Button>
        </div> : <form onSubmit={submitQuote} className="grid gap-3">
          <label className="grid gap-2 text-sm font-medium">Project requirements
            <Textarea required maxLength={2000} placeholder={offer.quotePrompt} value={brief} onChange={event => setBrief(event.target.value)} />
          </label>
          {session.data && !session.data.enabled && <p className="text-xs text-slate-600">Use this browser to read replies and review your quote.</p>}
          {session.data?.enabled && session.data.account && <p className="text-xs text-slate-600">Continue as {session.data.account.email}.</p>}
          {session.isError && <div className="text-sm text-red-700" role="alert">
            Customer sign-in is temporarily unavailable.{" "}
            <button type="button" className="underline" onClick={() => void session.refetch()}>Try again</button>
          </div>}
          {quote.error && <p role="alert" className="text-sm text-red-700">{quote.error.message}</p>}
          <Button type="submit" disabled={quote.isPending || !brief.trim() || !session.data || session.isError}>
            {quote.isPending ? "Submitting…" : session.data?.enabled && !session.data.account ? "Request a quote" : "Submit quote request"}
          </Button>
        </form>}
      </DialogContent>}
    </Dialog>
  </section>;
}

function OfferImage({index}: {index:number}) {
  return <span aria-hidden="true" className="relative block aspect-[4/3] overflow-hidden bg-slate-100">
    <span className="absolute left-0 top-1/2 block w-full -translate-y-1/2" style={{
      aspectRatio:"3 / 4",
      backgroundImage: `url(${offerArtwork})`,
      backgroundSize:"400% 200%",
      backgroundPosition: offerPosition(index),
    }} />
  </span>;
}
