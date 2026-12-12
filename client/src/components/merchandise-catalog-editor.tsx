import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { merchandiseFeaturedOffers } from "@shared/merchandiseOffers";
import { catalogImages, useMerchandiseRate, type CatalogProduct } from "./merchandise-product-view";

export const catalogPublicationEndpoint="/api/admin/products/publication";
type Upload={type:string;data:string};
function encodeImage(file:File):Promise<Upload>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error("An image could not be read."));
    reader.onload=()=>resolve({type:file.type,data:String(reader.result).split(",")[1]});
    reader.readAsDataURL(file);
  });
}

export default function MerchandiseCatalogEditor({ product, onSaved, onCancel }: {
  product:CatalogProduct|null; onSaved:()=>void; onCancel:()=>void;
}){
  const [currency,setCurrency]=useState(product?.priceCurrency??"LRD");
  const [price,setPrice]=useState(product?.priceCurrency==="USD"?product.usdPrice??"":product?.price??"");
  const [quoteOnly,setQuoteOnly]=useState(product?.status==="quote_only");
  const [featured,setFeatured]=useState(Boolean(product?.featured));
  const [slot,setSlot]=useState(product?.featureSlot==null?"":String(product.featureSlot));
  const [mode,setMode]=useState(product?.mediaMode??"gallery");
  const [files,setFiles]=useState<File[]>([]);
  const [removeImages,setRemoveImages]=useState(false);
  const [busy,setBusy]=useState(false);
  const [uploadProgress,setUploadProgress]=useState("");
  const [error,setError]=useState("");
  const rate=useMerchandiseRate();
  const previews=product?catalogImages(product):[];

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const fields=new FormData(event.currentTarget);
    if(files.length>24 || files.some(file=>file.size>4*1024*1024 || !["image/jpeg","image/png","image/webp"].includes(file.type)) ||
      files.reduce((sum,file)=>sum+file.size,0)>6*1024*1024){
      setError("Use up to 24 JPEG, PNG, or WebP images, up to 4 MB each and 6 MB total.");return;
    }
    setBusy(true);
    setError("");
    try{
      const media=files.length?await Promise.all(files.map(encodeImage)):removeImages?[]:undefined;
      let upload:{id:string;parts:number}|undefined;
      const serialized=media?JSON.stringify(media):"";
      const partSize=256*1024;
      if(serialized.length>partSize){
        upload={id:crypto.randomUUID(),parts:Math.ceil(serialized.length/partSize)};
        for(let part=0;part<upload.parts;part++){
          setUploadProgress(`Uploading photos (${part+1}/${upload.parts})…`);
          const response=await fetch(`${catalogPublicationEndpoint}/upload/${upload.id}/${part}`,{
            method:"POST", headers:{"Content-Type":"application/json"},
            body:JSON.stringify({payload:serialized.slice(part*partSize,(part+1)*partSize)}),
          });
          if(!response.ok)throw new Error("The photo upload was interrupted. Try saving again.");
        }
      }
      setUploadProgress("");
      const response=await fetch(catalogPublicationEndpoint+(product?"/"+product.id:""),{
        method:product?"PUT":"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          sku:String(fields.get("sku")),name:String(fields.get("name")),category:String(fields.get("category")),
          description:String(fields.get("description")),specifications:String(fields.get("specifications")),
          stockQuantity:Number(fields.get("stockQuantity")),imageUrl:String(fields.get("imageUrl")).trim()||null,
          price:quoteOnly?undefined:price,currency,quoteOnly,featured,featureSlot:featured && slot!==""?Number(slot):null,
          mediaMode:mode,images:upload?undefined:media,upload,
        }),
      });
      if(!response.ok){
        const result=await response.json().catch(()=>null);
        throw new Error(result?.message||"Could not save the product.");
      }
      onSaved();
    }catch(err){setError(err instanceof Error?err.message:"Could not save the product.");}
    finally{setBusy(false);setUploadProgress("");}
  }

  return <form onSubmit={submit} className="mb-6 grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
    <h3 className="font-semibold sm:col-span-2">{product?"Edit catalog product":"Add catalog product"}</h3>
    <label className="grid gap-1">Product name<Input name="name" defaultValue={product?.name} required maxLength={160} /></label>
    <label className="grid gap-1">SKU<Input name="sku" defaultValue={product?.sku} required maxLength={80} /></label>
    <label className="grid gap-1">Category<Input name="category" defaultValue={product?.category} required maxLength={80} /></label>
    <label className="grid gap-1">Units in stock<Input name="stockQuantity" defaultValue={product?.stockQuantity??0} type="number" min="0" max="2147483647" step="1" required /></label>
    <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={quoteOnly} onChange={event=>setQuoteOnly(event.target.checked)} /> Price by quotation</label>
    {!quoteOnly && <>
      <label className="grid gap-1">Pricing currency
        <select className="h-10 rounded-md border bg-white px-3" value={currency} onChange={event=>{setCurrency(event.target.value as "LRD"|"USD");setPrice("");}}>
          <option value="LRD">LRD</option><option value="USD">USD</option>
        </select>
      </label>
      <label className="grid gap-1">Unit price ({currency})<Input name="price" value={price} onChange={event=>setPrice(event.target.value)}
        type="number" min="0.01" max="99999999.99" step="0.01" required /></label>
      {currency==="USD" && <p className="text-sm text-slate-600 sm:col-span-2">
        {rate && Number(price)>0?`Estimated L$${(Math.round(Number(price)*100*rate.selling)/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})} at the CBL selling rate dated ${rate.date}. `:""}
        The server verifies the CBL rate and saves the LRD checkout price when you publish.
      </p>}
    </>}
    <label className="grid gap-1 sm:col-span-2">Description (optional)<Textarea name="description" defaultValue={product?.description??""} maxLength={2000} /></label>
    <label className="grid gap-1 sm:col-span-2">Dimensions and specifications (optional)<Textarea name="specifications" defaultValue={product?.specifications??""} maxLength={2000} /></label>
    <label className="grid gap-1">Image URL (optional)<Input name="imageUrl" type="url" defaultValue={product?.imageUrl??""} /></label>
    <label className="grid gap-1">Upload product images
      <Input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={event=>setFiles(Array.from(event.target.files??[]).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})))} />
    </label>
    <label className="grid items-start gap-1">Product view
      <select className="h-10 rounded-md border bg-white px-3" value={mode} onChange={event=>setMode(event.target.value as "gallery"|"spin")}>
        <option value="gallery">Photo gallery</option><option value="spin">360° photo rotation</option>
      </select>
    </label>
    <p className="self-end text-sm text-slate-600">
      {mode==="spin"?"Upload at least four photos taken around the product. Number filenames in rotation order. ":""}
      JPEG, PNG or WebP, up to 4 MB each and 6 MB total.
    </p>
    {files.length>0 && <p className="break-words text-sm text-slate-600 sm:col-span-2">{files.map(file=>file.name).join(" · ")}</p>}
    {previews.length>0 && !files.length && <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
      <img src={previews[0]} alt="Current product image" className="h-12 w-16 rounded object-contain bg-slate-50" />
      {product?.mediaUrls?.length ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={removeImages}
        onChange={event=>setRemoveImages(event.target.checked)} /> Remove uploaded photos</label>:null}
    </div>}
    <label className="flex items-center gap-2"><input type="checkbox" checked={featured} onChange={event=>setFeatured(event.target.checked)} /> Feature on storefront and carousel</label>
    {featured && <label className="grid gap-1">Featured position
      <select className="h-10 rounded-md border bg-white px-3" value={slot} onChange={event=>setSlot(event.target.value)}>
        <option value="">Add a new featured product</option>
        {merchandiseFeaturedOffers.map((offer,index)=><option key={offer.name} value={index}>Replace {offer.name}</option>)}
      </select>
    </label>}
    {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p>}
    {uploadProgress && <p role="status" className="text-sm text-slate-600 sm:col-span-2">{uploadProgress}</p>}
    <div className="flex gap-2 sm:col-span-2">
      <Button type="submit" disabled={busy}>{busy?"Saving…":product?"Save catalog changes":"Publish product"}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
    </div>
  </form>;
}
