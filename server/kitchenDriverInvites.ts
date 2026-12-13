import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { pool } from "./db";
import { hashPassword } from "./core/passwords";
import { EmailService } from "./emailService";

export const DRIVER_ROLE = "delivery_driver";
const inviteLifetime = "48 hours";
const productionOrigin = "https://totaggroup.com";
const randomToken = () => randomBytes(32).toString("base64url");
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

function mobileNumber(value: string) {
  const digits = value.replace(/[\s().-]/g, "");
  if (/^0\d{9}$/.test(digits)) return "+231" + digits.slice(1);
  if (/^231\d{9}$/.test(digits)) return "+" + digits;
  return digits;
}

export const driverDetails = z.object({
  username: z.string().trim().min(1).max(128),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().max(254).pipe(z.union([z.string().email(), z.literal("")])).default(""),
  phone: z.string().trim().max(40).transform(mobileNumber).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/)),
});

export const driverActivation = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password: z.string().min(12).max(72).refine(value => Buffer.byteLength(value, "utf8") <= 72),
});

let schemaReady: Promise<unknown> | undefined;
function ensureDriverInvites() {
  schemaReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS kitchen_driver_invites (
      staff_id INTEGER PRIMARY KEY REFERENCES catering_staff(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      redeemed_at TIMESTAMPTZ
    )
  `).catch(error => { schemaReady = undefined; throw error; });
  return schemaReady;
}

type Recipient = { id: number; email: string; phone: string; username: string };

function smsConfiguration() {
  const apiKey = process.env.TEXTBEE_API_KEY?.trim();
  const deviceId = process.env.TEXTBEE_DEVICE_ID?.trim();
  if (apiKey || deviceId) {
    return apiKey && deviceId && /^[\da-f]{24}$/i.test(deviceId)
      ? { provider: "textbee" as const, apiKey, deviceId }
      : null;
  }
  const { TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, TWILIO_MESSAGING_SERVICE_SID } = process.env;
  return TWILIO_ACCOUNT_SID && TWILIO_API_KEY_SID && TWILIO_API_KEY_SECRET && TWILIO_MESSAGING_SERVICE_SID
    ? { provider: "twilio" as const, TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, TWILIO_MESSAGING_SERVICE_SID }
    : null;
}

export function canInviteBySms() {
  return smsConfiguration() !== null;
}

async function sendDriverSms(phone: string, body: string) {
  const config = smsConfiguration();
  if (!config) return "unconfigured" as const;
  if (config.provider === "textbee") {
    const response = await fetch("https://api.textbee.dev/api/v1/gateway/send-sms", {
      method: "POST",
      headers: { "x-api-key": config.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: config.deviceId, recipients: [phone], message: body }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return "failed" as const;
    const result = await response.json() as { data?: { success?: boolean; smsBatchId?: string } };
    return result?.data?.success === true && result.data.smsBatchId ? "submitted" as const : "failed" as const;
  }
  const { TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, TWILIO_MESSAGING_SERVICE_SID } = config;
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(TWILIO_ACCOUNT_SID)}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${TWILIO_API_KEY_SID}:${TWILIO_API_KEY_SECRET}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: phone, MessagingServiceSid: TWILIO_MESSAGING_SERVICE_SID, Body: body }),
    signal: AbortSignal.timeout(10_000),
  });
  return response.ok ? "submitted" as const : "failed" as const;
}

async function notifyDriver(staff: Recipient, token: string) {
  const link = `${productionOrigin}/catering/kitchen/driver/activate#invite=${token}`;
  const [email, sms] = await Promise.allSettled([
    staff.email ? EmailService.sendEmail({
      to: staff.email,
      from: "noreply@totaggroup.com",
      subject: "Activate your TOTAG Kitchen driver account",
      html: `<p>You’ve been invited to drive for TOTAG Kitchen.</p><p><a href="${link}">Activate your driver account</a> within 48 hours and choose a password.</p><p>After activation, add the TOTAG app to your phone’s home screen from the driver workspace. If you did not expect this invitation, you can ignore it.</p>`,
      text: `You’ve been invited to drive for TOTAG Kitchen. Activate your account and set your password within 48 hours: ${link}\n\nYour username is ${staff.username}. After activation, add the TOTAG app to your phone’s home screen from the driver workspace. If you did not expect this invitation, you can ignore it.`,
      type: "notification",
    }) : Promise.resolve(null),
    sendDriverSms(staff.phone, `TOTAG Kitchen: Activate your driver account within 48 hours: ${link}`),
  ]);
  return {
    email: !staff.email ? "not_provided" : email.status === "fulfilled" && email.value ? "submitted" : "failed",
    sms: sms.status === "fulfilled" ? sms.value : "failed",
  };
}

export async function createDriverInvite(details: z.infer<typeof driverDetails>) {
  await ensureDriverInvites();
  const token = randomToken();
  const password = await hashPassword(randomToken());
  const result = await pool.query<Recipient>(`
    WITH driver AS (
      INSERT INTO catering_staff (username, password, email, first_name, last_name, phone, role, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, $7, false)
      ON CONFLICT (username) DO NOTHING
      RETURNING id, email, phone, username
    ), invite AS (
      INSERT INTO kitchen_driver_invites (staff_id, token_hash, expires_at)
      SELECT id, $8, NOW() + $9::interval FROM driver
      RETURNING staff_id
    )
    SELECT driver.* FROM driver JOIN invite ON invite.staff_id = driver.id
  `, [details.username, password, details.email, details.firstName, details.lastName, details.phone,
    DRIVER_ROLE, tokenHash(token), inviteLifetime]);
  const staff = result.rows[0];
  return staff ? { staff, invite: await notifyDriver(staff, token) } : null;
}

export async function pendingDriverInvites() {
  await ensureDriverInvites();
  const result = await pool.query<{ staff_id: number }>(
    "SELECT staff_id FROM kitchen_driver_invites WHERE redeemed_at IS NULL",
  );
  return new Set(result.rows.map(row => row.staff_id));
}

export async function resendDriverInvite(id: number) {
  await ensureDriverInvites();
  const token = randomToken();
  const result = await pool.query<Recipient>(`
    UPDATE kitchen_driver_invites AS invite
    SET token_hash = $2, issued_at = NOW(), expires_at = NOW() + $3::interval
    FROM catering_staff AS staff
    WHERE invite.staff_id = $1 AND invite.redeemed_at IS NULL
      AND invite.issued_at <= NOW() - interval '1 minute'
      AND staff.id = invite.staff_id AND staff.role = $4 AND NOT staff.is_active
    RETURNING staff.id, staff.email, staff.phone, staff.username
  `, [id, tokenHash(token), inviteLifetime, DRIVER_ROLE]);
  const staff = result.rows[0];
  return staff ? notifyDriver(staff, token) : null;
}

export async function redeemDriverInvite(input: z.infer<typeof driverActivation>) {
  await ensureDriverInvites();
  const digest = tokenHash(input.token);
  const valid = await pool.query(`
    SELECT 1 FROM kitchen_driver_invites
    WHERE token_hash = $1 AND redeemed_at IS NULL AND expires_at > NOW()
  `, [digest]);
  if (!valid.rowCount) return null;
  const password = await hashPassword(input.password);
  const result = await pool.query<{ id: number; username: string; firstName: string; lastName: string; role: string }>(`
    WITH redeemed AS (
      UPDATE kitchen_driver_invites AS invite SET redeemed_at = NOW()
      FROM catering_staff AS staff
      WHERE invite.token_hash = $1 AND invite.redeemed_at IS NULL AND invite.expires_at > NOW()
        AND staff.id = invite.staff_id AND staff.role = $3 AND NOT staff.is_active
      RETURNING invite.staff_id
    )
    UPDATE catering_staff AS staff SET password = $2, is_active = true
    FROM redeemed WHERE staff.id = redeemed.staff_id AND staff.role = $3 AND NOT staff.is_active
    RETURNING staff.id, staff.username, staff.first_name AS "firstName",
      staff.last_name AS "lastName", staff.role
  `, [digest, password, DRIVER_ROLE]);
  return result.rows[0] ?? null;
}
