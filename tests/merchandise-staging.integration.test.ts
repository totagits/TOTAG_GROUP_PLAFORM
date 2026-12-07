import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { createApp } from "../staging/server.mjs";

test("shared staging serves the active Merchandise catalog behind its session gate", async () => {
  const connection = new URL(process.env.TGM_SETUP_TEST_DATABASE_URL ?? "postgres://invalid");
  assert.equal(connection.hostname, "127.0.0.1");
  assert.equal(connection.pathname, "/tgm_setup_test");
  const database = new pg.Pool({ connectionString: connection.href });
  const session = randomBytes(32).toString("base64url");
  const passwordHash = "catalog-test-fixture";
  const cookie = "__Host-totag-codex-session=" + session;
  const origin = "https://totag-codex-staging.totaggroup.com";
  const pool = { async query(sql: string, params?: string[]) {
    if (sql.includes("FROM codex_staging.sessions")) {
      const digest = (value: string) => createHash("sha256").update(value).digest("hex");
      return { rows: params?.[0] === digest(session)
        ? [{ password_hash: passwordHash, credential_tag: digest(passwordHash), role: "employee" }]
        : [] };
    }
    return database.query(sql, params);
  } };
  const app = await createApp({origin}, pool);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>(resolve => server.once("listening", resolve));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await database.query(`
      INSERT INTO products(sku,name,category,price,stock_quantity,status,supplier_info) VALUES
        ('staging-catalog-visible','Synthetic item','Test','12.50',3,'active','{"internal":true}'),
        ('staging-catalog-hidden','Inactive item','Test','8.50',1,'inactive',NULL)
    `);
    const base = "http://127.0.0.1:" + address.port;
    const catalog = "/api/merchandise/catalog";
    assert.equal((await fetch(base + catalog)).status, 401);
    assert.equal((await fetch(base + catalog, { headers: { cookie, origin: "https://totaggroup.com" } })).status, 403);
    const response = await fetch(base + catalog, { headers: { cookie } });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.checkoutEnabled, false);
    const visible = result.products.find((product: {sku:string}) => product.sku === "staging-catalog-visible");
    assert.equal(visible.price, "12.50");
    assert.equal(visible.stockQuantity, 3);
    assert.equal(Object.hasOwn(visible, "supplier_info"), false);
    assert.ok(!result.products.some((product: {sku:string}) => product.sku === "staging-catalog-hidden"));
    assert.equal((await fetch(base + "/api/orders", { method: "POST", headers: {cookie,origin} })).status, 503);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await database.end();
  }
});
