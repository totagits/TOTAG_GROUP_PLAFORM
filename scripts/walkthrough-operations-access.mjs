import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.OPERATIONS_PLAYWRIGHT_PATH);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const address = 'http://127.0.0.1:5000';

async function submit(username, password, button) {
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: button, exact: true }).click();
}

async function status(path) {
  return page.evaluate(async path => (await fetch(path, { cache: 'no-store' })).status, path);
}

try {
  await page.goto(address + '/farm/login');
  await submit('farm-member', 'invalid-fixture-password', 'Sign In to Farm Workspace');
  await page.getByText('These credentials do not grant access to this workspace.').waitFor();
  assert.match(page.url(), /farm\/login/);

  await submit('farm-member', 'synthetic-operations-fixture', 'Sign In to Farm Workspace');
  await page.waitForURL(/farm\/dashboard/);
  await page.getByText(/Welcome back.*farm-member/i).waitFor();
  assert.equal(await status('/api/farm/livestock'), 200);
  assert.equal(await status('/api/tgm/inventory'), 403);

  await page.goto(address + '/merchant-login');
  await submit('merchant-gm', 'synthetic-operations-fixture', 'Sign In');
  await page.waitForURL(/merchant-dashboard-new/);
  const logout = page.getByRole('button', { name: 'Logout', exact: true });
  await logout.waitFor();
  assert.equal(await status('/api/orders'), 200);
  assert.equal(await status('/api/farm/livestock'), 403);

  await logout.click();
  await page.waitForURL(/merchant-login/);
  assert.equal(await status('/api/orders'), 401);
} finally {
  await browser.close();
}
