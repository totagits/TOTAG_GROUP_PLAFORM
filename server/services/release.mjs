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
    const { rows } = await pool.query(
      "SELECT id, username FROM users WHERE (lower(username)=lower($1) OR lower(email)=lower($1)) AND is_active=true AND created_at < $2 AND role IN ('admin','super_admin','general_manager','director','ceo','service_director')",
      [process.env.SERVICE_DIRECTOR_LOGIN || release.director, "2026-12-23 00:00:00"]);
    directorId = rows.length === 1 ? rows[0].id : undefined;
    directorUsername = directorId ? rows[0].username : undefined;
    console.info("[services] schema ready, 7 lessons validated, director " + (directorId ? "matched" : "unmatched"));
    const config = merchantCredentials();
    const wallet = config && await verifiedStation(config, async (...args) => {
      const reply = await fetch(...args);
      console.info("[services] directory HTTP " + reply.status);
      return reply;
    });
    const enabled = !!(release.checkout === true && wallet && directorId && process.env.SERVICE_CHECKOUT !== "off");
    process.env.SERVICE_CHECKOUT = enabled ? "live" : "off";
    console.info("[services] station " + (!config ? "configuration incomplete" : wallet ? "verified" : "unverified") + ", checkout " + (enabled ? "enabled" : "paused"));
  } catch {
    process.env.SERVICE_PORTAL = "off";
    process.env.SERVICE_CHECKOUT = "off";
    console.error("[services] initialization failed, portal paused");
  }
}
