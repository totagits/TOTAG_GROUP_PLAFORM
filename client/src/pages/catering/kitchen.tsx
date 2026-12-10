import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { getApiUrl } from "@/lib/config";
import { KITCHEN_SIDES, kitchenMoney, type KitchenProduct } from "@shared/kitchenCatalog";
import { ShoppingBag, Truck, ChefHat, Phone, CreditCard, Search, ArrowRight } from "lucide-react";

type Line = { productId:string; variantId:string; quantity:number; sides:string[]; expectedUnitPriceCents:number|null };
const ALL_SIDES = [...KITCHEN_SIDES];
// Product photo sprite assembled from TOTAG Kitchen's previously approved menu and juice mockups.
// The marketing photographs are representative and do not alter catalog/checkout pricing.
const KITCHEN_SPRITE_URL = "/images/kitchen/totag-kitchen-menu-sprite.webp";
const KITCHEN_PHOTO_POSITIONS: Record<string, [number, number]> = {
  // Approved full-dish photographs or correctly identified menu imagery only.
  // Withhold nonmatching tray and fish-ball closeups until complete, accurate photos exist.
  "snail": [0, 0], "spare-ribs": [1, 0], "grill-chicken": [2, 0],
  "gizzard": [4, 0],
  "spaghetti-meatball": [3, 2],
  "juice-watermelon": [4, 2], "juice-pineapple": [0, 3],
  "juice-orange": [1, 3], "juice-mix-any-two": [2, 3],
  "juice-tropical-fusion": [3, 3]
};
const GRILL_FISH_PHOTOS = {
  regular: {
    src: "/images/kitchen/grill-fish-plantain-portrait.jpg",
    alt: "TOTAG Kitchen grilled fish with fried plantain, vegetable salad and sauces",
  },
  large: {
    src: "/images/kitchen/grill-fish-couscous-portrait.jpg",
    alt: "TOTAG Kitchen grilled fish with vegetable salad, fried plantain, couscous and sauces",
  },
} as const;
const PLATTER_PHOTOS: Readonly<Record<string, string>> = {
  snail: "/images/kitchen/platter-snail.jpg",
  "spare-ribs": "/images/kitchen/platter-spare-ribs.jpg",
  "grill-chicken": "/images/kitchen/platter-chicken-wings.jpg",
  "grill-fish": "/images/kitchen/platter-grill-fish.jpg",
  gizzard: "/images/kitchen/platter-gizzard.jpg",
};
const heading="text-2xl font-extrabold tracking-tight text-green-950";
function cash(n:number|null|undefined){return n===null || n===undefined?"Pending quote":kitchenMoney(n);}
async function api(path:string,init?:RequestInit){
  const r=await fetch(getApiUrl("/api/kitchen"+path),{...init,headers:{"Content-Type":"application/json",...init?.headers}});
  const data=await r.json().catch(()=>({success:false,error:"Service returned an unexpected response"}));
  if(!r.ok||!data.success)throw new Error(data.error||"Kitchen service unavailable");
  return data;
}
function ItemCard({item,onAdd,displayPrice,photosReady}:{item:KitchenProduct;onAdd:(v:Line)=>void;displayPrice:(cents:number|null)=>string;photosReady:boolean}){
  const [variant,setVariant]=useState(item.variants[0].id);
  const [quantity,setQuantity]=useState(1);
  const [sides,setSides]=useState<string[]>(["Plantain","Cuscus","Vegetable Salad"]);
  const selected=item.variants.find(v=>v.id===variant)!;
  const fishPhoto = item.id === "grill-fish"
    ? GRILL_FISH_PHOTOS[variant === "large" ? "large" : "regular"]
    : null;
  const platterPhoto = item.id === "meal-platter" ? PLATTER_PHOTOS[selected.id] : undefined;
  const photo = item.imageUrl
    ? { src: item.imageUrl.startsWith("/api/") ? getApiUrl(item.imageUrl) : item.imageUrl, alt: item.name }
    : platterPhoto ? { src: platterPhoto, alt: selected.label + " platter with three sides" } : fishPhoto;
  const toggleSide=(name:string)=>{
    const group=name==="Plantain"||name==="Fries"?0:name==="Cuscus"||name==="Ajika"?1:2;
    setSides(prev=>[...prev.filter(s=> (s==="Plantain"||s==="Fries"?0:s==="Cuscus"||s==="Ajika"?1:2)!==group),name]);
  };
  return <article className="rounded-2xl overflow-hidden border border-orange-100 bg-white shadow-sm hover:shadow-md transition-shadow">
    <div className={`relative overflow-hidden flex items-center justify-center ${photo ? "aspect-[4/3] bg-stone-900" : "aspect-[300/190] bg-gradient-to-br from-green-50 via-amber-50 to-orange-100"}`}>
      {photo ? (
        <img src={photo.src} alt={photo.alt} className="absolute inset-0 h-full w-full object-contain" loading="lazy" decoding="async" />
      ) : photosReady && KITCHEN_PHOTO_POSITIONS[item.id] ? (
        <div role="img" aria-label={`Illustrative TOTAG Kitchen menu image for ${item.name}`}
          className="absolute inset-0 bg-no-repeat"
          style={{
            backgroundImage: `url("${KITCHEN_SPRITE_URL}")`,
            backgroundSize: "500% 400%",
            backgroundPosition: `${KITCHEN_PHOTO_POSITIONS[item.id][0] * 25}% ${KITCHEN_PHOTO_POSITIONS[item.id][1] * (100 / 3)}%`
          }} />
      ) : <div className="flex flex-col items-center justify-center gap-2 text-green-900/70" aria-label={"Photo for " + item.name + " is being prepared"}>
        <ChefHat className="h-10 w-10" strokeWidth={1.4} aria-hidden="true" />
        <span className="text-xs font-semibold">Photo being updated</span>
      </div>}
      <span className="absolute top-3 right-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-green-800">{item.category==="juice"?"Fresh Juice":item.category==="tray"?"Party Tray":"Hot Meal"}</span>
      {((platterPhoto && !item.imageUrl) || (!photo && photosReady && KITCHEN_PHOTO_POSITIONS[item.id])) && <span className="absolute bottom-2 left-2 rounded-full bg-green-950/75 px-2 py-1 text-[10px] font-medium text-white">Illustrative image</span>}
    </div>
    <div className="p-4 space-y-3">
      <div><h3 className="text-lg font-bold text-green-950">{item.name}</h3><p className="text-sm text-gray-600">{item.description}</p></div>
      <label className="block text-sm font-semibold text-gray-800">Size or choice
        <select className="mt-1 w-full rounded-xl border border-gray-300 p-2.5" value={variant} onChange={e=>setVariant(e.target.value)}>
          {item.variants.map(v=><option value={v.id} key={v.id}>{v.label} — {displayPrice(v.priceCents)}</option>)}
        </select>
      </label>
      {item.sidesEligible && <details className="rounded-xl bg-orange-50 p-3 text-sm">
        <summary className="font-bold cursor-pointer">Choose your 3 sides</summary>
        <p className="text-gray-600 my-2">One from each group. No additional price is listed.</p>
        {([["Plantain","Fries"],["Cuscus","Ajika"],["Vegetable Salad"]] as string[][]).map((group,i)=>
          <div key={i} className="flex gap-2 flex-wrap mb-2">{group.map(side=><label key={side} className="flex items-center gap-1">
            <input type="checkbox" checked={sides.includes(side)} onChange={()=>toggleSide(side)}/>{side}</label>)}</div>)}
      </details>}
      <div className="flex items-center gap-2 justify-between">
        <strong className="text-lg text-orange-600">{displayPrice(selected.priceCents)}</strong>
        <label className="text-sm">Qty <input type="number" min="1" max="50" value={quantity} onChange={e=>setQuantity(Math.min(50,Math.max(1,Number(e.target.value)||1)))} className="border rounded-lg p-2 w-16 ml-1"/></label>
      </div>
      <button onClick={()=>onAdd({productId:item.id,variantId:variant,quantity,sides:item.sidesEligible?sides:[],expectedUnitPriceCents:selected.priceCents})} className="w-full bg-green-800 text-white rounded-xl p-3 font-bold hover:bg-green-700">{selected.priceCents===null?"Add for quotation":"Add to order"}</button>
    </div>
  </article>;
}
export default function KitchenPage(){
  const [cart,setCart]=useState<Line[]>([]);
  const [catalog,setCatalog]=useState<KitchenProduct[] | null>(null);
  const [menuError,setMenuError]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    api("/catalog",{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted) setCatalog(result.products);
    }).catch(()=>{
      if(!controller.signal.aborted) setMenuError("The menu could not load. Refresh the page to try again.");
    });
    return ()=>controller.abort();
  },[]);
  const [photosReady,setPhotosReady]=useState(false);
  useEffect(()=>{
    const photo=new Image();
    photo.onload=()=>setPhotosReady(true);
    photo.onerror=()=>setPhotosReady(false);
    photo.src=KITCHEN_SPRITE_URL;
    return ()=>{photo.onload=null;photo.onerror=null;};
  },[]);
  const [currency,setCurrency]=useState<"USD"|"LRD">("USD");
  const [cbl,setCbl]=useState<{date:string;buying:number;selling:number;sourceUrl:string}|null>(null);
  const [fxError,setFxError]=useState("");
  useEffect(()=>{let active=true;
    api("/fx").then(result=>{if(active){setCbl(result.cbl);setFxError("");}}).catch(()=>{
      if(active){setCbl(null);setFxError("CBL rate could not be verified: LRD display and checkout unavailable.");}
    });
    return ()=>{active=false};
  },[]);
  const displayPrice=(cents:number|null):string=>{
    if(cents===null)return "Quote required";
    if(currency==="LRD" && cbl) return "L$"+(Math.round(cents*Math.round(cbl.selling*10000)/10000)/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
    return "US"+kitchenMoney(cents);
  };
  const [filter,setFilter]=useState<"all"|"meal"|"tray"|"juice">("all");
  const [fulfillment,setFulfillment]=useState<"pickup"|"delivery">("pickup");
  const [name,setName]=useState("");const [phone,setPhone]=useState("");const [email,setEmail]=useState("");
  const [address,setAddress]=useState("");const [notes,setNotes]=useState("");
  const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
  const [,navigate]=useLocation();
  const lines=useMemo(()=>cart.map(item=>{
    const product=catalog!.find(p=>p.id===item.productId)!;
    const variant=product.variants.find(v=>v.id===item.variantId)!;
    return {item,product,variant};
  }),[cart,catalog]);
  const subtotal=lines.reduce((total,x)=>total+(x.variant.priceCents??0)*x.item.quantity,0);
  const itemCount=lines.reduce((count,x)=>count+x.item.quantity,0);
  const hasQuote=lines.some(x=>x.variant.priceCents===null);
  const [checkoutVisible,setCheckoutVisible]=useState(false);
  useEffect(()=>{
    const section=document.getElementById("checkout");
    if(!section)return;
    const observer=new IntersectionObserver(([entry])=>setCheckoutVisible(entry.isIntersecting),{
      rootMargin:"0px 0px -110px 0px",threshold:0
    });
    observer.observe(section);
    return()=>observer.disconnect();
  },[]);
  const goToCheckout=()=>{
    const section=document.getElementById("checkout");
    if(!section)return;
    section.scrollIntoView({behavior:"smooth",block:"start"});
    section.focus({preventScroll:true});
  };
  const add=(line:Line)=>{setCart(current=>[...current,line]);setMessage("Added to your order.");};
  async function submit(e:React.FormEvent){
    e.preventDefault();setMessage("");setBusy(true);
    try{
      if(!cart.length)throw new Error("Add at least one item before checkout.");
      const result=await api("/orders",{method:"POST",body:JSON.stringify({customerName:name,phone,email,address,notes,fulfillment,items:cart})});
      sessionStorage.setItem("totag_kitchen_order",JSON.stringify({id:result.id,token:result.trackingToken}));
      navigate("/catering/kitchen/track");
    }catch(e:any){setMessage(e.message);}finally{setBusy(false);}
  }
  return <div className="min-h-screen bg-[#fffaf0] text-slate-900 pt-20 sm:pt-24 lg:pt-28"><Header/>
    <section className="relative bg-gradient-to-r from-green-950 via-green-800 to-green-700 text-white py-12 px-5">
      <div className="max-w-6xl mx-auto grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <div className="flex w-full min-w-0 items-center gap-3 sm:gap-5 lg:col-span-2">
          {/* Keep the chef hat in normal layout so it remains visible and never overlaps the heading. */}
          <div aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-amber-200/30 bg-white/10 text-amber-50 shadow-sm sm:h-20 sm:w-20">
            <ChefHat className="h-9 w-9 sm:h-12 sm:w-12" strokeWidth={1.6} />
          </div>
          <div className="min-w-0">
            <p className="text-orange-300 uppercase text-xs tracking-[.28em] font-bold">TOTAG Catering & Event Planning</p>
            <h1 className="text-4xl md:text-6xl font-black my-3">TOTAG <span className="text-orange-400">Kitchen</span></h1>
            <p className="max-w-xl text-green-50">Order freshly prepared meals, party trays and natural juices. Arrange pickup or request a delivery quote.</p>
          </div>
        </div>
        <div className={`flex w-full flex-col gap-3 ${photosReady ? "lg:col-start-2 lg:row-start-2 lg:self-center" : "lg:col-span-2 lg:max-w-xl"}`}>
          <button type="button" onClick={goToCheckout} className="inline-flex items-center justify-center gap-2 rounded-full bg-orange-500 px-5 py-3 font-extrabold text-white shadow-md transition hover:bg-orange-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"><ShoppingBag size={18}/> Order now</button>
          <Link href="/catering/kitchen/track" className="rounded-full bg-white text-green-900 px-5 py-3 font-bold inline-flex justify-center gap-2"><Search size={18}/> Track an order</Link>
          <Link href="/catering/kitchen/login" className="rounded-full border border-white/50 px-5 py-3 text-center text-white">Kitchen staff workspace</Link>
          <Link href="/catering/kitchen/driver" className="rounded-full border border-white/50 px-5 py-3 text-center text-white">Driver workspace</Link>
          <a href="https://wa.me/231777511391" className="text-center text-sm font-semibold text-green-50 hover:underline">WhatsApp orders: +231 777 511 391</a>
        </div>
        {photosReady && <div className="grid w-full grid-cols-2 gap-3 rounded-[2rem] border border-white/15 bg-white/10 p-3 shadow-2xl backdrop-blur-sm lg:col-start-1 lg:row-start-2" aria-label="TOTAG Kitchen food and fresh-juice photo showcase">
          {([["snail","Savory snail"],["grill-chicken","Grilled chicken"],["juice-orange","Branded fresh orange juice"],["juice-tropical-fusion","Branded tropical fusion"]] as const).map(([id,label])=>{
            const position=KITCHEN_PHOTO_POSITIONS[id];
            return <div key={id} className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-amber-50">
              <div role="img" aria-label={"Illustrative "+label+" imagery"} className="absolute inset-0 bg-no-repeat transition-transform duration-500 hover:scale-105" style={{backgroundImage:`url("${KITCHEN_SPRITE_URL}")`,backgroundSize:"500% 400%",backgroundPosition:`${position[0]*25}% ${position[1]*(100/3)}%`}}/>
              <span className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/75 to-transparent px-3 pb-2 pt-6 text-xs font-semibold text-white">{label}</span>
            </div>;
          })}
          <p className="col-span-2 text-center text-[11px] text-green-50/80">Illustrative menu photography · Freshly prepared by TOTAG Kitchen</p>
        </div>}
      </div>
    </section>
    <main className="max-w-6xl mx-auto px-4 py-10">
      <div className="mb-5 rounded-2xl bg-white p-4 border border-green-100 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div><strong className="text-green-900">Choose display currency</strong>
          <p className="text-xs text-gray-600">Base menu prices are USD. All LRD equivalents use CBL's published selling rate.</p></div>
        <div className="flex gap-2"><button onClick={()=>setCurrency("USD")} className={"px-4 py-2 rounded-lg font-bold "+(currency==="USD"?"bg-green-800 text-white":"border bg-white")}>US Dollars (USD)</button>
          <button disabled={!cbl} onClick={()=>setCurrency("LRD")} className={"px-4 py-2 rounded-lg font-bold disabled:opacity-40 "+(currency==="LRD"?"bg-green-800 text-white":"border bg-white")}>Liberian Dollars (LRD)</button></div>
      </div>
      {cbl?<p className="mb-5 text-sm text-green-800">CBL official selling rate: L$ {cbl.selling.toFixed(4)} per US$1 · published {cbl.date}. <a href={cbl.sourceUrl} className="underline" target="_blank" rel="noopener noreferrer">Verify source</a>. Converted prices are indicative until checkout.</p>
        :<p className="mb-5 text-sm text-amber-800">{fxError||"Checking official Central Bank of Liberia rates…"} USD ordering remains available; LRD quotations require verified CBL rates.</p>}
      <section aria-labelledby="juice-spotlight-title" className="mb-8 overflow-hidden rounded-[2rem] border border-orange-100 bg-white shadow-sm">
        <div className="flex flex-col items-start justify-between gap-4 bg-gradient-to-r from-emerald-950 to-green-700 p-6 text-white md:flex-row md:items-center md:p-8">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-orange-200">TOTAG Kitchen Beverage Collection</p>
            <h2 id="juice-spotlight-title" className="mt-2 text-2xl font-black md:text-3xl">Fresh natural juices, beautifully bottled</h2>
            <p className="mt-2 text-green-100">Watermelon · Pineapple · Orange · Mix Any Two · Tropical Fusion</p>
          </div>
          <button type="button" onClick={()=>setFilter("juice")} className="shrink-0 rounded-xl bg-orange-500 px-5 py-3 font-bold text-white hover:bg-orange-400">Shop fresh juices →</button>
        </div>
        <div className="grid gap-4 p-4 sm:grid-cols-3 md:p-6">
          {([["500ml","500ml Bottle",500,"juice-orange"],["1l","1 Litre Bottle",1000,"juice-tropical-fusion"],["gallon","1 Gallon Jug",3500,"juice-pineapple"]] as const).map(([id,label,amount,photo])=>{
            const position=KITCHEN_PHOTO_POSITIONS[photo];
            return <div key={id} className="group flex flex-col overflow-hidden rounded-2xl border border-green-100 bg-[#fffdf7] shadow-sm">
              <div className="relative aspect-[5/3] overflow-hidden bg-amber-50">
                {photosReady && <div role="img" aria-label={"Illustrative branded TOTAG Kitchen juice packaging"} className="absolute inset-0 bg-no-repeat transition-transform duration-500 group-hover:scale-105" style={{backgroundImage:`url("${KITCHEN_SPRITE_URL}")`,backgroundSize:"500% 400%",backgroundPosition:`${position[0]*25}% ${position[1]*(100/3)}%`}}/>}
                {!photosReady && <div className="flex h-full items-center justify-center text-4xl" aria-label="Juice packaging illustration">🥤</div>}
              </div>
              <div className="flex items-center justify-between gap-3 p-4"><div><p className="font-bold text-green-950">{label}</p><p className="text-xs text-gray-500">Five flavors available</p></div><strong className="whitespace-nowrap rounded-full bg-green-800 px-3 py-1.5 text-sm text-white">{displayPrice(amount)}</strong></div>
            </div>;
          })}
        </div>
      </section>
      <div className="flex gap-2 flex-wrap mb-8">
        {([["all","All menu"],["meal","Meals & Platters"],["tray","Party Trays"],["juice","Fresh Juices"]] as const).map(([id,label])=>
          <button key={id} onClick={()=>setFilter(id)} className={"px-4 py-2 rounded-full text-sm font-bold "+(filter===id?"bg-green-800 text-white":"bg-white border text-green-800")}>{label}</button>)}
      </div>
      {itemCount>0&&!checkoutVisible&&<aside aria-label="Your cart and checkout shortcut" aria-live="polite" className="sticky top-36 z-30 mb-6 rounded-2xl border border-green-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur md:flex md:items-center md:justify-between md:gap-5">
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 md:mb-0">
          <p className="flex items-center gap-2 font-bold text-green-950"><ShoppingBag size={19} aria-hidden="true"/> Your cart <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-900">{itemCount} {itemCount===1?"item":"items"}</span></p>
          <p className="text-sm text-gray-700">Subtotal: <strong className="text-green-950">{displayPrice(subtotal)}</strong>{hasQuote?" + quoted items":""}{fulfillment==="delivery"?" · delivery fee pending":""}</p>
        </div>
        <button type="button" onClick={goToCheckout} className="w-full shrink-0 rounded-xl bg-orange-600 px-5 py-3 font-bold text-white hover:bg-orange-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 md:w-auto" aria-label={`Review cart and open checkout form for ${itemCount} items`}>
          Review cart & Checkout <ArrowRight className="inline ml-2" size={17} aria-hidden="true"/>
        </button>
      </aside>}
      {menuError ? <p role="alert" className="rounded-xl bg-white p-4 text-red-800">{menuError}</p> : !catalog ? (
        <p role="status" className="p-4">Loading the Kitchen menu…</p>
      ) : <div className="grid md:grid-cols-3 lg:grid-cols-4 gap-5">{catalog.filter(p=>filter==="all"||p.category===filter).map(p=><ItemCard photosReady={photosReady} key={p.id} item={p} onAdd={add} displayPrice={displayPrice}/>)}</div>}
      <p className="mt-5 text-sm text-gray-600">Bread is available. Our fresh natural juices come in 500ml (US$5), 1 litre (US$10), or 1 gallon (US$35). USD prices are authoritative; LRD equivalents use the current verified CBL official selling rate.</p>
      <section id="checkout" tabIndex={-1} aria-label="Your shopping cart and checkout form" className="mt-12 scroll-mt-28 bg-white rounded-3xl border shadow-md p-5 md:p-8 focus:outline-none">
        <h2 className={heading}><ShoppingBag className="inline mr-2"/> Your order</h2>
        {!lines.length?<p className="mt-4 text-gray-600">Select your meals or drinks above to begin.</p>:
          <div className="mt-4 divide-y">{lines.map((row,i)=><div key={i} className="py-3 flex items-center justify-between gap-2">
            <div><strong>{row.product.name}</strong><span className="text-sm text-gray-600"> · {row.variant.label} · ×{row.item.quantity}</span>
              {!!row.item.sides.length && <p className="text-xs text-gray-500">{row.item.sides.join(", ")}</p>}</div>
            <div className="flex gap-3 items-center"><b>{row.variant.priceCents===null?"Quote":displayPrice(row.variant.priceCents*row.item.quantity)}</b>
              <button aria-label={"Remove "+row.product.name} className="text-red-700 text-sm font-bold" onClick={()=>setCart(c=>c.filter((_,j)=>j!==i))}>Remove</button></div>
          </div>)}</div>}
        <div className="text-right mt-4 font-bold">Priced items subtotal: {displayPrice(subtotal)} {cbl && <span className="text-sm text-gray-500 font-normal ml-2">(US{kitchenMoney(subtotal)} · L${(Math.round(subtotal*Math.round(cbl.selling*10000)/10000)/100).toFixed(2)})</span>}</div>
        {(hasQuote||fulfillment==="delivery")&&<p className="text-amber-800 text-sm mt-2">Final total will be available once TOTAG confirms {hasQuote?"juice prices ":""}{hasQuote&&fulfillment==="delivery"?"and ":""}{fulfillment==="delivery"?"delivery fees":""}.</p>}
        <form onSubmit={submit} className="mt-6 grid md:grid-cols-2 gap-4">
          <label className="font-semibold text-sm">Full name<input required minLength={2} value={name} onChange={e=>setName(e.target.value)} className="block w-full border rounded-xl p-3 mt-1"/></label>
          <label className="font-semibold text-sm">Phone / WhatsApp<input required value={phone} onChange={e=>setPhone(e.target.value)} className="block w-full border rounded-xl p-3 mt-1"/></label>
          <label className="font-semibold text-sm">Email (optional)<input type="email" value={email} onChange={e=>setEmail(e.target.value)} className="block w-full border rounded-xl p-3 mt-1"/></label>
          <label className="font-semibold text-sm">Fulfillment<select value={fulfillment} onChange={e=>setFulfillment(e.target.value as "pickup"|"delivery")} className="block w-full border rounded-xl p-3 mt-1"><option value="pickup">Pick up at TOTAG Kitchen</option><option value="delivery">Delivery (fee to be confirmed)</option></select></label>
          {fulfillment==="delivery"&&<label className="md:col-span-2 font-semibold text-sm">Delivery address<input required value={address} onChange={e=>setAddress(e.target.value)} className="block w-full border rounded-xl p-3 mt-1"/></label>}
          <label className="md:col-span-2 font-semibold text-sm">Special instructions / allergies<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} className="block w-full border rounded-xl p-3 mt-1"/></label>
          {message&&<p role="alert" className="md:col-span-2 text-sm text-orange-800">{message}</p>}
          <button disabled={busy||!cart.length} className="md:col-span-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white p-4 rounded-xl font-bold">{busy?"Submitting order...":(fulfillment==="delivery"||hasQuote)?"Submit order for final quotation":"Submit order & continue to payment"} <ArrowRight className="inline ml-2" size={18}/></button>
        </form>
      </section>
      <p className="mt-7 text-center text-sm"><Phone className="inline" size={16}/> Call/WhatsApp: <a href="https://wa.me/231777511391" className="font-bold underline">+231 777 511 391</a> · info@totaggroup.com · <a href="https://totaggroup.com" className="underline">totaggroup.com</a></p>
    </main>
    <Footer/></div>;
}
