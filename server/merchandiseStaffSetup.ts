import bcrypt from "bcrypt";
import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { pool } from "./db";
import { merchandiseStaffRoles } from "../shared/merchandiseStaffRoles";

export const merchandiseRoster = z.array(z.object({
  firstName:z.string().trim().min(1).max(100),
  lastName:z.string().trim().min(1).max(100),
  email:z.string().trim().email().max(100).transform(value=>value.toLowerCase()),
  role:z.enum(merchandiseStaffRoles),
}).strict()).min(1).max(50).refine(roster=>new Set(roster.map(person=>person.email)).size===roster.length);

export function merchandiseSetupOrigin() {
  const configured = process.env.TGM_STAFF_ORIGIN;
  if (!configured) throw new Error("Set TGM_STAFF_ORIGIN to the exact HTTPS staff origin.");
  const url = new URL(configured);
  if (url.protocol !== "https:" || url.origin !== configured)
    throw new Error("Set TGM_STAFF_ORIGIN to the exact HTTPS staff origin.");
  return url.origin;
}

const digest=(token:string)=>createHash("sha256").update(token).digest("hex");

export async function provisionMerchandiseStaff(input:unknown, save: (links:unknown)=>Promise<void>) {
  const roster=merchandiseRoster.parse(input);
  const origin=merchandiseSetupOrigin();
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`CREATE TABLE IF NOT EXISTS merchandise_staff_setup (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    )`);
    // The existing users table enforces exact uniqueness. Serialize this operation
    // so case-insensitive collisions are rejected consistently across staff imports.
    await client.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
    const links=[];
    for (const person of roster) {
      const duplicate=await client.query("SELECT id FROM users WHERE lower(username)=$1 OR lower(email)=$1 LIMIT 1",[person.email]);
      if (duplicate.rowCount) throw new Error("A roster entry already has an account. No accounts were changed.");
      const {rows:[user]}=await client.query(`INSERT INTO users(username,email,first_name,last_name,role,department,password,is_active)
        VALUES($1,$1,$2,$3,$4,'tgm','!setup-required',false) RETURNING id`,[person.email,person.firstName,person.lastName,person.role]);
      const token=randomBytes(32).toString("base64url");
      const {rows:[setup]}=await client.query(`INSERT INTO merchandise_staff_setup VALUES($1,$2,now()+interval '24 hours')
        RETURNING expires_at`,[digest(token),user.id]);
      links.push({email:person.email,role:person.role,expiresAt:setup.expires_at,
        setupUrl:origin+"/merchant-login#setup="+token});
    }
    await save(links);
    await client.query("COMMIT");
  } catch(error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function merchandiseStaffSetup(req:Request,res:Response) {
  const failed=()=>res.status(400).json({success:false,message:"This setup link is invalid or expired."});
  res.set("Cache-Control","no-store");
  try {
    if (req.get("origin")!==merchandiseSetupOrigin())
      return res.status(403).json({success:false,message:"Merchandise staff origin required."});
    const input=z.object({
      token:z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      password:z.string().min(12).max(72).refine(value=>Buffer.byteLength(value)<=72),
    }).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({success:false,message:"Enter a valid setup link and a password of at least 12 characters and at most 72 bytes."});
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const {rows:[setup]}=await client.query(`DELETE FROM merchandise_staff_setup
        WHERE token_hash=$1 AND expires_at>now() RETURNING user_id`,[digest(input.data.token)]);
      if (!setup) {
        await client.query("ROLLBACK");
        return failed();
      }
      const password=await bcrypt.hash(input.data.password,12);
      const updated=await client.query(`UPDATE users SET password=$2,is_active=true,updated_at=NOW()
        WHERE id=$1 AND department='tgm' AND NOT is_active AND password='!setup-required'
          AND role=ANY($3::text[]) RETURNING id`,[setup.user_id,password,merchandiseStaffRoles]);
      await client.query("COMMIT");
      return updated.rowCount ? res.json({success:true}) : failed();
    } catch(error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch {
    return res.status(503).json({success:false,message:"Merchandise staff setup is unavailable."});
  }
}
