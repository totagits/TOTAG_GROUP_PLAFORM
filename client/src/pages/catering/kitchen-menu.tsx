import { useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { getApiUrl } from "@/lib/config";
import { kitchenMoney, type KitchenProduct } from "@shared/kitchenCatalog";
import { secured } from "./kitchen-ops";

type MenuItem = KitchenProduct & { revision: number; published: boolean };
type Choice = { id: string; label: string; price: string };
const categories = { meal: "Meal", tray: "Party Tray", juice: "Fresh Juice" } as const;
const field = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2";
const action = "rounded-lg border border-green-800 px-3 py-2 font-semibold text-green-900";

function readPhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 4 * 1024 * 1024)
    throw new Error("Choose a JPEG, PNG or WebP photo up to 4 MB.");
  return new Promise<{type: string; data: string}>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({type: file.type, data: String(reader.result).split(",")[1]});
    reader.onerror = () => reject(new Error("The photo could not be read."));
    reader.readAsDataURL(file);
  });
}

function MenuEditor({ item, onSave }: {item: MenuItem | null; onSave: (item: MenuItem) => void}) {
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [category, setCategory] = useState<KitchenProduct["category"]>(item?.category ?? "tray");
  const [sidesEligible, setSidesEligible] = useState(item?.sidesEligible ?? false);
  const [published, setPublished] = useState(item?.published ?? false);
  const [choices, setChoices] = useState<Choice[]>(item?.variants.map(variant => ({
    id: variant.id, label: variant.label, price: variant.priceCents == null ? "" : (variant.priceCents / 100).toFixed(2),
  })) ?? [{id: "regular", label: "Regular", price: ""}]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!photo) { setPreview(""); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function setChoice(id: string, change: Partial<Choice>) {
    setChoices(list => list.map(choice => choice.id === id ? { ...choice, ...change } : choice));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const variants = choices.map(({ id, label, price }) => {
        const cleaned = price.trim();
        if (!/^(?:\d+(?:\.\d{1,2})?)?$/.test(cleaned) || (cleaned && (Number(cleaned) <= 0 || Number(cleaned) > 200000)))
          throw new Error("Enter a positive USD price with up to two decimal places, or leave it blank for quotation.");
        return { id, label, priceCents: cleaned ? Math.round(Number(cleaned) * 100) : null };
      });
      const uploaded = photo ? await readPhoto(photo) : undefined;
      const data = await secured(item ? "/staff/menu/" + encodeURIComponent(item.id) : "/staff/menu", {
        method: item ? "PUT" : "POST",
        body: JSON.stringify({name, description, category, sidesEligible, published, variants, photo: uploaded, revision: item?.revision ?? 0}),
      });
      onSave(data.item);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save menu item.");
    } finally { setBusy(false); }
  }

  const existingPhoto = item?.imageUrl && (item.published || !item.imageUrl.startsWith("/api/"))
    ? (item.imageUrl.startsWith("/api/") ? getApiUrl(item.imageUrl) : item.imageUrl) : "";

  return <form onSubmit={save} className="space-y-4 rounded-2xl border border-green-100 bg-white p-5">
    <h2 className="text-xl font-bold">{item ? "Edit " + item.name : "Add menu item"}</h2>
    <fieldset disabled={busy} className="space-y-4">
      <label className="block font-semibold">Item name<input className={field} required minLength={2} maxLength={120} value={name} onChange={e=>setName(e.target.value)} /></label>
      <label className="block font-semibold">Description<textarea className={field} required maxLength={800} rows={3} value={description} onChange={e=>setDescription(e.target.value)} /></label>
      <label className="block font-semibold">Category<select className={field} value={category} onChange={e=>setCategory(e.target.value as KitchenProduct["category"])}>
        {Object.entries(categories).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select></label>
      <div className="space-y-2">
        <h3 className="font-semibold">Sizes and prices</h3>
        <p className="text-sm text-slate-600">Leave a price blank to request a quote for that choice.</p>
        {choices.map(choice=><div key={choice.id} className="flex flex-wrap items-end gap-2">
          <label className="min-w-28 flex-1 text-sm">Size or choice<input className={field} required maxLength={80} value={choice.label} onChange={e=>setChoice(choice.id,{label:e.target.value})} /></label>
          <label className="w-28 text-sm">Price (USD)<input className={field} inputMode="decimal" value={choice.price} onChange={e=>setChoice(choice.id,{price:e.target.value})} /></label>
          {choices.length>1 && <button type="button" className={action} aria-label={"Remove " + (choice.label || "choice")} onClick={()=>setChoices(list=>list.filter(entry=>entry.id!==choice.id))}>Remove</button>}
        </div>)}
        <button type="button" className={action} disabled={choices.length>=12} onClick={()=>setChoices(list=>[...list,{id:crypto.randomUUID(),label:"",price:""}])}>Add a size or choice</button>
      </div>
      <label className="block font-semibold">Upload menu photo<input type="file" accept="image/jpeg,image/png,image/webp" className={field} onChange={e=>setPhoto(e.target.files?.[0] ?? null)} /></label>
      {(preview || existingPhoto) && <img src={preview || existingPhoto} alt={name || "Menu photo preview"} className="max-h-48 max-w-full rounded-lg object-contain" />}
      <label className="flex gap-2"><input type="checkbox" checked={sidesEligible} onChange={e=>setSidesEligible(e.target.checked)} /> Offer three side choices</label>
      <label className="flex gap-2"><input type="checkbox" checked={published} onChange={e=>setPublished(e.target.checked)} /> Publish on the Kitchen menu</label>
      <button type="submit" className="rounded-lg bg-green-900 px-4 py-2 font-semibold text-white">{busy ? "Saving…" : "Save menu item"}</button>
    </fieldset>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
  </form>;
}

export default function KitchenMenuManagement() {
  const [items, setItems] = useState<MenuItem[] | null>(null);
  const [selected, setSelected] = useState<MenuItem | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [editKey, setEditKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    secured("/staff/menu", {signal:controller.signal}).then(data => {
      if (!controller.signal.aborted) setItems(data.items);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, []);

  function select(item: MenuItem | null) {
    setSelected(item);
    setEditKey(key=>key+1);
    setStatus("");
  }

  function saved(item: MenuItem) {
    setItems(list=>list?.some(entry=>entry.id===item.id)
      ? list.map(entry=>entry.id===item.id ? item : entry)
      : [...(list ?? []),item]);
    select(item);
    setStatus(item.published ? "Saved and published on the Kitchen menu." : "Saved as an unpublished item.");
  }

  return <main className="min-h-screen bg-[#fffaf0] px-4 py-8 text-slate-900">
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-green-950 p-5 text-white">
        <h1 className="text-2xl font-bold">Kitchen Menu Management</h1>
        <nav className="flex flex-wrap gap-4 text-sm font-semibold">
          <Link href="/catering/kitchen/ops">Kitchen Operations</Link>
          <Link href="/catering/kitchen">View public menu</Link>
        </nav>
      </header>
      {error && <div role="alert" className="rounded-xl bg-orange-100 p-4">{error} <Link className="font-bold underline" href="/catering/kitchen/login">Kitchen staff sign-in</Link></div>}
      {!items && !error && <p role="status">Loading menu items…</p>}
      {status && <p role="status" className="rounded-xl bg-green-100 p-3 text-green-950">{status}</p>}
      {items && <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="rounded-2xl border border-green-100 bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Menu items</h2>
            <button type="button" className={action} onClick={()=>select(null)}>Add menu item</button>
          </div>
          <ul className="divide-y">
            {items.map(item=><li key={item.id}>
              <button type="button" aria-pressed={selected?.id===item.id} onClick={()=>select(item)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-green-50 aria-pressed:bg-green-100">
                <span className="block font-semibold">{item.name}</span>
                <span className="text-sm text-slate-600">{categories[item.category]} · {item.published ? "Published" : "Unpublished"} · {item.variants.map(variant=>variant.priceCents == null ? "Quote" : "US" + kitchenMoney(variant.priceCents)).join(" / ")}</span>
              </button>
            </li>)}
          </ul>
        </section>
        <MenuEditor key={editKey} item={selected} onSave={saved} />
      </div>}
    </div>
  </main>;
}
