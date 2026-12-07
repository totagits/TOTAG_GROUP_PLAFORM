import bcrypt from "bcrypt";
import { createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { merchandiseStaffRoles } from "../shared/merchandiseStaffRoles";
import { storage } from "./storage";

const cookie = "__Host-tgm-staff";
const cookieOptions = { httpOnly:true, secure:true, sameSite:"strict", path:"/" } as const;
const audience = "totag-merchandise-staff";
const sessionSeconds = 1800;
const roles: readonly string[] = merchandiseStaffRoles;
const bcryptHash = /^\$2[ab]\$(?:1[0-4])\$[./A-Za-z0-9]{53}$/;
const fingerprint = (passwordHash: string) => createHash("sha256").update(passwordHash).digest("hex");
const attempts = new Map<string, {count:number; expires:number}>();
const failure = (res:Response,status:number,message:string) => res.status(status).json({success:false,message});

function configuredSecret() {
  const secret=process.env.TGM_STAFF_SESSION_SECRET?.trim();
  return secret && secret.length>=32 ? secret : null;
}

function expectedOrigin(req:Request) {
  return Boolean(process.env.TGM_STAFF_ORIGIN && req.get("origin")===process.env.TGM_STAFF_ORIGIN);
}

export async function merchandiseStaffLogin(req:Request,res:Response) {
  const secret=configuredSecret();
  if (!secret || !process.env.TGM_STAFF_ORIGIN) return failure(res,503,"Merchandise staff sign-in is unavailable.");
  if (!expectedOrigin(req)) return failure(res,403,"Merchandise staff origin required.");
  const {username,password}=req.body ?? {};
  if (typeof username!=="string" || username.length>100 || typeof password!=="string" || Buffer.byteLength(password)>72)
    return failure(res,400,"Invalid credentials.");

  const now=Date.now();
  attempts.forEach((value,key)=>{ if (value.expires<=now) attempts.delete(key); });
  const address=req.socket.remoteAddress ?? "unknown";
  const attempt=attempts.get(address) ?? {count:0,expires:now+60_000};
  if (attempt.count>=15 || attempts.size>=1000) return failure(res,429,"Try again later.");
  attempt.count++;
  attempts.set(address,attempt);

  try {
    const user=await storage.getUserByUsername(username.trim());
    if (!user?.isActive || user.department?.toLowerCase()!=="tgm" || !roles.includes(user.role) ||
        !bcryptHash.test(user.password) || !await bcrypt.compare(password,user.password)) {
      return failure(res,401,"Invalid credentials.");
    }
    const token=jwt.sign({credential:fingerprint(user.password)},secret,{
      algorithm:"HS256",audience,subject:String(user.id),expiresIn:sessionSeconds,
    });
    res.set("Cache-Control","no-store").cookie(cookie,token,{...cookieOptions,maxAge:sessionSeconds*1000});
    const {id,role,department,firstName,lastName}=user;
    return res.json({success:true,user:{id,username:user.username,role,department,firstName,lastName}});
  } catch {
    return failure(res,503,"Merchandise staff sign-in is unavailable.");
  }
}

export function merchandiseStaffLogout(req:Request,res:Response) {
  if (!expectedOrigin(req)) return failure(res,403,"Merchandise staff origin required.");
  res.clearCookie(cookie,cookieOptions).json({success:true});
}

export function requireMerchandiseStaff(...allowedRoles:string[]) {
  return async (req:Request,res:Response,next:NextFunction) => {
    const secret=configuredSecret();
    if (!secret) return failure(res,503,"Merchandise staff access is unavailable.");
    if (!["GET","HEAD"].includes(req.method) && !expectedOrigin(req))
      return failure(res,403,"Merchandise staff origin required.");
    try {
      const token=req.headers.cookie?.split(";").map(value=>value.trim()).find(value=>value.startsWith(cookie+"="))?.slice(cookie.length+1);
      const claims=jwt.verify(token ?? "",secret,{algorithms:["HS256"],audience});
      if (typeof claims==="string" || typeof claims.sub!=="string" || !/^\d{1,10}$/.test(claims.sub))
        return failure(res,401,"Merchandise staff sign-in required.");
      const user=await storage.getUser(Number(claims.sub));
      if (!user?.isActive || user.department?.toLowerCase()!=="tgm" || !bcryptHash.test(user.password) ||
          claims.credential!==fingerprint(user.password))
        return failure(res,401,"Merchandise staff sign-in required.");
      if (!roles.includes(user.role) || (allowedRoles.length && !allowedRoles.includes(user.role)))
        return failure(res,403,"This action requires an authorized Merchandise role.");
      res.locals.merchandiseStaffId=user.id;
      return next();
    } catch {
      return failure(res,401,"Merchandise staff sign-in required.");
    }
  };
}
