import { randomBytes } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { MemSaasStorage } from "../../server/memSaasStorage";

test("a fresh SaaS memory store creates no implicit identities", async () => {
  const storage = new MemSaasStorage();
  assert.deepEqual(await storage.listAllUsers(), []);
  assert.ok((await storage.listActiveModules()).length > 0);
});

test("a newly created memory identity receives the least-privilege defaults", async () => {
  const storage = new MemSaasStorage();
  const tenant = await storage.createTenant({ id: "tenant-fixture", name: "Fixture", slug: "fixture", contactEmail: "admin@example.invalid" });
  const user = await storage.createSaasUser({ id: "user-fixture", tenantId: tenant.id, email: "fixture@example.invalid", password: randomBytes(24).toString("base64url"), firstName: "Fixture", lastName: "User" });
  assert.equal(user.role, "user");
  assert.equal(user.isTenantAdmin, false);
  assert.deepEqual(user.permissions, []);
  assert.equal(user.passwordResetToken, null);
});
