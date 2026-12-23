import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const settlementSubsidiaries = [
  "cargo", "farm", "petroleum", "construction", "merchandise",
  "it-services", "catering", "stationery", "solar",
] as const;

type Subsidiary = (typeof settlementSubsidiaries)[number];
const providerId = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
const currency = z.enum(["USD", "LRD"]);
const amount = z.number().int().positive().safe();
const walletSchema = z.record(z.enum(settlementSubsidiaries), providerId);
const linkSchema = z.object({
  id: providerId,
  link_code: z.string().regex(/^PL-[A-Za-z0-9_-]+$/),
  amount,
  currency,
  sub_merchant_id: providerId.nullish(),
  user_id: providerId.nullish(),
  environment: z.literal("live").optional(),
  metadata: z.object({ subsidiary: z.enum(settlementSubsidiaries), order_id: providerId }).optional(),
});
const paymentSchema = z.object({
  id: providerId,
  payment_link_id: providerId,
  amount,
  fee: z.number().int().nonnegative().safe().nullish(),
  net_amount: amount.nullish(),
  currency,
  environment: z.literal("live"),
  status: z.enum(["completed", "failed"]),
});
const eventSchema = z.object({
  type: z.enum(["payment.completed", "payment.failed"]),
  data: z.object({ payment: paymentSchema, link: linkSchema.pick({ id: true, sub_merchant_id: true, user_id: true }) }),
});

export function merchantCredentials(env = process.env) {
  const key = env.SOXARA_LIVE_API_KEY ?? "";
  const secret = env.SOXARA_LIVE_WEBHOOK_SECRET;
  if (env.APP_ENV === "codex-staging" || env.SOXARA_LIVE_ENABLED !== "true" ||
      !/^sxm_live_[A-Za-z0-9_-]+$/.test(key) || !secret) return null;
  try {
    const wallets = walletSchema.parse(JSON.parse(env.SOXARA_LIVE_SUB_MERCHANT_IDS ?? "{}"));
    const ids = Object.values(wallets);
    if (new Set(ids).size !== ids.length) return null;
    return { key, secret, wallets };
  } catch {
    return null;
  }
}

export function liveSoxaraConfig(env = process.env) {
  const config = merchantCredentials(env);
  if (!config?.wallets.catering) return null;
  return { ...config, wallets: { ...config.wallets, catering: config.wallets.catering } };
}

type Config = NonNullable<ReturnType<typeof merchantCredentials>>;

export class SoxaraCheckoutError extends Error {
  constructor(public readonly category: string, message: string) {
    super(message);
    this.name = "SoxaraCheckoutError";
  }
}

