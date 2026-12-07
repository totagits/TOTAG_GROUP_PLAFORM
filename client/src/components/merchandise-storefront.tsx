import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CatalogProduct } from "./merchandise-review";

const ordersPath = "/general-merchandise?review=orders";
const offers = [
  {name:"Locally made school armchair", category:"School furniture", summary:"Single-student seating with an attached writing surface.", quotePrompt:"Tell us the quantity, classroom size, and delivery location."},
  {name:"School benches", category:"School furniture", summary:"Bench seating for classrooms and shared spaces.", quotePrompt:"Tell us the quantity, required dimensions, and delivery location."},
  {name:"School uniforms with embroidery", category:"School uniforms", summary:"Uniforms personalized with a student name and school logo.", quotePrompt:"Describe the uniform styles, sizes, quantity, and embroidery needed. Use sample names only."},
  {name:"Custom school website with ERP", category:"School technology", summary:"A school website with a secure administration portal.", quotePrompt:"Describe the school website, the workflows you need, and the desired rollout date."},
  {name:"Solar water pumps", category:"Solar and equipment", summary:"Solar-powered pumping sized for the site and water needs.", quotePrompt:"Describe the intended use, water source, and approximate daily water demand."},
  {name:"Dryers", category:"Solar and equipment", summary:"Drying equipment matched to the product and target capacity.", quotePrompt:"Tell us what you need to dry, the batch volume, and the available power source."},
  {name:"Solar systems", category:"Solar and equipment", summary:"Solar power and storage sized to the site’s load.", quotePrompt:"Describe the site, critical loads, and operating hours."},
];
const categories = ["All offers", ...new Set(offers.map(offer=>offer.category))];

async function submitQuote(name: string, brief: string) {
  const session = await fetch("/api/staging/session");
  if (!session.ok) throw new Error("Sign in to the review workspace and try again.");
  const {token} = await session.json();
  const headers = {"Content-Type":"application/json", "X-Codex-Access-Token":token};
  const created = await fetch("/api/staging/tasks", {
    method:"POST", headers, body:JSON.stringify({area:"general",title:`Merchandise quote · ${name} · ${brief}`}),
  });
  if (!created.ok) throw new Error("Use the test buyer account to request a quotation.");
  const {id} = await created.json();
  const submitted = await fetch(`/api/staging/tasks/${id}/submit`, {method:"POST",headers,body:"{}"});
  if (!submitted.ok) throw new Error("Your request was saved as a draft. Submit it from the review workspace.");
  return id as string;
}

export default function MerchandiseStorefront({products}: {products: CatalogProduct[]}) {
  const [category,setCategory] = useState("All offers");
  const [search,setSearch] = useState("");
  const [selected,setSelected] = useState<number | null>(null);
  const [requesting,setRequesting] = useState(false);
  const [brief,setBrief] = useState("");
  const session = useQuery({
    queryKey:["/api/staging/session","merchandise-storefront"],
    queryFn:async()=>{
      const response=await fetch("/api/staging/session");
      if (!response.ok) throw new Error("Sign in to access staging checkout.");
      return (await response.json()).user as {role:string};
    },
    retry:false,
  });
  const quote = useMutation({mutationFn:({name,details}: {name:string;details:string})=>submitQuote(name,details)});
  const offer = selected === null ? undefined : offers[selected];
  const chair = products.find(product=>product.sku==="STG-MERCH-SCHOOL-ARMCHAIR");
  const price = chair ? `US$${Number(chair.price).toFixed(2)}` : "Price unavailable";
  const canBuy = session.data?.role === "employee";
  const visible = offers.map((item,index)=>({...item,index})).filter(item=>
    (category==="All offers" || item.category===category) &&
    `${item.name} ${item.category} ${item.summary}`.toLowerCase().includes(search.trim().toLowerCase()));
  const open = (index:number)=>{
    quote.reset();
    setBrief("");
    setRequesting(false);
    setSelected(index);
  };

  function sendQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (offer && brief.trim().length >= 5) quote.mutate({name:offer.name,details:brief.trim()});
  }

  return <main id="product-catalog" className="mx-auto max-w-7xl scroll-mt-40 px-4 py-12 sm:px-8">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 className="text-3xl font-semibold tracking-tight text-slate-900">Merchandise storefront</h2>
        <p className="mt-2 text-slate-600">School essentials, education technology, and solar equipment.</p>
      </div>
      <Button variant="outline" asChild><a href={ordersPath}>Open test orders <ArrowRight className="ml-2 h-4 w-4" /></a></Button>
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
      {visible.map(item=><button key={item.name} type="button" aria-label={`View ${item.name}`} onClick={()=>open(item.index)}
        className="group overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-700 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700">
        <OfferImage index={item.index} />
        <span className="block p-5">
          <span className="block text-xs font-medium text-slate-500">{item.category}</span>
          <span className="mt-1 block text-lg font-semibold text-slate-900">{item.name}</span>
          <span className="mt-2 block text-sm text-slate-600">{item.summary}</span>
          <span className="mt-4 flex items-center justify-between gap-2 text-sm font-semibold text-emerald-800">
            {item.index===0 ? price : "Price by quotation"} <ArrowRight aria-hidden className="h-4 w-4 transition group-hover:translate-x-1" />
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
        <OfferImage index={selected} />
        {selected===0 ? <div className="flex flex-wrap items-center justify-between gap-3">
          <strong className="text-emerald-800">{price}</strong>
          <Button asChild><a href={ordersPath}>{canBuy ? "Open test checkout" : "Open order workspace"}</a></Button>
        </div> : quote.isSuccess ? <p role="status" className="rounded-md bg-emerald-50 p-3 text-emerald-900">
          Test quote request submitted. <a href="/staging" className="underline">View it in the review workspace</a>.
        </p> : requesting ? <form onSubmit={sendQuote} className="grid gap-3">
          <label className="grid gap-2 text-sm font-medium">Project requirements
            <Textarea placeholder={offer.quotePrompt} required minLength={5} maxLength={65} value={brief} onChange={event=>setBrief(event.target.value)} />
          </label>
          <p className="text-xs text-slate-600">Use sample details only. {brief.length}/65 characters.</p>
          {quote.error && <p role="alert" className="text-sm text-red-700">{quote.error.message}</p>}
          <Button type="submit" disabled={quote.isPending}>Submit test quote request</Button>
        </form> : <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-700">Price by quotation</p>
          {canBuy ? <Button onClick={()=>setRequesting(true)}>Request a test quote</Button> :
            <p className="text-sm text-slate-600">Sign in as <strong>review_employee</strong> to request a test quote.</p>}
        </div>}
      </DialogContent>}
    </Dialog>
  </main>;
}

function OfferImage({index}: {index:number}) {
  return <span aria-hidden="true" className="relative block aspect-[4/3] overflow-hidden bg-slate-100">
    <span className="absolute left-0 top-1/2 block w-full -translate-y-1/2" style={{
      aspectRatio:"3 / 4",
      backgroundImage:"url(/images/merchandise/offers.webp)",
      backgroundSize:"400% 200%",
      backgroundPosition:`${(index % 4) * 100 / 3}% ${index < 4 ? 0 : 100}%`,
    }} />
  </span>;
}
