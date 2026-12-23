import { randomBytes, createHash, randomUUID } from "node:crypto";
import { hashPassword } from "../core/passwords.ts";
const digest = value => createHash("sha256").update(value).digest("hex");

export async function invite(pool, login, send) {
  const token = randomBytes(32).toString("hex");
  const result = await pool.query(
    "INSERT INTO service_director_invite(login,digest,expires) VALUES($1,$2,$3) ON CONFLICT(login) DO NOTHING RETURNING login",
    [login,digest(token),Date.now()+3600000]);
  if (!result.rows.length) return;
  const link = "https://totaggroup.com/services/admin#setup=" + token;
  const ok = await send({to:login,subject:"Set up your TOTAG Services director access",
    htmlContent:`<p>Dear Michael,</p><p><a href="${link}">Set your director password</a> for Professional Digital Services, AI Training and Diaspora Services.</p><p>This link works once and expires in one hour. Sign in with this email address and your new password at <a href="https://totaggroup.com/services/admin">the staff workspace</a>.</p><p>Keep this message private. If you did not request access, ignore it.</p><p>TOTAG IT Services</p>`});
  console.info("[services] director invitation " + (ok ? "sent" : "delivery failed"));
  if (!ok) await pool.query("DELETE FROM service_director_invite WHERE login=$1 AND digest=$2",[login,digest(token)]);
}

export async function activate(pool,login,token,password) {
  if (!login || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
      typeof password!=="string" || password.length<14 || Buffer.byteLength(password)>72) return null;
  const db=await pool.connect();
  try {
    await db.query("BEGIN");
    const found=await db.query("SELECT login FROM service_director_invite WHERE login=$1 AND digest=$2 AND expires>$3 AND staff_id IS NULL FOR UPDATE",[login,digest(token),Date.now()]);
    if (!found.rows.length) { await db.query("ROLLBACK"); return null; }
    const user=(await db.query("INSERT INTO users(username,password,first_name,last_name,department,role,is_active) VALUES($1,$2,'Michael T','Gwoah','services','service_director',true) RETURNING id,username",
      ["service-"+randomUUID(),await hashPassword(password)])).rows[0];
    await db.query("UPDATE service_director_invite SET staff_id=$1,accepted=$2,digest=NULL WHERE login=$3",[user.id,Date.now(),login]);
    await db.query("COMMIT");
    return user;
  } catch(e) { await db.query("ROLLBACK"); throw e; }
  finally { db.release(); }
}
