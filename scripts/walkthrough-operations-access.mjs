import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

  await page.getByRole('button', { name: 'Inventory', exact: true }).click();
  await page.getByRole('button', { name: 'Add product', exact: true }).click();
  await page.getByLabel('Product name').fill('Synthetic browser-published product');
  await page.getByLabel('SKU', { exact: true }).fill('QA-BROWSER-CATALOG');
  await page.getByLabel('Category').fill('Test');
  await page.getByLabel('Unit price (LRD)').fill('125.50');
  await page.getByLabel('Units in stock').fill('4');
  const samplePhoto=readFileSync('client/public/images/totag-logo.png');
  await page.getByLabel('Upload product images').setInputFiles(Array.from({length:4},(_,index)=>({
    name:`angle-${index+1}.png`,mimeType:'image/png',buffer:samplePhoto,
  })));
  await page.getByLabel('Product view').selectOption('spin');
  await page.getByRole('button', { name: 'Publish product', exact: true }).click();
  await page.getByText('Synthetic browser-published product', { exact: true }).waitFor();
  await logout.click();
  await page.waitForURL(/merchant-login/);
  assert.equal(await status('/api/orders'), 401);
  await page.goto(address + '/general-merchandise');
  await page.getByRole('heading', { name: 'Synthetic browser-published product' }).waitFor();
  await page.getByRole('heading', { name: 'Synthetic published item' }).waitFor();
  const rendered=page.getByRole('heading',{name:'Synthetic browser-published product',exact:true});
  await rendered.locator('../..').getByRole('button',{name:'View Details'}).click();
  const viewer=page.getByRole('dialog',{name:'Synthetic browser-published product'});
  await viewer.getByRole('img',{name:/view 1 of 4/}).waitFor();
  await viewer.getByRole('button',{name:'Next view'}).click();
  const rotated=viewer.getByRole('img',{name:/view 2 of 4/});
  await rotated.waitFor();
  const box=await rotated.boundingBox();
  assert.ok(box && box.width>80);
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2-40,box.y+box.height/2,{steps:3});
  await page.mouse.up();
  await viewer.getByRole('img',{name:/view 4 of 4/}).waitFor();
  await viewer.getByRole('button',{name:'Zoom in'}).click();
  await viewer.getByRole('button',{name:'Zoom out'}).waitFor();
  await page.keyboard.press('Escape');

  const showroom = page.getByRole('region', { name: 'Merchandise storefront' });
  const cards = showroom.getByRole('button', { name: /^View / });
  assert.equal(await cards.count(), 7);
  await showroom.getByText('US$35.00', { exact: true }).waitFor();
  const imageUrl = await showroom.getByRole('button', { name: 'View Locally made school armchair' })
    .locator('span[style]').evaluate(node => {
      const image = getComputedStyle(node).backgroundImage;
      return image.slice(5, -2);
    });
  const artwork = await page.request.get(imageUrl);
  assert.equal(artwork.status(), 200);
  assert.equal((await artwork.body()).length, 184714);

  const categories = showroom.getByRole('combobox', { name: 'Catalog category' });
  await categories.selectOption('Solar and equipment');
  assert.equal(await cards.count(), 3);
  await categories.selectOption('All offers');
  await showroom.getByRole('searchbox', { name: 'Search catalog' }).fill('benches');
  assert.equal(await cards.count(), 1);
  await showroom.getByRole('button', { name: 'View School benches' }).click();
  const quote = page.getByRole('dialog');
  await quote.getByRole('textbox', { name: 'Project requirements' }).fill('Twelve benches for the science classroom');
  await quote.getByRole('button', { name: 'Request a quote', exact: true }).click();
  await quote.getByRole('heading', { name: 'Create an account or sign in' }).waitFor();
  await quote.getByRole('button', { name: 'Sign in', exact: true }).click();
  await quote.getByLabel('Email address').fill('account-b@example.invalid');
  await quote.getByLabel('Password', { exact: true }).fill('synthetic-customer-fixture');
  await quote.getByRole('button', { name: 'Sign in to My Account' }).click();
  await quote.getByRole('textbox', { name: 'Project requirements' }).waitFor();
  assert.equal(await quote.getByRole('textbox', { name: 'Project requirements' }).inputValue(), 'Twelve benches for the science classroom');
  await quote.getByRole('button', { name: 'Submit quote request' }).click();
  const requestsLink = quote.getByRole('link', { name: 'My Account' });
  await requestsLink.waitFor();
  const requestUrl = await requestsLink.getAttribute('href');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('button[title^="Go to slide"]').count(), 7);
  await page.goto(address + requestUrl);
  await page.getByRole('heading', { name: 'My Account' }).waitFor();
  await page.getByText('Twelve benches for the science classroom').waitFor();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in to My Account' }).waitFor();
  assert.equal(await status('/api/tgm/quote-requests/customer'), 401);

  await page.goto(address + '/merchant-login');
  await submit('merchant-sales', 'synthetic-operations-fixture', 'Sign In');
  await page.waitForURL(/merchant-dashboard-new/);
  await page.getByRole('heading', { name: 'TGM Administrative Portal' }).waitFor();
  await page.getByRole('link', { name: 'Quote inbox' }).click();
  await page.getByRole('heading', { name: 'Merchandise Sales Inbox' }).waitFor();
  const newRequest = await page.request.get(address + '/api/tgm/quote-requests/staff');
  assert.equal(newRequest.status(), 200);
  const { requests } = await newRequest.json();
  assert.ok(requests.some(request => request.brief === 'Twelve benches for the science classroom'));
  await page.getByRole('link', { name: 'Accepted Quotations', exact: true }).click();
  await page.getByRole('heading', { name: 'Accepted Quotations', exact: true }).waitFor();
  const acceptedQuote = page.getByRole('button', { name: /School benches.*TGM-Q-/ });
  await acceptedQuote.waitFor();
  await acceptedQuote.click();
  await page.getByRole('link', { name: /Download TGM-Q-/ }).waitFor();

  await page.goto(address + '/general-merchandise');
  const associates = page.getByRole('link', { name: 'Amazon Associates', exact: true });
  assert.equal(await associates.getAttribute('href'), 'https://affiliate-program.amazon.com/');
  assert.equal(await associates.getAttribute('target'), '_blank');
  await page.goto(address + '/it-services');
  const awsPartners = page.getByRole('link', { name: 'AWS Partner Programs', exact: true });
  assert.equal(await awsPartners.getAttribute('href'), 'https://aws.amazon.com/partners/programs/');
  assert.equal(await awsPartners.getAttribute('target'), '_blank');

} finally {
  await browser.close();
}
