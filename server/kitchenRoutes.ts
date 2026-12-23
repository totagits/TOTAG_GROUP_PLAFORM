import { nextKitchenStatus } from "../shared/kitchenFulfillment";
import { Router, type Request, type Response, type NextFunction } from "express";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import Stripe from "stripe";
import { z } from "zod";
import { pool } from "./db";
import { settleService } from "./services/orders.mjs";
import { storage } from "./storage";
import { canManageKitchenMenu, KITCHEN_MENU_ROLES, KITCHEN_SIDES } from "../shared/kitchenCatalog";
import { decodeKitchenMenuPhoto, kitchenMenuId, kitchenMenuInput, readKitchenMenu, readKitchenMenuPhoto, saveKitchenMenuItem } from "./kitchenMenu";
import { CBL_RATES_URL, getOfficialCblRate, usdCentsToLrdCents } from "./cblRates";
import kitchenInventoryRoutes from "./kitchenInventoryRoutes";
import kitchenStaffRoutes from "./kitchenStaffRoutes";
import { createSoxaraTestLink, readSoxaraTestNotification } from "../scripts/soxara-kitchen-sandbox";

import { createLiveSoxaraLink, merchantCredentials, liveSoxaraConfig, lookupLiveSoxaraPayment, matchesSoxaraOrderAmount, matchesSoxaraSettlement, readLiveSoxaraNotification, soxaraCheckoutUrl, SoxaraCheckoutError } from "./soxaraPayments";

const router = Router();
const DRIVER_ROLE = "delivery_driver";
const STAFF_ROLES = ["account_manager","operations_supervisor","head_chef","logistics_coordinator","food_safety_supervisor","inventory_manager","team_lead"];
const SALES_ROLE = "kitchen_sales";
const DISPATCH_ROLE = "kitchen_dispatcher";
const FINANCE_ROLE = "kitchen_finance";
const MANUAL_REVIEW_ROLES = ["account_manager", FINANCE_ROLE];
const manualMethods = ["mtn_manual", "orange_manual"] as const;
const manualMethod = z.enum(manualMethods);
const phoneNumber = z.string().trim().regex(/^\+?[0-9]{8,16}$/);
const receiptTypes = ["image/png", "image/jpeg", "application/pdf"] as const;
const transactionReference = z.string().trim().regex(/^[A-Za-z0-9_-]{4,80}$/).transform(value => value.toUpperCase());

function manualMerchant(method: typeof manualMethods[number]) {
  const prefix = method === "mtn_manual" ? "KITCHEN_MANUAL_MTN" : "KITCHEN_MANUAL_ORANGE";
  const number = process.env[prefix + "_NUMBER"]?.trim();
  const name = process.env[prefix + "_NAME"]?.trim();
  return number && /^\+?[0-9]{8,16}$/.test(number) && name && name.length <= 120 ? { number, name } : null;
}

const MANAGERS = ["account_manager","operations_supervisor"];
const JWT_SECRET = process.env.JWT_SECRET;
const stripeSecret = process.env.KITCHEN_STRIPE_SECRET_KEY;
const stripe = stripeSecret ? new Stripe(stripeSecret) : null;
const MTN_API_BASE = process.env.KITCHEN_MTN_BASE_URL || "https://momoapi.momo.africa";
const MTN_ENVIRONMENT = process.env.KITCHEN_MTN_ENVIRONMENT || "sandbox";
const MTN_CURRENCY = process.env.KITCHEN_MTN_CURRENCY || "LRD";

function soxaraSandboxConfig() {
  const key = process.env.SOXARA_TEST_API_KEY ?? "";
  const secret = process.env.SOXARA_TEST_WEBHOOK_SECRET;
  return process.env.APP_ENV === "codex-staging" && process.env.KITCHEN_SOXARA_SANDBOX_ENABLED === "true"
    && /^sxm_test_[A-Za-z0-9_-]+$/.test(key) && secret ? { key, secret } : null;
}

let initPromise: Promise<void> | undefined;
async function initDb() {
  await pool.query(
    "CREATE TABLE IF NOT EXISTS kitchen_orders (" +
      "id UUID PRIMARY KEY, tracking_token_hash TEXT NOT NULL, customer_name TEXT NOT NULL, " +
      "phone TEXT NOT NULL, email TEXT, delivery_address TEXT, notes TEXT, fulfillment TEXT NOT NULL, " +
      "items JSONB NOT NULL, subtotal_cents INTEGER, delivery_fee_cents INTEGER, total_cents INTEGER, " +
      "currency TEXT NOT NULL DEFAULT 'USD', status TEXT NOT NULL, payment_status TEXT NOT NULL, " +
      "payment_method TEXT, payment_reference TEXT, provider_transaction_id TEXT, " +
      "payment_amount_minor INTEGER, payment_currency TEXT, exchange_rate_lrd_per_usd NUMERIC(12,4), " +
      "cbl_rate_date TEXT, cbl_rate_source TEXT, cbl_rate_side TEXT, " +
      "driver_name TEXT, driver_phone TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), " +
      "updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
  );
  await pool.query("ALTER TABLE kitchen_orders ADD COLUMN IF NOT EXISTS driver_staff_id INTEGER");
  await pool.query("CREATE INDEX IF NOT EXISTS kitchen_driver_orders_idx ON kitchen_orders(driver_staff_id, created_at DESC) WHERE driver_staff_id IS NOT NULL");
  await pool.query("ALTER TABLE kitchen_orders ADD COLUMN IF NOT EXISTS payment_amount_minor INTEGER");
  await pool.query("ALTER TABLE kitchen_orders ADD COLUMN IF NOT EXISTS payment_currency TEXT");
  await pool.query("ALTER TABLE kitchen_orders ADD COLUMN IF NOT EXISTS exchange_rate_lrd_per_usd NUMERIC(12,4)");
  await pool.query("ALTER TABLE kitchen_orders ADD COLUMN IF NOT EXISTS cbl_rate_date TEXT");
  await pool.query("ALTER TABLE kitchen_orders ADD COLUMN IF NOT EXISTS cbl_rate_source TEXT");
  await pool.query("ALTER TABLE kitchen_orders ADD COLUMN IF NOT EXISTS cbl_rate_side TEXT");
  await pool.query(
    "CREATE TABLE IF NOT EXISTS kitchen_order_events (" +
      "id BIGSERIAL PRIMARY KEY, order_id UUID NOT NULL REFERENCES kitchen_orders(id) ON DELETE CASCADE, " +
      "status TEXT NOT NULL, note TEXT, staff_id INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
  );
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kitchen_manual_payments (
      order_id UUID PRIMARY KEY REFERENCES kitchen_orders(id) ON DELETE CASCADE,
      method TEXT NOT NULL CHECK (method IN ('mtn_manual', 'orange_manual')),
      merchant_number TEXT NOT NULL,
      merchant_name TEXT NOT NULL,
      sender_number TEXT,
      submitted_reference TEXT,
      receipt BYTEA,
      receipt_type TEXT,
      confirmed_reference TEXT,
      confirmed_at TIMESTAMPTZ,
      confirmed_by INTEGER,
      UNIQUE (method, confirmed_reference)
    )`);
  await pool.query(`ALTER TABLE kitchen_orders
    ADD COLUMN IF NOT EXISTS soxara_wallet_id TEXT,
    ADD COLUMN IF NOT EXISTS soxara_link_code TEXT,
    ADD COLUMN IF NOT EXISTS soxara_link_owner_id TEXT,
    ADD COLUMN IF NOT EXISTS soxara_started_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS soxara_failed_payment_id TEXT`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS kitchen_soxara_payment_id_idx
    ON kitchen_orders(provider_transaction_id)
    WHERE payment_method='soxara_live' AND provider_transaction_id IS NOT NULL`);
  await pool.query("CREATE INDEX IF NOT EXISTS kitchen_orders_status_idx ON kitchen_orders(status, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS kitchen_events_order_idx ON kitchen_order_events(order_id, created_at)");
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS kitchen_orders_payment_reference_idx ON kitchen_orders(payment_reference) WHERE payment_reference IS NOT NULL");
}
function ensureDb() { if (!initPromise) initPromise = initDb().catch(err => { initPromise = undefined; throw err; }); return initPromise; }
const asyncRoute = (fn: (req: Request,res: Response,next: NextFunction)=>Promise<unknown>) =>
  (req: Request,res: Response,next: NextFunction)=>{ Promise.resolve(fn(req,res,next)).catch(next); };
