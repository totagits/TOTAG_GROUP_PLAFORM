import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const base = "http://127.0.0.1:4173";

  await page.route("**/*", route => {
    const origin = new URL(route.request().url()).origin;
    return origin === base ? route.continue() : route.abort();
  });
  await page.route("**/api/orders/*", route => {
    const number = new URL(route.request().url()).pathname.split("/").pop();
    if (number === "QA-VERIFIED") {
      return route.fulfill({ json: {
        success: true,
        order: { orderNumber: number, createdAt: "2026-12-01T00:00:00Z", total: "25.00", subtotal: "25.00" },
        delivery: { status: "confirmed" },
      } });
    }
    return route.fulfill({ status: number === "TGM-2025-001" ? 404 : 503, json: { success: false } });
  });
  await page.goto(base + "/order-tracking");
  for (const [number, label] of [
    ["QA-VERIFIED", "Order #QA-VERIFIED"],
    ["TGM-2025-001", "Order not found. Please check your order number."],
    ["QA-OFFLINE", "Order tracking is temporarily unavailable. Please try again later."],
  ]) {
    await page.getByRole("textbox", { name: "Order number" }).fill(number);
    await page.getByRole("button", { name: "Track Order", exact: true }).click();
    await page.getByText(label, { exact: true }).first().waitFor();
  }
  assert.equal(await page.getByText("Try Demo Tracking", { exact: true }).count(), 0);
  console.log("Merchandise browser walkthrough passed: confirmed result, 404, and 503.");

  let postCount = 0;
  await page.route("**/api/cargo/contracts", route => {
    if (route.request().method() === "POST") {
      postCount++;
      return route.fulfill({ status: 503, json: { success: false } });
    }
    return route.fulfill({ json: { success: true, contracts: [] } });
  });
  await page.goto(base + "/cargo");
  await page.getByRole("tab", { name: "C&F & Customs Hub" }).click();
  await page.getByPlaceholder("e.g. Global Pharma Freight NV").fill("QA example company");
  await page.getByPlaceholder("e.g. customs@globalpharma.be").fill("qa@example.invalid");
  await page.getByPlaceholder("e.g. +231 77 000 1122").fill("0000000000");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Review Terms & Electronically Sign Contract" }) });
  const officer = form.locator("input").filter({ visible: true });
  const legalInput = await officer.evaluateAll(inputs => inputs.find(i => /manager|director|name.*title/i.test(i.placeholder))?.placeholder);
  assert.ok(legalInput, "Cargo officer input could not be found");
  await form.getByPlaceholder(legalInput, { exact: true }).fill("QA Test Officer");
  const files = page.locator('input[type="file"]');
  for (let index = 0; index < 2; index++) {
    await files.nth(index).setInputFiles({ name: "qa-placeholder.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% Test fixture only") });
  }
  await form.getByRole("button", { name: "Review Terms & Electronically Sign Contract" }).click();
  await page.getByRole("button", { name: "Sign & Execute Official Clearing Contract" }).click();
  await page.getByText("Contract submission could not be confirmed", { exact: true }).waitFor();
  assert.equal(postCount, 1);
  assert.equal(await page.getByText("Contract Signed Locally", { exact: true }).count(), 0);
  console.log("Cargo browser walkthrough passed: intercepted rejection did not create a receipt.");
} finally {
  await browser.close();
}