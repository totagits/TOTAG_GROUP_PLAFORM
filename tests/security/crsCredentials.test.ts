import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesWorkerCredential, publicWorkerProfile } from "../../server/crsCredentials";

test("worker sign-in accepts only the current account credential", () => {
  const worker = { temporaryPassword: "fixture-temporary", permanentPassword: "fixture-current" };
  assert.equal(matchesWorkerCredential(worker, "fixture-current"), true);
  assert.equal(matchesWorkerCredential(worker, "fixture-temporary"), false);
  assert.equal(matchesWorkerCredential(worker, "fixture-unrelated"), false);
  assert.equal(matchesWorkerCredential({ temporaryPassword: "fixture-temporary" }, " fixture-temporary "), true);
  assert.equal(matchesWorkerCredential({}, ""), false);
  assert.equal(matchesWorkerCredential(worker, 1234), false);
});

test("worker responses omit both credential fields", () => {
  const worker = { id: "fixture-worker", isFirstLogin: true, temporaryPassword: "fixture-temporary", permanentPassword: "fixture-current" };
  assert.deepEqual(publicWorkerProfile(worker), { id: "fixture-worker", isFirstLogin: true });
});
