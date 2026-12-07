import { createHash, randomBytes } from "node:crypto";
import type { Request } from "express";
import { pool } from "./db";

export const customerCookie="__Host-tgm-customer";
export const customerCookieOptions={httpOnly:true,secure:true,sameSite:"strict",path:"/"} as const;
export const newCustomerToken=()=>randomBytes(32).toString("base64url");
export const customerTokenHash=(token:string)=>createHash("sha256").update(token).digest("hex");
export const validCustomerToken=(value:unknown):value is string=>typeof value==="string" && /^[A-Za-z0-9_-]{43}$/.test(value);

export function merchandiseCustomerOrigin() {
  const value=process.env.TGM_CUSTOMER_ORIGIN;
  if (!value) return null;
  try {
    const url=new URL(value);
    return url.protocol==="https:" && url.origin===value ? value : null;
  } catch { return null; }
}

let schema:Promise<unknown>|undefined;
export function ensureMerchandiseCustomerIdentity() {
  schema ??= pool.query(`CREATE TABLE IF NOT EXISTS merchandise_customer_accounts (
    id SERIAL PRIMARY KEY,email TEXT NOT NULL UNIQUE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS merchandise_customer_orders (
    order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    account_id INTEGER REFERENCES merchandise_customer_accounts(id),
    checkout_hash TEXT UNIQUE,
    checkout_expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+interval '7 days',
    last_email_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS merchandise_customer_orders_account ON merchandise_customer_orders(account_id);
  CREATE TABLE IF NOT EXISTS merchandise_customer_email_links (
    token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+interval '30 minutes'
  );
  CREATE TABLE IF NOT EXISTS merchandise_customer_sessions (
    token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES merchandise_customer_accounts(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+interval '12 hours'
  );
  CREATE TABLE IF NOT EXISTS merchandise_customer_email_throttle (
    email TEXT PRIMARY KEY, sent_at TIMESTAMPTZ NOT NULL
  )`).catch(error=>{schema=undefined;throw error;});
  return schema;
}

export function readCustomerSessionToken(req:Request) {
  const token=req.headers.cookie?.split(";").map(value=>value.trim())
    .find(value=>value.startsWith(customerCookie+"="))?.slice(customerCookie.length+1);
  return validCustomerToken(token)?token:null;
}

export async function merchandiseCustomerSession(req:Request) {
  const token=readCustomerSessionToken(req);
  if (!token || !merchandiseCustomerOrigin()) return null;
  await ensureMerchandiseCustomerIdentity();
  const {rows:[account]}=await pool.query<{id:number;email:string}>(`SELECT a.id,a.email
    FROM merchandise_customer_sessions s JOIN merchandise_customer_accounts a ON s.account_id=a.id
    WHERE s.token_hash=$1 AND s.expires_at>NOW()`,[customerTokenHash(token)]);
  return account ?? null;
}
