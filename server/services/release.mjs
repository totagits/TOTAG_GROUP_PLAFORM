import {seedPrintShop} from "./printshop.mjs";
import { invite } from "./invite.mjs";
let ready=false;
export function serviceConfig() {
  return merchantCredentials({
    APP_ENV:process.env.APP_ENV, SOXARA_LIVE_ENABLED:"true",
    SOXARA_LIVE_API_KEY:process.env.SERVICE_SOXARA_KEY,
    SOXARA_LIVE_WEBHOOK_SECRET:process.env.SERVICE_SOXARA_SECRET
  });
}
export function bindDirector(user) {
  directorId=user.id;
  directorUsername=user.username;
  if (ready) process.env.SERVICE_CHECKOUT="live";
}
import { readFileSync } from "node:fs";
import { verifiedStation } from "./station.mjs";
import { merchantCredentials } from "../soxaraPayments.ts";
import { validatedCourses } from "./private.mjs";

let directorId, directorUsername;
export function serviceUsername(login) {
  return directorId && login.toLowerCase() === process.env.SERVICE_DIRECTOR_LOGIN?.toLowerCase()
    ? directorUsername : login;
}
export function isServiceDirector(staff) {
  return directorId != null && staff?.isActive === true && staff.id === directorId &&
    process.env.SERVICE_PORTAL === "on";
}

export async function provision(pool) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout = '3s'");
    await db.query("SET LOCAL statement_timeout = '8s'");
    await db.query(readFileSync("server/services/schema.sql", "utf8"));
    await seedPrintShop(db);
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally { db.release(); }
}

export async function prepareServices(pool) {
  const value = process.env.SERVICE_RELEASE_B64;
  if (!value || process.env.SERVICE_PORTAL === "off") return;
  try {
    const release = JSON.parse(Buffer.from(value, "base64").toString("utf8"));
    if (release.portal !== true || !validatedCourses(release.courses)) throw Error();
    await provision(pool);
    process.env.SERVICE_PORTAL = "on";
    const login = process.env.SERVICE_DIRECTOR_LOGIN;
    const { rows } = await pool.query(
      "SELECT u.id,u.username FROM service_director_invite i JOIN users u ON i.staff_id=u.id WHERE i.login=$1 AND u.is_active=true AND u.role='service_director' AND u.department='services'",[login]);
    if (rows.length===1) bindDirector(rows[0]);
    else if (process.env.NODE_ENV==="production" && process.env.APP_ENV!=="codex-staging" && login==="info@totaggroup.com") {
      void import("../emailService.ts").then(({sendSaaSEmail}) => invite(pool,login,sendSaaSEmail))
        .catch(()=>console.warn("[services] invitation unavailable"));
    }
    console.info("[services] schema ready, 7 lessons validated, director " + (directorId ? "matched" : "unmatched"));
    const config = serviceConfig();
    const wallet = config && await verifiedStation(config, async (...args) => {
      const reply = await fetch(...args);
      console.info("[services] directory HTTP " + reply.status);
      return reply;
    });
    ready = !!(release.checkout === true && wallet && process.env.SERVICE_CHECKOUT !== "off");
    const enabled = ready && directorId;
    process.env.SERVICE_CHECKOUT = enabled ? "live" : "off";
    console.info("[services] station " + (!config ? "configuration incomplete" : wallet ? "verified" : "unverified") + ", checkout " + (enabled ? "enabled" : "paused"));
  } catch {
    process.env.SERVICE_PORTAL = "off";
    process.env.SERVICE_CHECKOUT = "off";
    console.error("[services] initialization failed, portal paused");
  }
}
