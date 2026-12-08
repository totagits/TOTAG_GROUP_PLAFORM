import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import {
  createLiveSoxaraLink, liveSoxaraConfig, lookupLiveSoxaraPayment, matchesSoxaraOrderAmount, matchesSoxaraSettlement, readLiveSoxaraNotification, settlementSubsidiaries,
} from "../server/soxaraPayments";

const wallets = Object.fromEntries(settlementSubsidiaries.map(unit => [unit, "test-wallet-" + unit]));
const env = {
  APP_ENV: "production",
  SOXARA_LIVE_ENABLED: "true",
  SOXARA_LIVE_API_KEY: "sxm_live_fixture",
  SOXARA_LIVE_WEBHOOK_SECRET: "fixture-webhook-secret",
  SOXARA_LIVE_SUB_MERCHANT_IDS: JSON.stringify(wallets),
};
const config = liveSoxaraConfig(env)!;
const checkout = { subsidiary: "catering", orderId: "order-1", title: "Kitchen order", amount: 1250,
  currency: "USD", redirectPath: "/catering/kitchen/track?soxara_return=1" } as const;

test("Kitchen can activate with only its wallet and live checkout stays off on staging", () => {
  assert.ok(config);
  assert.equal(settlementSubsidiaries.length, 9);
  assert.equal(liveSoxaraConfig({ ...env, APP_ENV: "codex-staging" }), null);
  assert.equal(liveSoxaraConfig({ ...env, SOXARA_LIVE_ENABLED: "false" }), null);
  assert.equal(liveSoxaraConfig({ ...env, SOXARA_LIVE_API_KEY: "sxm_test_fixture" }), null);
  const kitchenOnly = liveSoxaraConfig({ ...env, SOXARA_LIVE_SUB_MERCHANT_IDS:
    JSON.stringify({ catering: wallets.catering }) });
  assert.deepEqual(kitchenOnly?.wallets, { catering: wallets.catering });
  assert.equal(liveSoxaraConfig({ ...env, SOXARA_LIVE_SUB_MERCHANT_IDS:
    JSON.stringify({ solar: wallets.solar }) }), null);
  assert.equal(liveSoxaraConfig({ ...env, SOXARA_LIVE_SUB_MERCHANT_IDS: "{}" }), null);
  assert.equal(liveSoxaraConfig({ ...env, SOXARA_LIVE_SUB_MERCHANT_IDS:
    JSON.stringify({ ...wallets, solar: wallets.catering }) }), null);
});

test("the same parent key routes each subsidiary to its own wallet with a scoped retry key", async () => {
  const retryKeys = new Set<string>();
  for (const subsidiary of settlementSubsidiaries) {
    const request: typeof fetch = async (url, init) => {
      assert.equal(url, "https://api.soxara.com/v1/api/payment-links");
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("Authorization"), "Bearer " + env.SOXARA_LIVE_API_KEY);
      retryKeys.add(headers.get("X-Idempotency-Key")!);
      const body = JSON.parse(String(init?.body));
      assert.equal(body.sub_merchant_id, wallets[subsidiary]);
      assert.equal(body.amount, checkout.amount);
      assert.equal(body.currency, checkout.currency);
      assert.deepEqual(body.metadata, { subsidiary, order_id: checkout.orderId });
      assert.equal(body.redirect_url, "https://totaggroup.com/catering/kitchen/track?soxara_return=1");
      return Response.json({ success: true, data: { ...body, id: "provider-link", link_code: "PL-FIXTURE" } });
    };
    const input = { ...checkout, subsidiary };
    const first = await createLiveSoxaraLink(config, input, request);
    assert.deepEqual(await createLiveSoxaraLink(config, input, request), first);
  }
  assert.equal(retryKeys.size, 9);
});

test("checkout rejects a different provider wallet and a return URL outside TOTAG", async () => {
  await assert.rejects(createLiveSoxaraLink(config, checkout, async () => Response.json({
    success: true,
    data: { id: "provider-link", link_code: "PL-FIXTURE", amount: 1250,
      currency: "USD", sub_merchant_id: wallets.solar },
  })), /settlement wallet/);
  await assert.rejects(createLiveSoxaraLink(config, { ...checkout, redirectPath: "//example.com" }),
    /Invalid SoXara return URL/);
});

test("checkout cannot create a parent-wallet link for an unconfigured subsidiary", async () => {
  const kitchenOnly = liveSoxaraConfig({ ...env, SOXARA_LIVE_SUB_MERCHANT_IDS:
    JSON.stringify({ catering: wallets.catering }) })!;
  let calledProvider = false;
  await assert.rejects(createLiveSoxaraLink(kitchenOnly, { ...checkout, subsidiary: "solar" }, async () => {
    calledProvider = true;
    throw new Error("Unconfigured subsidiary attempted to call SoXara");
  }));
  assert.equal(calledProvider, false);
});

