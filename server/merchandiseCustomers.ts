import { Router, type NextFunction, type Request, type Response } from "express";
import nodemailer from "nodemailer";
import { z } from "zod";
import { pool } from "./db";
import {
  customerCookie,customerCookieOptions,customerTokenHash,ensureMerchandiseCustomerIdentity,
  merchandiseCustomerOrigin,merchandiseCustomerSession,newCustomerToken,readCustomerSessionToken,validCustomerToken,
} from "./merchandiseCustomerIdentity";

type MailLink = (email:string,url:string)=>Promise<unknown>;

async function sendAccountLink(email:string,url:string) {
  const user=process.env.ZOHO_SMTP_USER;
  const pass=process.env.ZOHO_SMTP_PASS;
  if (!user || !pass) throw new Error("Account email is unavailable");
  const transport=nodemailer.createTransport({
    host:"smtp.zoho.com",port:465,secure:true,auth:{user,pass},
    connectionTimeout:5000,greetingTimeout:5000,socketTimeout:8000,
  });
  await transport.sendMail({from:user,to:email,subject:"Your TOTAG Merchandise sign-in link",
    text:"Open this link to access your Merchandise account. It expires in 30 minutes.\n\n"+url});
}

const fail=(res:Response,status:number,error:string)=>res.status(status).json({success:false,error});
const wrap=(handler:(req:Request,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{
  Promise.resolve(handler(req,res)).catch(next);
};
const emailInput=z.string().trim().email().max(254).transform(value=>value.toLowerCase());

export function createMerchandiseCustomersRouter(sendLink:MailLink=sendAccountLink) {
  const router=Router();
  router.use((req,res,next)=>{
    res.set("Cache-Control","no-store");
    const origin=merchandiseCustomerOrigin();
    if (!origin) return fail(res,503,"Customer accounts are temporarily unavailable.");
    if (req.method==="POST" && req.get("origin")!==origin) return fail(res,403,"Invalid request origin.");
    next();
  });

  router.post("/link",wrap(async(req,res)=>{
    const parsed=z.union([z.object({checkoutToken:z.string().refine(validCustomerToken)}).strict(),
      z.object({email:emailInput}).strict()]).safeParse(req.body);
    if (!parsed.success) return fail(res,400,"Enter a valid email or checkout reference.");
    await ensureMerchandiseCustomerIdentity();
    const input=parsed.data;
    const token=newCustomerToken();
    const client=await pool.connect();
    let email:string|undefined;
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM merchandise_customer_email_links WHERE expires_at<=NOW()");
      if ("checkoutToken" in input) {
        const {rows:[order]}=await client.query<{id:number;email:string}>(`UPDATE merchandise_customer_orders c SET last_email_at=NOW()
          FROM orders o WHERE o.id=c.order_id AND c.checkout_hash=$1
          AND c.checkout_expires_at>NOW() AND c.account_id IS NULL
          AND (c.last_email_at IS NULL OR c.last_email_at<NOW()-interval '60 seconds')
          RETURNING o.id,lower(o.customer_email) AS email`,[customerTokenHash(input.checkoutToken)]);
        if (order) {
          email=order.email;
          await client.query("INSERT INTO merchandise_customer_email_links(token_hash,email,order_id) VALUES($1,$2,$3)",[customerTokenHash(token),email,order.id]);
        }
      } else {
        const {rows:[account]}=await client.query<{email:string}>(`INSERT INTO merchandise_customer_email_throttle(email,sent_at)
          SELECT email,NOW() FROM merchandise_customer_accounts WHERE email=$1
          ON CONFLICT(email) DO UPDATE SET sent_at=EXCLUDED.sent_at
          WHERE merchandise_customer_email_throttle.sent_at<NOW()-interval '60 seconds' RETURNING email`,[input.email]);
        if (account) {
          email=account.email;
          await client.query("INSERT INTO merchandise_customer_email_links(token_hash,email) VALUES($1,$2)",[customerTokenHash(token),email]);
        }
      }
      await client.query("COMMIT");
    } catch(error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    if (email) {
      try {
        await sendLink(email,merchandiseCustomerOrigin()+"/merchandise-account#verify="+token);
      } catch {
        await pool.query("DELETE FROM merchandise_customer_email_links WHERE token_hash=$1",[customerTokenHash(token)]);
        if ("checkoutToken" in input) return fail(res,503,"Email could not be sent. Try again in a minute.");
      }
    }
    return res.json({success:true});
  }));

  router.post("/verify",wrap(async(req,res)=>{
    const token=req.body?.token;
    if (!validCustomerToken(token)) return fail(res,400,"The sign-in link is invalid or expired.");
    await ensureMerchandiseCustomerIdentity();
    const session=newCustomerToken();
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const {rows:[link]}=await client.query(`DELETE FROM merchandise_customer_email_links
        WHERE token_hash=$1 AND expires_at>NOW() RETURNING email,order_id`,[customerTokenHash(token)]);
      if (!link) {
        await client.query("ROLLBACK");
        return fail(res,400,"The sign-in link is invalid or expired.");
      }
      const {rows:[account]}=await client.query(`INSERT INTO merchandise_customer_accounts(email) VALUES($1)
        ON CONFLICT(email) DO UPDATE SET email=EXCLUDED.email RETURNING id`,[link.email]);
      if (link.order_id) {
        await client.query(`UPDATE merchandise_customer_orders SET account_id=$2,checkout_hash=NULL
          WHERE order_id=$1 AND account_id IS NULL`,[link.order_id,account.id]);
      }
      const previous=readCustomerSessionToken(req);
      if (previous) await client.query("DELETE FROM merchandise_customer_sessions WHERE token_hash=$1",[customerTokenHash(previous)]);
      await client.query("DELETE FROM merchandise_customer_sessions WHERE expires_at<=NOW()");
      await client.query("INSERT INTO merchandise_customer_sessions(token_hash,account_id) VALUES($1,$2)",[customerTokenHash(session),account.id]);
      await client.query("COMMIT");
    } catch(error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.cookie(customerCookie,session,{...customerCookieOptions,maxAge:12*60*60*1000}).json({success:true});
  }));

  router.get("/orders",wrap(async(req,res)=>{
    const account=await merchandiseCustomerSession(req);
    if (!account) return fail(res,401,"Sign in to view your orders.");
    const {rows}=await pool.query(`SELECT o.order_number,o.total,o.status,o.payment_status,o.created_at
      FROM merchandise_customer_orders c JOIN orders o ON o.id=c.order_id
      WHERE c.account_id=$1 ORDER BY o.id DESC LIMIT 100`,[account.id]);
    return res.json({success:true,email:account.email,orders:rows});
  }));

  router.post("/logout",wrap(async(req,res)=>{
    const token=readCustomerSessionToken(req);
    if (token) {
      await ensureMerchandiseCustomerIdentity();
      await pool.query("DELETE FROM merchandise_customer_sessions WHERE token_hash=$1",[customerTokenHash(token)]);
    }
    return res.clearCookie(customerCookie,customerCookieOptions).json({success:true});
  }));

  router.use((_error:unknown,_req:Request,res:Response,_next:NextFunction)=>fail(res,503,"Customer accounts are temporarily unavailable."));
  return router;
}
