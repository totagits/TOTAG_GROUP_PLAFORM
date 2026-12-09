import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Package, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";

export type CatalogProduct = {
  id: number; sku: string; name: string; category: string; description: string | null; specifications: string | null;
  price: string | null; wholeSalePrice?: string | null; usdPrice?: string | null; quoteOnly?: boolean;
  inStock?: boolean; stockQuantity?: number; status?: string; priceCurrency?: "USD" | "LRD";
  cblDate?: string | null; cblRate?: string | null; imageUrl: string | null; mediaUrls?: string[];
  mediaMode?: "gallery" | "spin"; featured?: boolean; featureSlot?: number | null;
};
const money = (amount: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits:2, maximumFractionDigits:2 }).format(amount);
type Rate = { selling:number; sourceUrl:string; date:string };

export function useMerchandiseRate() {
  return useQuery({
    queryKey:["/api/kitchen/fx"],
    queryFn:async ({signal})=>{
      const response=await fetch("/api/kitchen/fx",{signal,credentials:"omit"});
      if(!response.ok) throw new Error("CBL rate unavailable.");
      return (await response.json() as {cbl:Rate}).cbl;
    },
    retry:false, staleTime:10*60*1000,
  }).data;
}

export function MerchandisePrice({ price, usdPrice, rate, cblDate, cblRate, detail=false }: {
  price?:string|number|null; usdPrice?:string|number|null; rate?:Rate; cblDate?:string|null; cblRate?:string|null; detail?:boolean;
}) {
  const lrd=price!=null?Number(price):null;
  const usd=usdPrice!=null?Number(usdPrice):null;
  const indicativeLrd=lrd===null && usd!==null && rate ? Math.round(usd*100*rate.selling)/100 : null;
  const indicativeUsd=usd===null && lrd!==null && rate ? Math.round(lrd/rate.selling*100)/100 : null;
  const source="https://www.cbl.org.lr/research/buying-selling-rates?page=0";
  if(lrd===null && usd===null) return <span>Price by quotation</span>;
  return <span className="inline-flex flex-col items-start gap-1">
    <span>{usd!==null?`US$${money(usd)}`:`L$${money(lrd!)}`}</span>
    {usd!==null && lrd!==null && <span className="text-xs text-slate-600">{`L$${money(lrd)}`}</span>}
    {indicativeLrd!==null && <span className="text-xs text-slate-600">{`Approx. L$${money(indicativeLrd)}`}</span>}
    {indicativeUsd!==null && <span className="text-xs text-slate-600">{`Approx. US$${money(indicativeUsd)}`}</span>}
    {detail && (cblDate || rate && (indicativeLrd!==null || indicativeUsd!==null)) && <span className="text-xs font-normal text-slate-600">
      CBL selling rate {cblRate ?? rate?.selling.toFixed(4)} LRD per USD · {cblDate ?? rate?.date}.{" "}
      <a className="underline" href={source} target="_blank" rel="noreferrer">Verify rate</a>
    </span>}
  </span>;
}

export function catalogImages(product: CatalogProduct): string[] {
  return [...(product.mediaUrls??[]),... (product.imageUrl && product.mediaMode!=="spin" ? [product.imageUrl] : [])];
}

export function ProductMediaViewer({ name, images, mode, sprite }: {
  name:string; images:string[]; mode?:"gallery"|"spin"; sprite?:{url:string; position:string};
}) {
  const [index,setIndex]=useState(0);
  const [zoom,setZoom]=useState(false);
  const drag=useRef<{ x:number; from:number }>();
  const spin=mode==="spin" && images.length>=4;
  const count=images.length;
  const move=(step:number)=>setIndex(value=>(value+count+step)%count);

  useEffect(()=>{
    if(spin) for(const url of images) { const frame=new Image(); frame.src=url; }
  },[images,spin]);

  if(!count && !sprite) return <div role="img" aria-label="Product image unavailable"
    className="grid aspect-[4/3] place-items-center rounded-xl bg-slate-100 text-slate-400"><Package className="h-14 w-14" /></div>;

  return <figure aria-label={spin?"360° product view":"Product photos"} className="min-w-0 space-y-2">
    <div className="relative overflow-auto rounded-xl border bg-slate-50">
      <div tabIndex={spin?0:undefined} className={`mx-auto grid min-h-48 place-items-center ${spin && !zoom?"touch-pan-y cursor-grab active:cursor-grabbing":""}`}
        style={{ width:zoom?"165%":"100%" }}
        onKeyDown={event=>{
          if(!spin || !["ArrowLeft","ArrowRight"].includes(event.key))return;
          event.preventDefault(); move(event.key==="ArrowLeft"?-1:1);
        }}
        onPointerDown={event=>{
          if(!spin || zoom || event.button!==0)return;
          drag.current={x:event.clientX,from:index};
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event=>{
          if(!drag.current)return;
          const offset=Math.trunc((drag.current.x-event.clientX)/18);
          setIndex(((drag.current.from+offset)%count+count)%count);
        }}
        onPointerUp={()=>{drag.current=undefined;}}
        onPointerCancel={()=>{drag.current=undefined;}}
        onLostPointerCapture={()=>{drag.current=undefined;}}>
        {count ? <img src={images[index]??images[0]} alt={`${name}${count>1?` · view ${index+1} of ${count}`:""}`}
          draggable={false} className={zoom?"w-full max-w-none object-contain":"max-h-[56vh] w-full object-contain"} /> :
          <div role="img" aria-label={name} className={zoom?"aspect-[3/4] w-full":"aspect-[3/4] w-full max-w-[42vh]"}
            style={{backgroundImage:`url(${sprite?.url})`,backgroundSize:"400% 200%",backgroundPosition:sprite?.position}} />}
      </div>
    </div>
    <figcaption className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-slate-600">{spin?"Drag to rotate":count>1?`Photo ${index+1} of ${count}`:""}</span>
      <div className="flex gap-2">
        {count>1 && <><Button variant="outline" type="button" size="icon" aria-label="Previous view" onClick={()=>move(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" type="button" size="icon" aria-label="Next view" onClick={()=>move(1)}><ChevronRight className="h-4 w-4" /></Button></>}
        <Button variant="outline" type="button" size="icon" aria-label={zoom?"Zoom out":"Zoom in"} aria-pressed={zoom} onClick={()=>setZoom(value=>!value)}>
          {zoom?<ZoomOut className="h-4 w-4" />:<ZoomIn className="h-4 w-4" />}
        </Button>
      </div>
    </figcaption>
  </figure>;
}