const orderSchema = z.object({
  customerName:z.string().trim().min(2).max(120), phone:z.string().trim().min(8).max(24),
  email:z.string().email().max(180).optional().or(z.literal("")),
  address:z.string().trim().max(600).optional(), notes:z.string().trim().max(1500).optional(),
  fulfillment:z.enum(["pickup","delivery"]),
  items:z.array(z.object({
    productId:z.string().min(1).max(80), variantId:z.string().min(1).max(80),
    quantity:z.number().int().min(1).max(50),
    expectedUnitPriceCents:z.number().int().nonnegative().nullable().optional(),
    sides:z.array(z.enum(KITCHEN_SIDES)).max(3).optional()
  })).min(1).max(30),
}).strict();
function problem(res:Response, code:number, error:string) { return res.status(code).json({success:false,error}); }
function scrubOrder(order:any, events:any[]) {
  return { id:order.id, items:order.items, subtotalCents:order.subtotal_cents,
    deliveryFeeCents:order.delivery_fee_cents,totalCents:order.total_cents,
    fulfillment:order.fulfillment,status:order.status,paymentStatus:order.payment_status,
    paymentMethod:order.payment_method,paymentCurrency:order.payment_currency,paymentAmountMinor:order.payment_amount_minor,cblRateDate:order.cbl_rate_date,cblRateSource:order.cbl_rate_source,cblRateSide:order.cbl_rate_side,exchangeRate:order.exchange_rate_lrd_per_usd?Number(order.exchange_rate_lrd_per_usd):null,driverName:order.driver_name,
    driverPhone:order.driver_phone,
    soxaraCheckoutReady:!!order.soxara_link_code,
    soxaraPaymentId:order.payment_method==="soxara_live" ? order.provider_transaction_id ?? order.soxara_failed_payment_id : null,
    events:events.map(e=>({status:e.status,note:e.note,at:e.created_at})),
    createdAt:order.created_at,updatedAt:order.updated_at };
}
async function loadOrder(id:string) {
  const q = await pool.query("SELECT * FROM kitchen_orders WHERE id=$1",[id]); return q.rows[0];
}
async function eventsFor(id:string) {
  return (await pool.query("SELECT status,note,created_at FROM kitchen_order_events WHERE order_id=$1 ORDER BY id",[id])).rows;
}
function tokenMatches(order:any, token:string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(hash,"hex"), Buffer.from(order.tracking_token_hash,"hex"));
}
function isReadyToCharge(order:any) {
  return order.status === "awaiting_payment" && order.payment_status === "unpaid" &&
    Number.isInteger(order.total_cents) && order.total_cents > 0;
}
type StaffRequest = Request & { staff?: {id:number;role:string;name:string} };
async function staffAuth(req:StaffRequest,res:Response,next:NextFunction) {
  if (!JWT_SECRET || JWT_SECRET.length < 32) return problem(res,503,"Staff authentication is not configured");
  const token = (req.headers.authorization || "").replace(/^Bearer /,"");
  try {
    const payload:any = jwt.verify(token, JWT_SECRET);
    if (payload.type !== "catering_staff" || !Number.isInteger(payload.staffId)) return problem(res,401,"Invalid staff session");
    const account = await storage.getCateringStaffById(payload.staffId);
    if (!account || !account.isActive || (!STAFF_ROLES.includes(account.role) && account.role !== DRIVER_ROLE && account.role !== FINANCE_ROLE && account.role !== SALES_ROLE && account.role !== DISPATCH_ROLE)) return problem(res,403,"Staff access denied");
    req.staff = {id:account.id,role:account.role,name:[account.firstName,account.lastName].filter(Boolean).join(" ")};
    next();
  } catch { return problem(res,401,"Sign in to Catering Operations to continue"); }
}
function allow(...roles:string[]) {
  return (req:StaffRequest,res:Response,next:NextFunction) => req.staff && roles.includes(req.staff.role) ? next() : problem(res,403,"This kitchen action is restricted to authorized staff");
}
async function addEvent(id:string,status:string,note:string|null,staffId:number|null) {
  await pool.query("INSERT INTO kitchen_order_events(order_id,status,note,staff_id) VALUES ($1,$2,$3,$4)",[id,status,note,staffId]);
}
function mtnConfigured() {
  return !!(process.env.KITCHEN_MTN_API_USER && process.env.KITCHEN_MTN_API_KEY && process.env.KITCHEN_MTN_SUBSCRIPTION_KEY &&
    MTN_ENVIRONMENT === "mtnliberia" && MTN_CURRENCY === "LRD" &&
    /^https:\/\//.test(MTN_API_BASE) && !MTN_API_BASE.includes("sandbox"));
}
async function mtnToken() {
  const encoded = Buffer.from(process.env.KITCHEN_MTN_API_USER + ":" + process.env.KITCHEN_MTN_API_KEY).toString("base64");
  const r=await fetch(MTN_API_BASE+"/collection/token/",{method:"POST",headers:{"Authorization":"Basic "+encoded,"Ocp-Apim-Subscription-Key":process.env.KITCHEN_MTN_SUBSCRIPTION_KEY!,"X-Target-Environment":MTN_ENVIRONMENT}});
  if(!r.ok) throw new Error("MTN authorization failed");
  const body:any=await r.json();
  if(!body.access_token) throw new Error("MTN access token missing");
  return body.access_token as string;
}
async function reconcileMtn(order:any) {
  if(!mtnConfigured() || order.payment_method!=="mtn" || !order.payment_reference || order.payment_status!=="pending") return order;
  const bearer=await mtnToken();
  const r=await fetch(MTN_API_BASE+"/collection/v1_0/requesttopay/"+encodeURIComponent(order.payment_reference),{
    headers:{"Authorization":"Bearer "+bearer,"X-Target-Environment":MTN_ENVIRONMENT,"Ocp-Apim-Subscription-Key":process.env.KITCHEN_MTN_SUBSCRIPTION_KEY!}
  });
  if(!r.ok) throw new Error("MTN payment status unavailable");
  const info:any=await r.json();
  if(info.status==="SUCCESSFUL" && info.currency==="LRD" &&
    Number.isInteger(order.payment_amount_minor) &&
    Math.round(Number(info.amount)*100)===order.payment_amount_minor) {
    const verified=await pool.query("UPDATE kitchen_orders SET payment_status='paid',status='paid',provider_transaction_id=$2,updated_at=NOW() WHERE id=$1 AND payment_status='pending' AND status='awaiting_payment' RETURNING id",[order.id,info.financialTransactionId||order.payment_reference]);
    if(verified.rowCount) await addEvent(order.id,"paid","MTN payment verified with provider",null);
  } else if(["FAILED","REJECTED","EXPIRED"].includes(info.status)) {
    await pool.query("UPDATE kitchen_orders SET payment_status='unpaid',payment_reference=NULL,updated_at=NOW() WHERE id=$1 AND payment_status='pending'",[order.id]);
  }
  return loadOrder(order.id);
}
router.get("/catalog",asyncRoute(async(_req,res)=>{
  res.set("Cache-Control","no-store");
  const products = (await readKitchenMenu()).filter(product => product.published);
  res.json({success:true,products,sides:KITCHEN_SIDES,
    payments:{soxaraLive:!!liveSoxaraConfig(),soxaraSandbox:!!soxaraSandboxConfig(),card:!!stripe,mtn:mtnConfigured(),orange:false,manualMtn:!!manualMerchant("mtn_manual"),manualOrange:!!manualMerchant("orange_manual")},
    note:"Delivery fees require staff quotation where applicable. Payment is confirmed after provider verification."});
}));
router.get("/catalog/photos/:id",asyncRoute(async(req,res)=>{
  const id = kitchenMenuId.safeParse(req.params.id);
  if (!id.success) return problem(res,404,"Menu photo unavailable");
  const image = await readKitchenMenuPhoto(id.data);
  if (!image) return problem(res,404,"Menu photo unavailable");
  return res.set({"Content-Type":image.type,"Cache-Control":"no-cache","X-Content-Type-Options":"nosniff"}).send(image.photo);
}));

router.get("/staff/menu",staffAuth,allow(...KITCHEN_MENU_ROLES),asyncRoute(async(_req,res)=>{
  res.set("Cache-Control","no-store");
  return res.json({success:true,items:await readKitchenMenu()});
}));
const updateMenuItem = asyncRoute(async(req:StaffRequest,res)=>{
  const id = kitchenMenuId.optional().safeParse(req.params.id);
  const input = kitchenMenuInput.safeParse(req.body);
  if (!id.success || !input.success) return problem(res,400,"Enter a name, description and at least one valid size or price");
  const photo = input.data.photo ? decodeKitchenMenuPhoto(input.data.photo) : null;
  if (input.data.photo && !photo) return problem(res,400,"Upload a valid JPEG, PNG or WebP photo up to 4 MB");
  const item = await saveKitchenMenuItem(id.data,input.data,photo,req.staff!.id);
  if (!item) return problem(res,409,"This item changed. Reload the menu before saving again");
  return res.status(id.data ? 200 : 201).json({success:true,item});
});
router.post("/staff/menu",staffAuth,allow(...KITCHEN_MENU_ROLES),updateMenuItem);
router.put("/staff/menu/:id",staffAuth,allow(...KITCHEN_MENU_ROLES),updateMenuItem);
router.get("/fx",asyncRoute(async(_req,res)=>{
  try {
    const cbl = await getOfficialCblRate();
    return res.json({success:true,cbl});
  } catch {
    return problem(res,503,"Official CBL rates could not be verified. LRD checkout is temporarily unavailable.");
  }
}));
router.post("/orders",asyncRoute(async(req,res)=>{
  await ensureDb();
  const data=orderSchema.safeParse(req.body);
  if(!data.success) return problem(res,400,"Please review order details and required fields");
  if(data.data.fulfillment==="delivery" && !data.data.address?.trim()) return problem(res,400,"Delivery address is required");
  const snapshot:any[]=[];
  const catalog = new Map((await readKitchenMenu()).filter(product => product.published).map(product => [product.id, product]));
  let subtotal=0; let quoteRequired=false;
  for(const item of data.data.items){
    const product=catalog.get(item.productId);
    const variant=product?.variants.find(v=>v.id===item.variantId);
    if(!product || !variant) return problem(res,400,"An item or size is no longer available");
    if(item.expectedUnitPriceCents!==undefined && item.expectedUnitPriceCents!==variant.priceCents)
      return problem(res,409,"A menu price changed. Refresh the menu and review your order");
    const sides=item.sides || [];
    if(sides.length && !product.sidesEligible) return problem(res,400,"Side selections are not available for this item");
    if(new Set(sides).size !== sides.length) return problem(res,400,"Choose distinct side items");
    if(sides.length && sides.length!==3) return problem(res,400,"Select exactly three sides or none");
    // One from each advertised group for eligible meals.
    if(sides.length && (!sides.some(s=>s==="Plantain"||s==="Fries") ||
      !sides.some(s=>s==="Cuscus"||s==="Ajika") || !sides.includes("Vegetable Salad"))) {
      return problem(res,400,"Choose one starch, one traditional side, and vegetable salad");
    }
    if(variant.priceCents===null) quoteRequired=true;
    else subtotal+=variant.priceCents*item.quantity;
    snapshot.push({productId:product.id,name:product.name,variantId:variant.id,variant:variant.label,
      unitPriceCents:variant.priceCents,quantity:item.quantity,sides});
  }
  if(subtotal>20000000) return problem(res,400,"Please contact Catering for large orders");
  const id=crypto.randomUUID(), token=crypto.randomBytes(32).toString("hex");
  const tokenHash=crypto.createHash("sha256").update(token).digest("hex");
  const needsQuote=quoteRequired || data.data.fulfillment==="delivery";
  const status=needsQuote?"awaiting_quote":"awaiting_payment";
  const total=needsQuote?null:subtotal;
  await pool.query(
    "INSERT INTO kitchen_orders(id,tracking_token_hash,customer_name,phone,email,delivery_address,notes,fulfillment,items,subtotal_cents,delivery_fee_cents,total_cents,status,payment_status) "+
    "VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,'unpaid')",
    [id,tokenHash,data.data.customerName,data.data.phone,data.data.email||null,data.data.address||null,
      data.data.notes||null,data.data.fulfillment,JSON.stringify(snapshot),quoteRequired?null:subtotal,
      data.data.fulfillment==="pickup"?0:null,total,status]
  );
  await addEvent(id,status,needsQuote?(quoteRequired?"Awaiting final item price quotation":"Awaiting delivery fee quotation"):"Order placed, awaiting payment",null);
  const created=await loadOrder(id);
  return res.status(201).json({success:true,id,trackingToken:token,order:scrubOrder(created,await eventsFor(id))});
}));
router.get("/orders/:id/track",asyncRoute(async(req,res)=>{
  await ensureDb();
  const order=await loadOrder(req.params.id);
  if(!order || !tokenMatches(order,String(req.query.token||""))) return problem(res,404,"Order not found");
  const manual = manualMethod.safeParse(order.payment_method).success
    ? (await pool.query("SELECT merchant_number, merchant_name, submitted_reference IS NOT NULL AS submitted FROM kitchen_manual_payments WHERE order_id=$1", [order.id])).rows[0]
    : null;
  res.set("Cache-Control", "no-store");
  return res.json({success:true,order:{...scrubOrder(order,await eventsFor(order.id)), manualPayment: manual ?? null}});
}));
router.post("/orders/:id/manual-payment",asyncRoute(async(req,res)=>{
  await ensureDb();
  const method = manualMethod.safeParse(req.body?.method);
  if (!method.success) return problem(res,400,"Select a manual payment provider");
  const order = await loadOrder(req.params.id);
  if (!order || !tokenMatches(order,String(req.body?.token || ""))) return problem(res,404,"Order not found");
  const merchant = manualMerchant(method.data);
  if (!merchant) return problem(res,503,"Manual payments are unavailable for this provider");
  if (!isReadyToCharge(order)) return problem(res,409,"Order must have a final total and no payment in progress");
  const result = await pool.query(`
    WITH claimed AS (
      UPDATE kitchen_orders SET payment_status='pending', payment_method=$2,
        payment_amount_minor=total_cents, payment_currency='USD', updated_at=NOW()
      WHERE id=$1 AND status='awaiting_payment' AND payment_status='unpaid'
        AND payment_reference IS NULL AND total_cents=$5 AND currency='USD'
      RETURNING id
    )
    INSERT INTO kitchen_manual_payments(order_id, method, merchant_number, merchant_name)
    SELECT id,$2,$3,$4 FROM claimed RETURNING order_id
  `, [order.id,method.data,merchant.number,merchant.name,order.total_cents]);
  if (!result.rowCount) return problem(res,409,"The order changed. Refresh before transferring funds.");
  return res.status(201).json({success:true});
}));
router.post("/orders/:id/manual-payment/receipt",asyncRoute(async(req,res)=>{
  await ensureDb();
  const order = await loadOrder(req.params.id);
  if (!order || !tokenMatches(order,String(req.body?.token || ""))) return problem(res,404,"Order not found");
  const input = z.object({
    reference:transactionReference,
    sender:phoneNumber.transform(value=>value.replace(/^\+/,"")),
    type:z.enum(receiptTypes),
    receipt:z.string().min(4).max(2_796_204).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }).safeParse(req.body);
  if (!input.success) return problem(res,400,"Provide the sender number, transaction reference and a JPG, PNG or PDF up to 2 MB.");
  const { reference,sender,type,receipt } = input.data;
  const file = Buffer.from(receipt,"base64");
  const signature = { "image/png":"89504e470d0a1a0a", "image/jpeg":"ffd8ff", "application/pdf":"255044462d" }[type];
  if (file.length > 2_097_152 || file.toString("base64") !== receipt || !file.toString("hex",0,8).startsWith(signature))
    return problem(res,400,"Receipt does not match its declared file type or size");
  const saved = await pool.query(`
    UPDATE kitchen_manual_payments m SET sender_number=$2, submitted_reference=$3, receipt=$4, receipt_type=$5
    FROM kitchen_orders o WHERE m.order_id=$1 AND o.id=m.order_id
      AND o.status='awaiting_payment' AND o.payment_status='pending'
      AND m.submitted_reference IS NULL RETURNING m.order_id
  `, [order.id,sender,reference,file,type]);
  if (!saved.rowCount) return problem(res,409,"This order is not accepting receipt submissions");
  return res.status(201).json({success:true});
}));
router.post("/orders/:id/pay",asyncRoute(async(req,res)=>{
  await ensureDb();
  const order=await loadOrder(req.params.id);
  if(!order || !tokenMatches(order,String(req.body?.token||""))) return problem(res,404,"Order not found");
  if (req.body?.method === "soxara_live") {
    const config = liveSoxaraConfig();
    if (!config) return problem(res,503,"SoXara live checkout is unavailable");
    const wallet = config.wallets.catering;
    const amount = order.total_cents;
    if (!Number.isSafeInteger(amount) || amount <= 0 || order.currency !== "USD")
      return problem(res,409,"The order must have a final USD total");

    const claim = await pool.query(`
      UPDATE kitchen_orders SET payment_method='soxara_live',
        payment_status=CASE WHEN payment_status='failed' THEN 'failed' ELSE 'pending' END,
        payment_amount_minor=$2, payment_currency='USD', soxara_wallet_id=$3,
        soxara_started_at=COALESCE(soxara_started_at,NOW()), updated_at=NOW()
      WHERE id=$1 AND total_cents=$2 AND currency='USD' AND status='awaiting_payment'
        AND ((payment_status='unpaid' AND payment_reference IS NULL)
          OR (payment_status IN ('pending','failed') AND payment_method='soxara_live'
              AND soxara_wallet_id=$3))
      RETURNING payment_status, soxara_link_code,
        soxara_started_at > NOW() - INTERVAL '23 hours' AS can_retry_link_creation
    `, [order.id,amount,wallet]);
    const claimed = claim.rows[0];
    if (!claimed) return problem(res,409,"The order payment has changed. Refresh order tracking");
    if (claimed.soxara_link_code) return res.json({success:true,paymentStatus:claimed.payment_status,
      checkoutUrl:soxaraCheckoutUrl(claimed.soxara_link_code)});
    if (!claimed.can_retry_link_creation)
      return problem(res,409,"Contact TOTAG to reconcile the existing checkout before trying again");

    let checkoutStage = "provider_link";
    try {
      const link = await createLiveSoxaraLink(config,{
        subsidiary:"catering", orderId:order.id, title:"TOTAG Kitchen order " + order.id,
        amount, currency:"USD", redirectPath:"/catering/kitchen/track?soxara_return=1",
      });
      checkoutStage = "save_link";
      const saved = await pool.query(`
        UPDATE kitchen_orders SET payment_reference=$2, soxara_link_code=$3,
          soxara_link_owner_id=COALESCE(soxara_link_owner_id,$5::text), updated_at=NOW()
        WHERE id=$1 AND payment_method='soxara_live' AND payment_status IN ('pending','failed')
          AND soxara_wallet_id=$4 AND (payment_reference IS NULL OR payment_reference=$2)
          AND (soxara_link_owner_id IS NULL OR $5::text IS NULL OR soxara_link_owner_id=$5::text)
        RETURNING payment_status
      `, [order.id,link.id,link.code,wallet,link.ownerId]);
      if (!saved.rowCount) return problem(res,409,"The order payment has changed. Refresh order tracking");
      return res.json({success:true,paymentStatus:saved.rows[0].payment_status,checkoutUrl:soxaraCheckoutUrl(link.code)});
    } catch (error) {
      const code = checkoutStage === "save_link" ? (error as { code?: unknown } | null)?.code : null;
      const databaseCode = typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
      console.warn("Kitchen SoXara checkout failed", {
        stage: checkoutStage,
        category: error instanceof SoxaraCheckoutError ? error.category : "unexpected",
        databaseCode,
      });
      return problem(res,502,"SoXara checkout is temporarily unavailable. Reopen this order to retry");
    }
  }
  if (req.body?.method === "soxara_sandbox") {
    const config = soxaraSandboxConfig();
    if (!config) return problem(res,503,"SoXara sandbox checkout is disabled");
    const amount = order.total_cents;
    if (!Number.isSafeInteger(amount) || amount <= 0 || order.currency !== "USD")
      return problem(res,409,"The order must have a final USD total");

    const claim = await pool.query(`
      UPDATE kitchen_orders SET payment_method='soxara_sandbox',
        payment_status=CASE WHEN payment_status='failed' THEN 'failed' ELSE 'pending' END,
        payment_amount_minor=$2, payment_currency='USD', updated_at=NOW()
      WHERE id=$1 AND total_cents=$2 AND currency='USD' AND status='awaiting_payment'
        AND ((payment_status='unpaid' AND payment_reference IS NULL)
          OR (payment_status IN ('pending','failed') AND payment_method='soxara_sandbox'))
      RETURNING id
    `, [order.id, amount]);
    if (!claim.rowCount) return problem(res,409,"This order is not eligible for sandbox checkout");

    try {
      const link = await createSoxaraTestLink(config.key, order.id, amount);
      const saved = await pool.query(`
        UPDATE kitchen_orders SET payment_reference=$2, updated_at=NOW()
        WHERE id=$1 AND payment_method='soxara_sandbox' AND payment_status IN ('pending','failed')
          AND (payment_reference IS NULL OR payment_reference=$2)
        RETURNING payment_status
      `, [order.id, link.id]);
      if (!saved.rowCount) return problem(res,409,"The order payment has changed. Refresh order tracking");
      return res.json({success:true,paymentStatus:saved.rows[0].payment_status,checkoutUrl:link.checkoutUrl});
    } catch {
      return problem(res,502,"SoXara checkout is temporarily unavailable. Retry the same sandbox checkout");
    }
  }
  if(!isReadyToCharge(order)) return problem(res,409,"Order must have final prices and no payment in progress");
  const method = req.body?.method;
  if(method!=="card" && method!=="mtn") return problem(res,400,"Select a supported payment method");
  if(method==="card" && !stripe) return problem(res,503,"Card checkout is not activated for this merchant");
  if(method==="mtn" && !mtnConfigured()) return problem(res,503,"MTN Mobile Money checkout is not activated");
  // All LRD charges use a freshly verified official CBL daily selling rate.
  // Historical orders store the actual rate snapshot used at payment initiation.
  let cbl: Awaited<ReturnType<typeof getOfficialCblRate>> | null = null;
  if(method==="mtn") {
    try { cbl = await getOfficialCblRate(); }
    catch { return problem(res,503,"Official CBL exchange rate unavailable or stale; LRD payments are temporarily disabled"); }
  }
  const ref=crypto.randomUUID();
  const amountMinor = cbl ? usdCentsToLrdCents(order.total_cents,cbl.selling) : order.total_cents;
  const currency = cbl ? "LRD" : "USD";
  if(!Number.isSafeInteger(amountMinor) || amountMinor<=0) return problem(res,400,"Payment amount cannot be calculated");
  if(cbl && (Number(req.body?.expectedLrdAmountMinor)!==amountMinor ||
      String(req.body?.cblDate||"")!==cbl.date ||
      Number(req.body?.cblSellingRate)!==cbl.selling))
    return problem(res,409,"The official CBL exchange rate or converted amount has changed. Refresh the rate and review checkout.");
  const claimed=await pool.query("UPDATE kitchen_orders SET payment_status='pending',payment_method=$2,payment_reference=$3,payment_amount_minor=$4,payment_currency=$5,exchange_rate_lrd_per_usd=$6,cbl_rate_date=$7,cbl_rate_source=$8,cbl_rate_side=$9,updated_at=NOW() WHERE id=$1 AND status='awaiting_payment' AND payment_status='unpaid' AND payment_reference IS NULL RETURNING id",
    [order.id,method,ref,amountMinor,currency,cbl?.selling??null,cbl?.date??null,cbl?.sourceUrl??null,cbl?.rateSide??null]);
  if(!claimed.rowCount) return problem(res,409,"Payment has already been initiated");
  try {
    if(method==="card" && stripe) {
      const host=(process.env.KITCHEN_PUBLIC_ORIGIN||"https://totaggroup.com").replace(/\/$/,"");
      const session=await stripe.checkout.sessions.create({
        mode:"payment",client_reference_id:order.id,
        line_items:[{price_data:{currency:"usd",unit_amount:order.total_cents,
          product_data:{name:"TOTAG Kitchen order "+order.id}},quantity:1}],
        success_url:host+"/catering/kitchen/track",
        cancel_url:host+"/catering/kitchen/track",
        metadata:{kitchen_order_id:order.id,kitchen_payment_ref:ref},
      },{idempotencyKey:"kitchen-"+ref});
      await pool.query("UPDATE kitchen_orders SET provider_transaction_id=$2 WHERE id=$1",[order.id,session.id]);
      return res.json({success:true,paymentStatus:"pending",checkoutUrl:session.url});
    }
    if(method==="mtn") {
      const phone=String(req.body.phone||order.phone).replace(/[\s()+-]/g,"");
      if(!/^231\d{9}$/.test(phone)) throw new Error("Enter a valid Liberia mobile money number (231XXXXXXXXX)");
      const bearer=await mtnToken();
      const response=await fetch(MTN_API_BASE+"/collection/v1_0/requesttopay",{
        method:"POST",
        headers:{"Authorization":"Bearer "+bearer,"X-Target-Environment":MTN_ENVIRONMENT,
          "Ocp-Apim-Subscription-Key":process.env.KITCHEN_MTN_SUBSCRIPTION_KEY!,
          "X-Reference-Id":ref,"Content-Type":"application/json"},
        body:JSON.stringify({amount:(amountMinor/100).toFixed(2),currency:"LRD",externalId:order.id,
          payer:{partyIdType:"MSISDN",partyId:phone},payerMessage:"TOTAG Kitchen order",payeeNote:"TOTAG Kitchen"})
      });
      if(response.status!==202) throw new Error("MTN did not accept the payment request");
      return res.json({success:true,paymentStatus:"pending",amountLrd:(amountMinor/100).toFixed(2),message:"Approve the MTN MoMo prompt only if the displayed LRD amount matches your checkout confirmation."});
    }
  } catch(err:any) {
    await pool.query("UPDATE kitchen_orders SET payment_status='unpaid',payment_reference=NULL,payment_method=NULL,payment_amount_minor=NULL,payment_currency=NULL,exchange_rate_lrd_per_usd=NULL,cbl_rate_date=NULL,cbl_rate_source=NULL,cbl_rate_side=NULL,updated_at=NOW() WHERE id=$1 AND payment_reference=$2 AND payment_status='pending'",[order.id,ref]);
    return problem(res,502,err.message||"Payment initiation failed");
  }
}));
router.post("/orders/:id/verify",asyncRoute(async(req,res)=>{
  await ensureDb();
  const order=await loadOrder(req.params.id);
  if(!order || !tokenMatches(order,String(req.body?.token||""))) return problem(res,404,"Order not found");
  let latest=order;
  if(order.payment_method==="mtn" && order.payment_status==="pending") latest=await reconcileMtn(order);
  const paymentId = req.body?.soxaraPaymentId;
  if (order.payment_method === "soxara_live" && order.status === "awaiting_payment" &&
      order.payment_reference && typeof paymentId === "string" && paymentId) {
    const config = liveSoxaraConfig();
    if (config) {
      const observed = await lookupLiveSoxaraPayment(config, paymentId).catch(() => null);
      if (observed?.payment.payment_link_id === order.payment_reference) {
        const result = await applyLiveSoxaraPayment(order, observed);
        if (result === 204) latest = await loadOrder(order.id) ?? latest;
      }
    }
  }
  return res.json({success:true,order:scrubOrder(latest,await eventsFor(order.id))});
}));
router.use("/staff/inventory",staffAuth,allow(...STAFF_ROLES),kitchenInventoryRoutes);
router.use("/staff/team",staffAuth,allow(...STAFF_ROLES),kitchenStaffRoutes);
router.get("/staff/orders",staffAuth,allow(...MANAGERS,"head_chef","logistics_coordinator","food_safety_supervisor"),asyncRoute(async(req,res)=>{
  await ensureDb();
  const rows=(await pool.query("SELECT id,customer_name,phone,email,delivery_address,notes,fulfillment,items,subtotal_cents,delivery_fee_cents,total_cents,status,payment_status,payment_method,driver_staff_id,driver_name,driver_phone,created_at FROM kitchen_orders ORDER BY created_at DESC LIMIT 200")).rows;
  const role = (req as StaffRequest).staff!.role;
  return res.json({success:true,orders:rows,canReviewManual:MANUAL_REVIEW_ROLES.includes(role),canManageMenu:canManageKitchenMenu(role)});
}));
router.get("/staff/sales-quotes",staffAuth,allow(SALES_ROLE),asyncRoute(async(_req,res)=>{
  await ensureDb();
  const {rows}=await pool.query(`
    SELECT id,customer_name,phone,email,delivery_address,notes,fulfillment,items,
      subtotal_cents,delivery_fee_cents,total_cents,status,payment_status,created_at
    FROM kitchen_orders WHERE status IN ('awaiting_quote','awaiting_payment')
    ORDER BY CASE WHEN status='awaiting_quote' THEN 0 ELSE 1 END, created_at DESC LIMIT 200
  `);
  res.set("Cache-Control","no-store");
  return res.json({success:true,orders:rows,canReviewManual:false});
}));
router.patch("/staff/orders/:id/quote",staffAuth,allow(...MANAGERS,SALES_ROLE),asyncRoute(async(req,res)=>{
  await ensureDb();
  const input=z.object({deliveryFeeCents:z.number().int().nonnegative().max(200000).optional(),
    juicePrices:z.record(z.number().int().min(1).max(100000)).optional()}).safeParse(req.body);
  if(!input.success) return problem(res,400,"Invalid quote values");
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const row=(await client.query("SELECT * FROM kitchen_orders WHERE id=$1 FOR UPDATE",[req.params.id])).rows[0];
    if(!row || row.status!=="awaiting_quote") {await client.query("ROLLBACK");return problem(res,409,"Order is not awaiting a quote");}
    const items=row.items.map((item:any)=>({...item}));
    for(const item of items) if(item.unitPriceCents===null && input.data.juicePrices?.[item.productId+":"+item.variantId]!==undefined)
      item.unitPriceCents=input.data.juicePrices[item.productId+":"+item.variantId];
    const unresolved=items.some((x:any)=>x.unitPriceCents===null);
    const delivery=row.fulfillment==="pickup"?0:(input.data.deliveryFeeCents??row.delivery_fee_cents);
    const subtotal=unresolved?null:items.reduce((sum:number,x:any)=>sum+x.unitPriceCents*x.quantity,0);
    const ready=!unresolved && delivery!==null;
    const status=ready?"awaiting_payment":"awaiting_quote";
    await client.query("UPDATE kitchen_orders SET items=$2::jsonb,subtotal_cents=$3,delivery_fee_cents=$4,total_cents=$5,status=$6,updated_at=NOW() WHERE id=$1",
      [row.id,JSON.stringify(items),subtotal,delivery,ready?subtotal+delivery:null,status]);
    await client.query("INSERT INTO kitchen_order_events(order_id,status,note,staff_id) VALUES ($1,$2,$3,$4)",
      [row.id,status,ready?"Final price and delivery fee confirmed":"Quote partially updated",(req as StaffRequest).staff!.id]);
    await client.query("COMMIT");
    if ((req as StaffRequest).staff!.role===SALES_ROLE) return res.json({success:true});
    return res.json({success:true,order:await loadOrder(row.id)});
  } catch(e){await client.query("ROLLBACK");throw e;} finally {client.release();}
}));
router.patch("/staff/orders/:id/status",staffAuth,asyncRoute(async(req,res)=>{
  await ensureDb();
  const staff=(req as StaffRequest).staff!;
  const status=String(req.body?.status||"");
  const note=String(req.body?.note||"").slice(0,400);
  const roleByStatus:Record<string,string[]>={accepted:MANAGERS,preparing:[...MANAGERS,"head_chef"],ready:[...MANAGERS,"head_chef","food_safety_supervisor"],collected:MANAGERS,dispatched:[...MANAGERS,"logistics_coordinator"],delivered:[...MANAGERS,"logistics_coordinator"]};
  if(!roleByStatus[status]?.includes(staff.role)) return problem(res,403,"You cannot make that status change");
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const current=(await client.query("SELECT * FROM kitchen_orders WHERE id=$1 FOR UPDATE",[req.params.id])).rows[0];
    if(!current || nextKitchenStatus(current)!==status || current.payment_status!=="paid") {await client.query("ROLLBACK");return problem(res,409,"Invalid order transition or unverified payment");}
    if (status==="dispatched" && !current.driver_staff_id && (!current.driver_name?.trim() || !current.driver_phone?.trim())) {
      await client.query("ROLLBACK");
      return problem(res,409,"Assign a delivery rider before dispatching the order");
    }
    await client.query("UPDATE kitchen_orders SET status=$2,updated_at=NOW() WHERE id=$1",[current.id,status]);
    await client.query("INSERT INTO kitchen_order_events(order_id,status,note,staff_id) VALUES($1,$2,$3,$4)",[current.id,status,note||null,staff.id]);
    await client.query("COMMIT");
    return res.json({success:true});
  }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
}));
router.get("/staff/dispatch-orders",staffAuth,allow(DISPATCH_ROLE),asyncRoute(async(req,res)=>{
  await ensureDb();
  const {rows} = await pool.query(`
    SELECT id,customer_name,phone,delivery_address,fulfillment,items,subtotal_cents,delivery_fee_cents,
      total_cents,status,payment_status,driver_staff_id,driver_name,created_at
    FROM kitchen_orders
    WHERE fulfillment='delivery' AND payment_status='paid' AND status IN ('preparing','ready','dispatched','delivered')
    ORDER BY CASE WHEN status='delivered' THEN 1 ELSE 0 END, created_at DESC LIMIT 200
  `);
  res.set("Cache-Control","no-store");
  return res.json({success:true,orders:rows,staff:{name:(req as StaffRequest).staff!.name,title:"Kitchen Dispatcher"}});
}));
router.get("/staff/drivers",staffAuth,allow(...MANAGERS,"logistics_coordinator",DISPATCH_ROLE),asyncRoute(async(_req,res)=>{
  const {rows}=await pool.query(`
    SELECT id, concat_ws(' ', first_name, last_name) AS name
    FROM catering_staff WHERE is_active AND role=$1 ORDER BY first_name,last_name,id
  `, [DRIVER_ROLE]);
  return res.json({success:true,drivers:rows});
}));
router.patch("/staff/orders/:id/driver",staffAuth,allow(...MANAGERS,"logistics_coordinator",DISPATCH_ROLE),asyncRoute(async(req,res)=>{
  await ensureDb();
  const body=z.object({driverId:z.number().int().positive()}).strict().safeParse(req.body);
  if(!body.success) return problem(res,400,"Select a delivery staff account");
  const result=await pool.query(`
    WITH assigned AS (
      UPDATE kitchen_orders AS o
      SET driver_staff_id=d.id,driver_name=concat_ws(' ',d.first_name,d.last_name),
          driver_phone=d.phone,updated_at=NOW()
      FROM catering_staff AS d
      WHERE o.id=$1 AND d.id=$2 AND d.is_active AND d.role=$4
        AND o.fulfillment='delivery' AND o.payment_status='paid' AND o.status IN ('preparing','ready')
        AND o.driver_staff_id IS DISTINCT FROM d.id
      RETURNING o.id
    )
    INSERT INTO kitchen_order_events(order_id,status,note,staff_id)
    SELECT id,'driver_assigned','Courier assigned',$3 FROM assigned RETURNING order_id
  `, [req.params.id,body.data.driverId,(req as StaffRequest).staff!.id,DRIVER_ROLE]);
  if(!result.rowCount) return problem(res,409,"Select a different active driver for a paid delivery that is preparing or ready");
  return res.json({success:true});
}));
router.get("/driver/orders",staffAuth,allow(DRIVER_ROLE),asyncRoute(async(req,res)=>{
  await ensureDb();
  const {rows}=await pool.query(`
    SELECT id, status, created_at,
      CASE WHEN status IN ('ready','dispatched') THEN customer_name END AS customer_name,
      CASE WHEN status IN ('ready','dispatched') THEN phone END AS phone,
      CASE WHEN status IN ('ready','dispatched') THEN delivery_address END AS delivery_address
    FROM kitchen_orders WHERE driver_staff_id=$1 AND fulfillment='delivery'
      AND payment_status='paid' AND (
        status IN ('preparing','ready','dispatched')
        OR (status='delivered' AND updated_at >= NOW() - interval '7 days')
      )
    ORDER BY CASE WHEN status='delivered' THEN 1 ELSE 0 END, created_at DESC
  `,[(req as StaffRequest).staff!.id]);
  res.set("Cache-Control","no-store");
  return res.json({success:true,orders:rows});
}));
router.patch("/driver/orders/:id/status",staffAuth,allow(DRIVER_ROLE),asyncRoute(async(req,res)=>{
  await ensureDb();
  const input=z.object({status:z.enum(["dispatched","delivered"])}).strict().safeParse(req.body);
  if(!input.success) return problem(res,400,"Select a valid delivery milestone");
  const {status}=input.data;
  const previous=status==="dispatched"?"ready":"dispatched";
  const result=await pool.query(`
    WITH advanced AS (
      UPDATE kitchen_orders SET status=$3,updated_at=NOW()
      WHERE id=$1 AND driver_staff_id=$2 AND status=$4
        AND fulfillment='delivery' AND payment_status='paid'
      RETURNING id
    )
    INSERT INTO kitchen_order_events(order_id,status,staff_id)
    SELECT id,$3,$2 FROM advanced RETURNING order_id
  `,[req.params.id,(req as StaffRequest).staff!.id,status,previous]);
  if(!result.rowCount) return problem(res,404,"No matching assigned delivery");
  return res.json({success:true});
}));
router.get("/staff/manual-payments",staffAuth,allow(...MANUAL_REVIEW_ROLES),asyncRoute(async(_req,res)=>{
  await ensureDb();
  const {rows}=await pool.query(`
    SELECT o.id,m.method,o.payment_amount_minor,o.payment_currency
    FROM kitchen_manual_payments m JOIN kitchen_orders o ON o.id=m.order_id
    WHERE m.confirmed_at IS NULL AND m.submitted_reference IS NOT NULL AND m.receipt IS NOT NULL
      AND o.payment_method=m.method AND o.payment_status='pending' AND o.status='awaiting_payment'
    ORDER BY o.updated_at ASC LIMIT 200
  `);
  res.set("Cache-Control","no-store");
  return res.json({success:true,payments:rows});
}));
router.get("/staff/orders/:id/manual-payment",staffAuth,allow(...MANUAL_REVIEW_ROLES),asyncRoute(async(req,res)=>{
  await ensureDb();
  const row = (await pool.query(`
    SELECT m.method,m.merchant_number,m.merchant_name,m.sender_number,m.submitted_reference,
      m.confirmed_at,o.payment_amount_minor,o.payment_currency
    FROM kitchen_manual_payments m JOIN kitchen_orders o ON o.id=m.order_id WHERE m.order_id=$1
  `, [req.params.id])).rows[0];
  if (!row) return problem(res,404,"Manual payment not found");
  res.set("Cache-Control","no-store");
  return res.json({success:true,payment:row});
}));
router.get("/staff/orders/:id/manual-payment/receipt",staffAuth,allow(...MANUAL_REVIEW_ROLES),asyncRoute(async(req,res)=>{
  await ensureDb();
  const row = (await pool.query("SELECT receipt,receipt_type FROM kitchen_manual_payments WHERE order_id=$1",[req.params.id])).rows[0];
  if (!row?.receipt) return problem(res,404,"Receipt not found");
  const extension = {"image/jpeg":"jpg","image/png":"png","application/pdf":"pdf"}[row.receipt_type as typeof receiptTypes[number]];
  if (!extension) return problem(res,404,"Receipt not found");
  return res.set({
    "Content-Type":"application/octet-stream", "Cache-Control":"no-store",
    "Content-Disposition":'attachment; filename="payment-receipt.'+extension+'"',
    "X-Content-Type-Options":"nosniff",
  }).send(row.receipt);
}));
router.post("/staff/orders/:id/manual-payment/confirm",staffAuth,allow(...MANUAL_REVIEW_ROLES),asyncRoute(async(req,res)=>{
  await ensureDb();
  const input = z.object({
    reference:transactionReference, amountMinor:z.number().int().positive().max(2147483647),
    currency:z.literal("USD"), merchantNumber:phoneNumber,
    sender:phoneNumber.transform(value=>value.replace(/^\+/,"")),
  }).strict().safeParse(req.body);
  if (!input.success) return problem(res,400,"Enter the transaction details from the merchant receiving account");
  const { reference, amountMinor, currency, merchantNumber, sender } = input.data;
  const staffId = (req as StaffRequest).staff!.id;
  try {
    const result = await pool.query(`
      WITH confirmed AS (
        UPDATE kitchen_manual_payments m SET confirmed_reference=$2, confirmed_at=NOW(), confirmed_by=$6
        FROM kitchen_orders o WHERE m.order_id=$1 AND o.id=m.order_id AND o.payment_method=m.method
          AND o.status='awaiting_payment' AND o.payment_status='pending'
          AND m.confirmed_at IS NULL AND m.submitted_reference=$2
          AND o.payment_amount_minor=$3 AND o.payment_currency=$4
          AND ltrim(m.merchant_number,'+')=ltrim($5,'+') AND m.sender_number=$7
        RETURNING m.order_id
      ), paid AS (
        UPDATE kitchen_orders o SET status='paid', payment_status='paid', updated_at=NOW()
        FROM confirmed WHERE o.id=confirmed.order_id RETURNING o.id
      )
      INSERT INTO kitchen_order_events(order_id,status,note,staff_id)
      SELECT id,'paid','Payment confirmed against the merchant receiving account',$6 FROM paid RETURNING order_id
    `, [req.params.id,reference,amountMinor,currency,merchantNumber,staffId,sender]);
    if (!result.rowCount) return problem(res,409,"Merchant details do not match a pending receipt, or the order was already verified");
  } catch (error) {
    if ((error as {code?:string}).code === "23505") return problem(res,409,"This provider transaction was already used");
    throw error;
  }
  return res.json({success:true});
}));
router.post("/staff/orders/:id/reconcile",staffAuth,allow(...MANAGERS),asyncRoute(async(req,res)=>{
  await ensureDb();
  const order=await loadOrder(req.params.id);
  if(!order) return problem(res,404,"Order not found");
  const latest=await reconcileMtn(order);
  return res.json({success:true,order:latest});
}));
export async function kitchenStripeWebhook(req:Request,res:Response) {
  if(!stripe || !process.env.KITCHEN_STRIPE_WEBHOOK_SECRET) return problem(res,503,"Card webhook is not configured");
  let event:Stripe.Event;
  try {
    event=stripe.webhooks.constructEvent(req.body, String(req.headers["stripe-signature"]||""),process.env.KITCHEN_STRIPE_WEBHOOK_SECRET);
  }catch{return problem(res,400,"Invalid Stripe webhook signature");}
  if(event.type==="checkout.session.completed"){
    const session=event.data.object as Stripe.Checkout.Session;
    if(session.payment_status==="paid" && session.currency==="usd" && session.metadata?.kitchen_order_id && session.metadata.kitchen_payment_ref){
      try {
        await ensureDb();
        const update=await pool.query(
          "UPDATE kitchen_orders SET payment_status='paid',status='paid',updated_at=NOW() WHERE id=$1 AND payment_reference=$2 AND provider_transaction_id=$3 AND total_cents=$4 AND payment_status='pending' AND status='awaiting_payment' RETURNING id",
          [session.metadata.kitchen_order_id,session.metadata.kitchen_payment_ref,session.id,session.amount_total]);
        if(update.rowCount) await addEvent(update.rows[0].id,"paid","Card payment verified by signed provider webhook",null);
      } catch(e) {console.error("Kitchen webhook database error",e);return problem(res,500,"Webhook could not be persisted");}
    }
  }
  if(event.type==="checkout.session.expired"){
    const session=event.data.object as Stripe.Checkout.Session;
    if(session.metadata?.kitchen_order_id && session.metadata.kitchen_payment_ref){
      try{
        await ensureDb();
        await pool.query("UPDATE kitchen_orders SET payment_status='unpaid',payment_reference=NULL,payment_method=NULL,provider_transaction_id=NULL,updated_at=NOW() WHERE id=$1 AND payment_reference=$2 AND provider_transaction_id=$3 AND payment_status='pending' AND status='awaiting_payment'",[session.metadata.kitchen_order_id,session.metadata.kitchen_payment_ref,session.id]);
      }catch(e){console.error("Kitchen expiration webhook persistence error");return problem(res,500,"Unable to persist payment expiration");}
    }
  }
  return res.json({received:true});
}
router.use((_err:any,_req:Request,res:Response,_next:NextFunction)=>problem(res,500,"Kitchen service temporarily unavailable"));
export default router;

