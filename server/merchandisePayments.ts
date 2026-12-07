import { ensureMerchandisePayments, merchandisePaymentDigest as digest, merchandisePaymentPhone as phone } from "./merchandisePaymentIntent";
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { pool } from "./db";
import { requireMerchandiseStaff } from "./merchandiseStaff";


const reference = z.string().trim().regex(/^[a-z0-9_-]{4,80}$/i).transform(value=>value.toUpperCase());
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const signatures = { "image/png":"89504e470d0a1a0a", "image/jpeg":"ffd8ff", "application/pdf":"255044462d" } as const;
const id = z.coerce.number().int().positive().max(2147483647);


const router=Router();
const review=requireMerchandiseStaff("Finance","General Manager");
const wrap=(handler:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{
  Promise.resolve(handler(req,res)).catch(next);
};
const fail=(res:Response,status:number,error:string)=>res.status(status).json({success:false,error});
router.use((_req,res,next)=>{res.set("Cache-Control","no-store");next();});

router.post("/receipt",wrap(async(req,res)=>{
  const input=z.object({
    token:tokenSchema,reference,sender:phone,
    type:z.enum(["image/png","image/jpeg","application/pdf"]),
    receipt:z.string().min(4).max(2_796_204).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }).strict().safeParse(req.body);
  if (!input.success) return fail(res,400,"Enter a transaction reference, sender number and receipt up to 2 MB.");
  const {token,reference:ref,sender,type,receipt}=input.data;
  const file=Buffer.from(receipt,"base64");
  if (file.length>2_097_152 || file.toString("base64")!==receipt || !file.toString("hex",0,8).startsWith(signatures[type]))
    return fail(res,400,"Receipt does not match its declared file type or size.");
  await ensureMerchandisePayments();
  const result=await pool.query(`UPDATE merchandise_manual_payments m
    SET sender_number=$2,submitted_reference=$3,receipt=$4,receipt_type=$5
    FROM orders o WHERE m.token_hash=$1 AND o.id=m.order_id AND o.status='pending'
      AND o.payment_status='pending' AND m.confirmed_at IS NULL
      AND (m.submitted_reference IS NULL OR
        (m.submitted_reference=$3 AND m.sender_number=$2 AND m.receipt=$4 AND m.receipt_type=$5))
    RETURNING m.order_id`,[digest(token),sender,ref,file,type]);
  if (!result.rowCount) return fail(res,409,"This payment cannot accept a receipt.");
  return res.status(201).json({success:true});
}));

router.get("/staff",review,wrap(async(_req,res)=>{
  await ensureMerchandisePayments();
  const {rows}=await pool.query(`SELECT o.id,o.order_number,o.total,m.provider,m.recipient_number,
    m.recipient_name,m.sender_number,m.submitted_reference
    FROM merchandise_manual_payments m JOIN orders o ON o.id=m.order_id
    WHERE m.submitted_reference IS NOT NULL AND m.confirmed_at IS NULL
      AND o.status='pending' AND o.payment_status='pending'
    ORDER BY o.id LIMIT 200`);
  return res.json({success:true,payments:rows});
}));

router.get("/staff/:id/receipt",review,wrap(async(req,res)=>{
  const order=id.safeParse(req.params.id);
  if (!order.success) return fail(res,404,"Receipt unavailable.");
  await ensureMerchandisePayments();
  const {rows:[payment]}=await pool.query("SELECT receipt,receipt_type FROM merchandise_manual_payments WHERE order_id=$1",[order.data]);
  const ext={"image/png":"png","image/jpeg":"jpg","application/pdf":"pdf"}[payment?.receipt_type as keyof typeof signatures];
  if (!payment?.receipt || !ext) return fail(res,404,"Receipt unavailable.");
  return res.set({"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="receipt.'+ext+'"',"X-Content-Type-Options":"nosniff"}).send(payment.receipt);
}));

router.post("/staff/:id/confirm",review,wrap(async(req,res)=>{
  const order=id.safeParse(req.params.id);
  const input=z.object({reference,sender:phone,recipient:phone,amount:z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/),currency:z.literal("USD")}).strict().safeParse(req.body);
  if (!order.success || !input.success) return fail(res,400,"Enter the completed transfer details from the merchant account.");
  await ensureMerchandisePayments();
  const {reference:ref,sender,recipient,amount}=input.data;
  try {
    const result=await pool.query(`WITH confirmed AS (
      UPDATE merchandise_manual_payments m SET confirmed_reference=$2,confirmed_by=$6,confirmed_at=NOW()
      FROM orders o WHERE m.order_id=$1 AND o.id=m.order_id AND o.order_type='retail'
        AND o.status='pending' AND o.payment_status='pending' AND o.payment_method=m.provider
        AND o.total=$5::numeric AND m.submitted_reference=$2 AND m.sender_number=$3
        AND m.recipient_number=$4 AND m.confirmed_at IS NULL
      RETURNING m.order_id,m.provider
    ), paid AS (
      UPDATE orders o SET payment_status='paid',status='confirmed',updated_at=NOW()
      FROM confirmed WHERE o.id=confirmed.order_id RETURNING o.id,o.total,confirmed.provider
    )
    INSERT INTO payments(order_id,payment_method,amount,status,transaction_id,phone_number)
    SELECT id,provider,total,'completed',$2,$3 FROM paid RETURNING id`,
    [order.data,ref,sender,recipient,amount,res.locals.merchandiseStaffId]);
    if (!result.rowCount) return fail(res,409,"The transfer does not match a pending receipt or is already approved.");
  } catch(error) {
    if ((error as {code?:string}).code==="23505") return fail(res,409,"This transfer has already been applied.");
    throw error;
  }
  return res.json({success:true});
}));

router.use((_error:unknown,_req:Request,res:Response,_next:NextFunction)=>fail(res,503,"Merchandise payment verification is temporarily unavailable."));
export default router;
