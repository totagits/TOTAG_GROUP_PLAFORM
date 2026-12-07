import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { pool } from "./db";

export const merchandisePaymentPhone = z.string().trim().regex(/^\+?[0-9]{8,16}$/).transform(value=>value.replace(/^\+/,""));
export const merchandisePaymentDigest = (value:string)=>createHash("sha256").update(value).digest("hex");

let initialized: Promise<unknown>|undefined;
export function ensureMerchandisePayments() {
  initialized ??= pool.query(`CREATE TABLE IF NOT EXISTS merchandise_manual_payments (
    order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    provider TEXT NOT NULL CHECK(provider IN ('mtn_money','orange_money')),
    recipient_number TEXT NOT NULL,
    recipient_name TEXT NOT NULL,
    sender_number TEXT,
    submitted_reference TEXT,
    receipt BYTEA,
    receipt_type TEXT,
    confirmed_reference TEXT,
    confirmed_by INTEGER,
    confirmed_at TIMESTAMPTZ,
    UNIQUE(provider, recipient_number, confirmed_reference)
  )`).catch(error=>{initialized=undefined;throw error;});
  return initialized;
}

export function merchandisePaymentIntent(provider:string) {
  if (provider!=="mtn_money" && provider!=="orange_money") return null;
  const prefix = provider==="mtn_money"?"TGM_MANUAL_MTN":"TGM_MANUAL_ORANGE";
  const recipient=merchandisePaymentPhone.safeParse(process.env[prefix+"_NUMBER"]);
  const name=process.env[prefix+"_NAME"]?.trim();
  if (!recipient.success || !name || name.length>120) return null;
  const token=randomBytes(32).toString("base64url");
  return {token,tokenHash:merchandisePaymentDigest(token),name,number:recipient.data};
}