export const kitchenSoxaraTestWebhook = asyncRoute(async (req, res) => {
  const config = soxaraSandboxConfig();
  if (!config) return res.sendStatus(404);
  if (!Buffer.isBuffer(req.body)) return res.sendStatus(415);
  let payment;
  try {
    payment = readSoxaraTestNotification(req.body, req.get("Soxara-Signature") ?? "",
      config.secret, Math.floor(Date.now() / 1000));
    if (req.get("Soxara-Event") !== "payment." + payment.status || !req.get("Soxara-Delivery"))
      return res.sendStatus(400);
  } catch {
    return res.sendStatus(400);
  }
  await ensureDb();
  if (payment.status === "failed") {
    const failed = await pool.query(`
      UPDATE kitchen_orders SET payment_status='failed',updated_at=NOW()
      WHERE payment_method='soxara_sandbox' AND payment_reference=$1
        AND payment_amount_minor=$2 AND total_cents=$2 AND payment_currency=$3 AND currency=$3
        AND status='awaiting_payment' AND payment_status='pending'
    `, [payment.payment_link_id,payment.amount,payment.currency]);
    if (failed.rowCount) return res.json({received:true});
    const match = await pool.query(`
      SELECT payment_status, payment_amount_minor, payment_currency
      FROM kitchen_orders WHERE payment_method='soxara_sandbox' AND payment_reference=$1
    `, [payment.payment_link_id]);
    const order = match.rows[0];
    if (!order) return res.sendStatus(503);
    if (!["failed","paid"].includes(order.payment_status)
        || order.payment_amount_minor !== payment.amount || order.payment_currency !== payment.currency)
      return res.sendStatus(409);
    return res.json({received:true});
  }
  const applied = await pool.query(`
    WITH paid AS (
      UPDATE kitchen_orders SET status='paid',payment_status='paid',
        provider_transaction_id=$2,updated_at=NOW()
      WHERE payment_method='soxara_sandbox' AND payment_reference=$1
        AND payment_amount_minor=$3 AND total_cents=$3 AND payment_currency=$4 AND currency=$4
        AND status='awaiting_payment' AND payment_status IN ('pending','failed')
      RETURNING id
    )
    INSERT INTO kitchen_order_events(order_id,status,note)
      SELECT id,'paid','SoXara sandbox payment verified. No real money was collected.' FROM paid
    RETURNING order_id
  `, [payment.payment_link_id,payment.id,payment.amount,payment.currency]);
  if (applied.rowCount) return res.json({received:true});
  const match = await pool.query(`
    SELECT payment_status, provider_transaction_id, payment_amount_minor, payment_currency
    FROM kitchen_orders WHERE payment_method='soxara_sandbox' AND payment_reference=$1
  `, [payment.payment_link_id]);
  const order = match.rows[0];
  if (!order) return res.sendStatus(503);
  if (order.payment_status !== "paid" || order.provider_transaction_id !== payment.id
      || order.payment_amount_minor !== payment.amount || order.payment_currency !== payment.currency)
    return res.sendStatus(409);
  return res.json({received:true});
});