export async function createLiveSoxaraLink(config: Config, checkout: {
  subsidiary: Subsidiary;
  orderId: string;
  title: string;
  amount: number;
  currency: z.infer<typeof currency>;
  redirectPath: string;
}, request: typeof fetch = fetch) {
  const walletId = providerId.parse(config.wallets[checkout.subsidiary]);
  const orderId = providerId.parse(checkout.orderId);
  const redirect = new URL(checkout.redirectPath, "https://totaggroup.com");
  if (redirect.origin !== "https://totaggroup.com" || redirect.username || redirect.password)
    throw new Error("Invalid SoXara return URL");

  const response = await request("https://api.soxara.com/v1/api/payment-links", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + config.key,
      "Content-Type": "application/json",
      "X-Idempotency-Key": "totag:" + checkout.subsidiary + ":" + orderId,
    },
    body: JSON.stringify({
      title: checkout.title,
      amount: amount.parse(checkout.amount),
      currency: currency.parse(checkout.currency),
      sub_merchant_id: walletId,
      settlement: "direct",
      redirect_url: redirect.href,
      metadata: { subsidiary: checkout.subsidiary, order_id: orderId },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new SoxaraCheckoutError("provider_http_" + response.status, "SoXara link request failed");
  }
  const body = await response.json().catch(() => {
    throw new SoxaraCheckoutError("invalid_json", "SoXara link response was not valid JSON");
  });
  const parsed = z.object({ success: z.literal(true), data: linkSchema }).safeParse(body);
  if (!parsed.success) {
    const fields = parsed.error.issues.map(issue => issue.path.join(".") || "response");
    throw new SoxaraCheckoutError("invalid_response:" + [...new Set(fields)].join(","), "SoXara link response was invalid");
  }
  const link = parsed.data.data;
  const matchesMetadata = link.metadata?.subsidiary === checkout.subsidiary && link.metadata.order_id === orderId;
  // Live responses can identify the settlement account by user_id without echoing
  // sub_merchant_id. Bind that owner to the authenticated, wallet-routed request.
  const matchesWallet = link.sub_merchant_id
    ? link.sub_merchant_id === walletId
    : !!link.user_id && link.environment === "live" && matchesMetadata;
  if (!matchesWallet || (link.metadata && !matchesMetadata) ||
      link.amount !== checkout.amount || link.currency !== checkout.currency)
    throw new SoxaraCheckoutError(
      !matchesWallet ? "settlement_identity_mismatch" : !matchesMetadata && link.metadata
        ? "order_metadata_mismatch" : "amount_or_currency_mismatch",
      "SoXara link did not match the order and settlement wallet",
    );
  return { id: link.id, code: link.link_code, ownerId: link.user_id ?? null };
}

export function soxaraCheckoutUrl(code: string) {
  return "https://checkout.soxara.com/" + linkSchema.shape.link_code.parse(code);
}

export function verifySoxaraSignature(raw: Buffer, signature: string, secret: string, nowSeconds: number) {
  const parts = signature.split(",").map(part => part.trim());
  const timestamps = parts.filter(part => part.startsWith("t="));
  const timestamp = timestamps[0]?.slice(2) ?? "";
  if (!secret || timestamps.length !== 1 || !/^\d{1,12}$/.test(timestamp) ||
      Math.abs(nowSeconds - Number(timestamp)) > 300)
    throw new Error("Invalid SoXara notification timestamp");

  const expected = createHmac("sha256", secret).update(timestamp + ".").update(raw).digest();
  const verified = parts.filter(part => part.startsWith("v1=")).some(part => {
    const hex = part.slice(3);
    return /^[0-9a-f]{64}$/i.test(hex) && timingSafeEqual(expected, Buffer.from(hex, "hex"));
  });
  if (!verified) throw new Error("Invalid SoXara notification signature");
}

export function readLiveSoxaraNotification(raw: Buffer, signature: string, secret: string, nowSeconds: number) {
  verifySoxaraSignature(raw, signature, secret, nowSeconds);
  const event = eventSchema.parse(JSON.parse(raw.toString("utf8")));
  const { payment, link } = event.data;
  if (event.type !== "payment." + payment.status || link.id !== payment.payment_link_id ||
      (!link.sub_merchant_id && !link.user_id))
    throw new Error("SoXara notification did not match its payment link");
  return { payment, walletId: link.sub_merchant_id ?? null, ownerId: link.user_id ?? null };
}


export async function lookupLiveSoxaraPayment(config: Config, paymentId: string, request: typeof fetch = fetch) {
  const requested = providerId.safeParse(paymentId);
  if (!requested.success) return null;
  const response = await request("https://api.soxara.com/v1/api/payments/" + encodeURIComponent(requested.data), {
    headers: { Authorization: "Bearer " + config.key },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return null;
  const result = z.object({
    success: z.literal(true),
    data: paymentSchema.extend({ recipient_user_id: providerId }),
  }).safeParse(await response.json());
  if (!result.success || result.data.data.id !== requested.data) return null;
  const payment = result.data.data;
  return { payment, walletId: null, ownerId: payment.recipient_user_id };
}

export function matchesSoxaraOrderAmount(
  expected: number,
  payment: Pick<z.infer<typeof paymentSchema>, "amount" | "fee" | "net_amount">,
) {
  if (payment.amount === expected) return true;
  return payment.fee != null && payment.net_amount === expected && payment.amount - payment.fee === expected;
}

export function matchesSoxaraSettlement(
  saved: { walletId: string; ownerId: string | null },
  reported: { walletId: string | null; ownerId: string | null },
) {
  if (reported.walletId && reported.walletId !== saved.walletId) return false;
  if (reported.ownerId && saved.ownerId && reported.ownerId !== saved.ownerId) return false;
  return reported.walletId === saved.walletId || (!!reported.ownerId && reported.ownerId === saved.ownerId);
}
