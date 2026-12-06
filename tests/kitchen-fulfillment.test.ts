import assert from "node:assert/strict";
import { test } from "node:test";
import { kitchenDisplayStatus, kitchenStatusLabel, nextKitchenStatus } from "../shared/kitchenFulfillment";

test("paid pickup orders finish at collection without dispatch", () => {
  const pickup = (status: string) => ({ status, fulfillment: "pickup" });
  assert.equal(nextKitchenStatus(pickup("paid")), "accepted");
  assert.equal(nextKitchenStatus(pickup("accepted")), "preparing");
  assert.equal(nextKitchenStatus(pickup("preparing")), "ready");
  assert.equal(nextKitchenStatus(pickup("ready")), "collected");
  assert.equal(nextKitchenStatus(pickup("collected")), undefined);
  assert.equal(nextKitchenStatus(pickup("awaiting_payment")), undefined);
  assert.equal(kitchenStatusLabel("ready", "pickup"), "Ready for pickup");
});

test("delivery milestones and existing pickup history remain readable", () => {
  assert.equal(nextKitchenStatus({ status: "ready", fulfillment: "delivery" }), "dispatched");
  assert.equal(nextKitchenStatus({ status: "dispatched", fulfillment: "delivery" }), "delivered");
  assert.equal(kitchenStatusLabel("dispatched", "delivery"), "Out for delivery");
  assert.equal(nextKitchenStatus({ status: "dispatched", fulfillment: "pickup" }), "collected");
  assert.equal(kitchenDisplayStatus({ status: "dispatched", fulfillment: "pickup" }), "ready");
  assert.equal(kitchenDisplayStatus({ status: "delivered", fulfillment: "pickup" }), "collected");
  assert.equal(nextKitchenStatus({ status: "delivered", fulfillment: "pickup" }), undefined);
});