export const liveSoxaraWebhook = asyncRoute(async (req, res) => {
  const kitchen = liveSoxaraConfig();
  const services = process.env.SERVICE_PORTAL === 'on' || process.env.SERVICE_WEBHOOK_ONLY === 'on';
  const config = kitchen ?? (services ? merchantCredentials() : null);
  if (!config) return res.sendStatus(404);
  if (!Buffer.isBuffer(req.body)) return res.sendStatus(415);
  let notification;
  try {
    notification = readLiveSoxaraNotification(req.body, req.get("Soxara-Signature") ?? "",
      config.secret, Math.floor(Date.now() / 1000));
  } catch {
    return res.sendStatus(400);
  }

  if (!kitchen) return res.sendStatus((await settleService(pool, notification)) ?? 204);
  const { payment } = notification;
  await ensureDb();
  const match = await pool.query(`
    SELECT payment_amount_minor, payment_currency, soxara_wallet_id, soxara_link_owner_id
    FROM kitchen_orders WHERE payment_method='soxara_live' AND payment_reference=$1
  `, [payment.payment_link_id]);
  const order = match.rows[0];
  // Other SoXara dashboard links can deliver events to the same endpoint.
  if (!order) {
    if (process.env.SERVICE_PORTAL === 'on' || process.env.SERVICE_WEBHOOK_ONLY === 'on') {
      const result = await settleService(pool, notification);
      if (result !== null) return res.sendStatus(result);
    }
    return res.sendStatus(204);
  }
  return res.sendStatus(await applyLiveSoxaraPayment(order, notification));
});