test("only signed live notifications matching the payment link are accepted", () => {
  const now = 1800000000;
  function event(environment: string, paymentLink: string) {
    const raw = Buffer.from(JSON.stringify({ type: "payment.completed", data: {
      payment: { id: "payment-id", payment_link_id: paymentLink, amount: 1250,
        currency: "USD", environment, status: "completed" },
      link: { id: "provider-link", sub_merchant_id: wallets.catering },
    }}));
    const signature = createHmac("sha256", config.secret).update(now + ".").update(raw).digest("hex");
    return [raw, "t=" + now + ",v1=" + signature, config.secret, now] as const;
  }

  const valid = event("live", "provider-link");
  assert.equal(readLiveSoxaraNotification(...valid).walletId, wallets.catering);
  assert.throws(() => readLiveSoxaraNotification(...event("test", "provider-link")));
  assert.throws(() => readLiveSoxaraNotification(...event("live", "other-link")), /did not match/);
  assert.throws(() => readLiveSoxaraNotification(valid[0], valid[1], config.secret, now + 301), /timestamp/);
  assert.throws(() => readLiveSoxaraNotification(valid[0], valid[1], "other-secret", now), /signature/);
});

test("accepts the live API link shape, and binds settlement to its returned owner", async () => {
  const data = {
    id: "provider-link", user_id: "provider-owner", link_code: "PL-FIXTURE",
    amount: 1250, currency: "USD", environment: "live",
    metadata: { subsidiary: "catering", order_id: "order-1" },
  };
  const reply = (link: Record<string, unknown>) => async () => Response.json({ success: true, data: link });
  const link = await createLiveSoxaraLink(config, checkout, reply(data));
  assert.equal(link.ownerId, data.user_id);
  await assert.rejects(createLiveSoxaraLink(config, checkout,
    reply({ ...data, metadata: { ...data.metadata, order_id: "another-order" } })), /settlement wallet/);
  await assert.rejects(createLiveSoxaraLink(config, checkout,
    reply({ ...data, user_id: undefined })), /settlement wallet/);
  await assert.rejects(createLiveSoxaraLink(config, checkout,
    reply({ ...data, sub_merchant_id: wallets.solar })), /settlement wallet/);

  const raw = Buffer.from(JSON.stringify({
    type: "payment.completed",
    data: {
      payment: { id: "provider-payment", payment_link_id: link.id, amount: data.amount,
        currency: data.currency, environment: "live", status: "completed" },
      link: data,
    },
  }));
  const now = 1800000000;
  const mac = createHmac("sha256", config.secret).update(now + ".").update(raw).digest("hex");
  const notice = readLiveSoxaraNotification(raw, "t=" + now + ",v1=" + mac, config.secret, now);
  const saved = { walletId: wallets.catering, ownerId: link.ownerId };
  assert.ok(matchesSoxaraSettlement(saved, notice));
  assert.equal(matchesSoxaraSettlement(saved, { ...notice, ownerId: "another-owner" }), false);
  assert.equal(matchesSoxaraSettlement(saved, { ...notice, walletId: wallets.solar }), false);
  assert.equal(matchesSoxaraSettlement({ ...saved, ownerId: null }, notice), false);
});

test("reconciles a failed hosted payment that includes a customer-paid fee", async () => {
  const data = {
    id: "attempt-1", payment_link_id: "link-1", recipient_user_id: "settlement-owner",
    amount: 513, fee: 13, net_amount: 500, currency: "USD", environment: "live", status: "failed",
  };
  const request: typeof fetch = async (url) => {
    assert.equal(url, "https://api.soxara.com/v1/api/payments/attempt-1");
    return Response.json({ success: true, data });
  };
  const lookup = await lookupLiveSoxaraPayment(config, "attempt-1", request);
  assert.equal(lookup?.payment.status, "failed");
  assert.equal(lookup?.payment.payment_link_id, "link-1");
  assert.equal(lookup?.ownerId, "settlement-owner");
  assert.ok(matchesSoxaraOrderAmount(500, data));
  assert.ok(matchesSoxaraOrderAmount(513, { amount: 513 }));
  assert.equal(matchesSoxaraOrderAmount(500, { ...data, fee: 12 }), false);
  assert.equal(matchesSoxaraOrderAmount(500, { ...data, net_amount: 499 }), false);
  assert.equal(matchesSoxaraOrderAmount(500, { amount: 513 }), false);
  assert.equal(await lookupLiveSoxaraPayment(config, "../invalid", request), null);
});
