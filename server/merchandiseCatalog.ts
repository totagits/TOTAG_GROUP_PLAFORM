import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { pool } from './db';
import { getOfficialCblRate, usdCentsToLrdCents } from './cblRates';
import { requireOperationsAccess } from './operationsSessions';

const catalogRoute = '/api/tgm/quote-requests/catalog';
const allowedImageTypes = ['image/jpeg','image/png','image/webp'] as const;
const maxFileBytes = 4 * 1024 * 1024;
const maxTotalBytes = 6 * 1024 * 1024;
const photo = z.object({ type:z.enum(allowedImageTypes), data:z.string().min(16).max(Math.ceil(maxFileBytes / 3) * 4) }).strict();
type Photo = z.infer<typeof photo>;
const priceInput = z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/);
const publication = z.object({
  sku:z.string().trim().min(1).max(80), name:z.string().trim().min(1).max(160),
  category:z.string().trim().min(1).max(80), description:z.string().trim().max(2000),
  specifications:z.string().trim().max(2000), price:priceInput.optional(), currency:z.enum(['USD','LRD']),
  stockQuantity:z.number().int().min(0).max(2147483647), quoteOnly:z.boolean(),
  featured:z.boolean(), featureSlot:z.number().int().min(0).max(6).nullable(),
  imageUrl:z.string().url().max(2048).refine(value => /^https?:\/\//i.test(value)).nullable(),
  images:z.array(photo).max(24).optional(), mediaMode:z.enum(['gallery','spin']),
}).strict();
const numericId = z.coerce.number().int().min(1).max(2147483647);
const fail = (res:Response,status:number,message:string) => res.status(status).json({message});
const run = (handler:(req:Request,res:Response)=>Promise<unknown>) =>
  (req:Request,res:Response,next:NextFunction) => { void handler(req,res).catch(next); };

function imageBytes(image:Photo) {
  const buffer = Buffer.from(image.data,'base64');
  if (buffer.length > maxFileBytes || buffer.toString('base64') !== image.data) return null;
  const valid = image.type === 'image/jpeg' ? buffer.subarray(0,3).equals(Buffer.from([255,216,255])) && buffer.subarray(-2).equals(Buffer.from([255,217])) :
    image.type === 'image/png' ? buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && buffer.toString('ascii',12,16)==='IHDR' :
    buffer.toString('ascii',0,4)==='RIFF' && buffer.toString('ascii',8,12)==='WEBP' && buffer.length>=16 && buffer.readUInt32LE(4)+8===buffer.length;
  return valid ? buffer : null;
}

let catalogReady:Promise<void> | undefined;
async function installCatalog() {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL lock_timeout TO 5000');
    await db.query('SELECT pg_advisory_xact_lock(841972135)');
    const { rows:[row] } = await db.query(`SELECT to_regclass('public.merchandise_catalog_details') IS NOT NULL AS installed`);
    if (!row.installed) await db.query(`CREATE TABLE public.merchandise_catalog_details (
      product_id integer PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
      usd_price numeric(10,2), price_currency text NOT NULL DEFAULT 'LRD',
      rate numeric(7,4), rate_date date, featured boolean NOT NULL DEFAULT false,
      feature_slot integer UNIQUE, media_mode text NOT NULL DEFAULT 'gallery', images jsonb NOT NULL DEFAULT '[]')`);
    await db.query('COMMIT');
  } catch(error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}
function ensureCatalog() {
  catalogReady ??= installCatalog().catch(error => { catalogReady=undefined; throw error; });
  return catalogReady;
}

export async function attachMerchandiseCatalogDetails<T extends {id:number}>(items:T[]) {
  if (!items.length) return items;
  await ensureCatalog();
  const { rows } = await pool.query(`SELECT product_id,usd_price AS "usdPrice",price_currency AS "priceCurrency",rate AS "cblRate",
    rate_date::text AS "cblDate",featured,feature_slot AS "featureSlot",media_mode AS "mediaMode",
    jsonb_array_length(images) AS "imageCount"
    FROM public.merchandise_catalog_details WHERE product_id=ANY($1::int[])`,[items.map(item=>item.id)]);
  const byId = new Map(rows.map(({product_id,...details})=>[product_id,{
    ...details,
    mediaUrls:Array.from({length:details.imageCount},(_,index)=>`${catalogRoute}/media/${product_id}/${index}`),
  }]));
  return items.map(item=>({...item,...byId.get(item.id)}));
}

export function merchandiseCatalogPublic() {
  const router = Router();
  router.get('/media/:id/:index',run(async(req,res)=>{
    const id=numericId.safeParse(req.params.id);
    const index=z.coerce.number().int().min(0).max(23).safeParse(req.params.index);
    if (!id.success || !index.success) return fail(res,404,'Product image unavailable.');
    await ensureCatalog();
    const { rows:[row] }=await pool.query<{image:Photo|null}>(`SELECT m.images -> $2::int AS image
      FROM public.merchandise_catalog_details m JOIN public.products p ON p.id=m.product_id
      WHERE p.id=$1 AND p.status IN ('active','out_of_stock','quote_only')`,[id.data,index.data]);
    if (!row?.image || !allowedImageTypes.includes(row.image.type)) return fail(res,404,'Product image unavailable.');
    res.set({'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cache-Control':'public, max-age=60'})
      .type(row.image.type).send(Buffer.from(row.image.data,'base64'));
  }));
  return router;
}

export function merchandiseCatalogStaff() {
  const router=Router();
  router.use(requireOperationsAccess('merchandise',['general_manager','warehouse_staff']));
  router.get('/',run(async(_req,res)=>{
    const { rows }=await pool.query(`SELECT id,sku,name,category,description,specifications,price,image_url AS "imageUrl",
      stock_quantity AS "stockQuantity",status FROM public.products ORDER BY name,id`);
    res.json({products:await attachMerchandiseCatalogDetails(rows)});
  }));

  const save=run(async(req,res)=>{
    const id = req.params.id === undefined ? null : numericId.safeParse(req.params.id);
    if (id && !id.success) return fail(res,404,'Product unavailable.');
    const input=publication.safeParse(req.body);
    if (!input.success) return fail(res,400,'Check the product details, price, and image format.');
    const data=input.data;
    if (data.images) {
      const decoded=data.images.map(imageBytes);
      if (decoded.some(image=>!image) || decoded.reduce((sum,image)=>sum+(image?.length??0),0)>maxTotalBytes) {
        return fail(res,400,'Use JPEG, PNG, or WebP images up to 4 MB each and 6 MB total.');
      }
    }
    await ensureCatalog();
    const amount=Number(data.price ?? '0');
    if (!data.quoteOnly && !(amount>0)) return fail(res,400,'Enter a positive unit price.');
    // A USD price is converted on the server and the LRD amount is saved for checkout.
    let rate = null;
    if (!data.quoteOnly && data.currency==='USD') {
      try { rate=await getOfficialCblRate(); }
      catch { return fail(res,503,'The official CBL selling rate is unavailable. Try again or enter an LRD price.'); }
    }
    const lrdCents = data.quoteOnly?0:rate?usdCentsToLrdCents(Math.round(amount*100),rate.selling):Math.round(amount*100);
    if (lrdCents > 9999999999) return fail(res,400,'The LRD amount exceeds the supported unit price.');
    const db=await pool.connect();
    let committed=false;
    try {
      await db.query('BEGIN');
      const productId = id?.success ? id.data : null;
      const {rows:[previous]}=productId?await db.query(`SELECT p.status,coalesce(jsonb_array_length(m.images),0) AS count
        FROM public.products p LEFT JOIN public.merchandise_catalog_details m ON m.product_id=p.id WHERE p.id=$1 FOR UPDATE OF p`,[productId]):{rows:[]};
      if (productId && !previous) return fail(res,404,'Product unavailable.');
      const imageCount=data.images?.length??previous?.count??0;
      if (data.mediaMode==='spin' && imageCount<4) return fail(res,400,'Upload at least four photos in rotation order for a 360° view.');
      if (data.featureSlot!==null && !data.featured) return fail(res,400,'Select Featured to replace a featured offer.');
      if (data.featured && data.featureSlot===null && !data.imageUrl && !imageCount) return fail(res,400,'Add a product image before featuring this item.');
      const status=data.quoteOnly?'quote_only':previous?.status==='inactive'?'inactive':'active';
      const fields=[data.sku,data.name,data.category,data.description||null,data.specifications||null,
        (lrdCents/100).toFixed(2),data.stockQuantity,data.imageUrl,status];
      const {rows:[product]}= productId
        ? await db.query(`UPDATE public.products SET sku=$1,name=$2,category=$3,description=$4,specifications=$5,price=$6,
            stock_quantity=$7,image_url=$8,status=$9,updated_at=now() WHERE id=$10 RETURNING id`,[...fields,productId])
        : await db.query(`INSERT INTO public.products(sku,name,category,description,specifications,price,stock_quantity,image_url,status)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,fields);
      await db.query(`INSERT INTO public.merchandise_catalog_details AS existing
        (product_id,usd_price,price_currency,rate,rate_date,featured,feature_slot,media_mode,images)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9::jsonb,'[]'::jsonb))
        ON CONFLICT (product_id) DO UPDATE SET usd_price=excluded.usd_price,price_currency=excluded.price_currency,
          rate=excluded.rate,rate_date=excluded.rate_date,featured=excluded.featured,feature_slot=excluded.feature_slot,
          media_mode=excluded.media_mode,images=coalesce($9::jsonb,existing.images)`,
        [product.id,rate?amount.toFixed(2):null,data.currency,rate?.selling??null,rate?.date??null,
          data.featured,data.featureSlot,data.mediaMode,data.images?JSON.stringify(data.images):null]);
      await db.query('COMMIT');
      committed=true;
      res.status(productId?200:201).json({product});
    } catch(error) {
      if ((error as {code?:string}).code==='23505') return fail(res,409,'This SKU or featured offer is already in use.');
      throw error;
    } finally {
      try {if(!committed) await db.query('ROLLBACK');} finally {db.release();}
    }
  });
  router.post('/',save);
  router.put('/:id',save);
  return router;
}