async function applyLiveSoxaraPayment(
  order: { payment_amount_minor: number; payment_currency: string; soxara_wallet_id: string; soxara_link_owner_id: string | null },
  notification: ReturnType<typeof readLiveSoxaraNotification>,
) {
  const { payment } = notification;
  if (!matchesSoxaraOrderAmount(order.payment_amount_minor, payment) || order.payment_currency !== payment.currency ||
      !matchesSoxaraSettlement({ walletId: order.soxara_wallet_id, ownerId: order.soxara_link_owner_id }, notification))
    return 409;

  // The saved wallet and link owner are immutable for this payment reference.
  const values = [payment.payment_link_id,payment.id,order.payment_amount_minor,payment.currency];
  if (payment.status === "failed") {
    await pool.query(`
      UPDATE kitchen_orders SET payment_status='failed',soxara_failed_payment_id=$2,updated_at=NOW()
      WHERE payment_method='soxara_live' AND payment_reference=$1
        AND payment_amount_minor=$3 AND total_cents=$3 AND payment_currency=$4 AND currency=$4
        AND status='awaiting_payment' AND payment_status IN ('pending','failed')
        AND soxara_failed_payment_id IS DISTINCT FROM $2
    `, values);
    return 204;
  }

  const applied = await pool.query(`
    WITH paid AS (
      UPDATE kitchen_orders SET status='paid',payment_status='paid',
        provider_transaction_id=$2,updated_at=NOW()
      WHERE payment_method='soxara_live' AND payment_reference=$1
        AND payment_amount_minor=$3 AND total_cents=$3 AND payment_currency=$4 AND currency=$4
        AND status='awaiting_payment' AND payment_status IN ('pending','failed')
      RETURNING id
    )
    INSERT INTO kitchen_order_events(order_id,status,note)
      SELECT id,'paid','SoXara payment confirmed for the Catering settlement wallet.' FROM paid
  `, values);
  if (applied.rowCount) return 204;
  const duplicate = await pool.query(`
    SELECT 1 FROM kitchen_orders WHERE payment_method='soxara_live' AND payment_reference=$1
      AND payment_status='paid' AND provider_transaction_id=$2
      AND payment_amount_minor=$3 AND payment_currency=$4
  `, values);
  return duplicate.rowCount ? 204 : 409;
}
