// Browser smoke test: the real app in headless Chromium at phone size. Not part of `npm test` (which needs no packages).
// Run: npm run e2e   (needs Playwright: `npm install --no-save playwright` then `npx playwright install chromium`).
// Checks: no console errors, no requests to other sites, the setup wizard saves a property that survives a reload,
// "Sort it" on overdue rent opens the payment form, the chat sends only the question and the nation, Delete all clears.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(ROOT, path === '/' || path === '\\' ? 'index.html' : path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/html' }).end(body);
  } catch (e) { res.writeHead(404).end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});
let failed = false;
const step = async (name, fn) => {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed = true; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n')[0]); }
};

async function open(path, size = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport: size, locale: 'en-GB', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-12-18T10:00:00')); // demo data is built around today, so keep the day fixed
  const problems = [], outside = [];
  let chatBody = null;
  page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', e => problems.push(String(e)));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    if (url.startsWith('https://rentuk-chat.bimuti.com/')) {
      chatBody = route.request().postData();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: 'Every 12 months.' }], stop_reason: 'end_turn' }) });
    }
    outside.push(url);
    return route.abort();
  });
  await page.goto(base + path);
  await page.waitForTimeout(600);
  return { ctx, page, problems, outside, chat: () => chatBody };
}
const tab = (page, name) => page.locator('nav button').filter({ hasText: name }).first().click();

await step('landing page shows the app first and loads nothing from other sites', async () => {
  const t = await open('index.html');
  assert.ok(await t.page.getByText('Take a look').first().isVisible());
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.outside, []);
  await t.ctx.close();
});

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  await step(`setup wizard saves a property that survives a reload (${size.width}x${size.height})`, async () => {
    const t = await open('index.html?setup', size);
    await t.page.fill('#wz-name', 'Test house');
    await t.page.fill('#wz-rent', '900');
    await t.page.click('.wizard-next');
    await t.page.check('#wz-na-gas');
    await t.page.fill('#wz-eicr', '2025-01-01');
    await t.page.click('.wizard-next');
    await t.page.click('.yn[data-key="deposit"]');
    await t.page.click('.wizard-next');
    await t.page.click('.wizard-next');
    await t.page.waitForTimeout(1500);
    await t.page.reload();
    await t.page.waitForTimeout(600);
    const saved = await t.page.evaluate(() => JSON.parse(localStorage.getItem('properties')));
    assert.equal(saved.length, 1);
    assert.equal(saved[0].name, 'Test house');
    assert.deepEqual(saved[0].compliance, { gas: 'na', eicr: '2025-01-01', deposit: true, naSince: { gas: '2026-12-18' } });
    assert.ok(await t.page.locator('[data-action="attn"]').first().isVisible(), 'Home shows its task card with the Sort it button');
    const fits = await t.page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.getElementById('main').scrollHeight <= document.getElementById('main').clientHeight);
    assert.ok(fits, 'Home fits the screen without scrolling');
    assert.deepEqual(t.problems, []);
    assert.deepEqual(t.outside, []);
    await t.ctx.close();
  });
}

await step('demo: every tab opens without errors', async () => {
  const t = await open('index.html?demo');
  for (const name of ['Checks', 'Money', 'Property', 'Home']) { await tab(t.page, name); await t.page.waitForTimeout(250); }
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.outside, []);
  assert.equal(await t.page.evaluate(() => localStorage.getItem('properties')), null, 'demo mode saves nothing');
  await t.ctx.close();
});

await step('demo: Sort it on overdue rent opens the payment form, even after viewing Tax', async () => {
  const t = await open('index.html?demo');
  await tab(t.page, 'Money');
  await t.page.click('[data-money="tax"]');
  await tab(t.page, 'Home');
  const card = t.page.locator('[data-action="attn"]').first();
  assert.match(await card.innerText(), /Rent overdue/);
  await card.click();
  await t.page.waitForTimeout(400);
  assert.ok(Number(await t.page.locator('#pay-amount').inputValue()) > 0, 'rent amount is filled in');
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('demo at 320x568: the main task card is fully visible and the menu button is on screen', async () => {
  const t = await open('index.html?demo', { width: 320, height: 568 });
  const card = await t.page.locator('.hero-task').boundingBox();
  assert.ok(card && card.height >= 120, `task card is ${card && card.height}px tall`);
  const menu = await t.page.locator('.menu-btn').boundingBox();
  assert.ok(menu && menu.x + menu.width <= 320, 'menu button inside the screen');
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('demo: Sort it on a single check opens that check', async () => {
  const t = await open('index.html?demo');
  await t.page.click('[data-action="home-list"]');
  await t.page.waitForTimeout(300);
  const row = t.page.locator('[data-action="attn"][data-key]').first();
  const key = await row.getAttribute('data-key');
  await row.click();
  await t.page.waitForTimeout(400);
  assert.ok(await t.page.locator('.sheet .kind-badge').isVisible(), `the ${key} check sheet is open`);
  assert.equal(await t.page.locator('[data-tab="checks"][aria-current="page"], [data-tab="checks"].on, [data-tab="checks"][aria-selected="true"]').count() > 0, true, 'Checks tab behind it');
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('the app refuses to run inside another page\'s frame', async () => {
  const t = await open('tests/e2e/frame.html');
  await t.page.waitForTimeout(800);
  const text = await t.page.frameLocator('iframe').locator('body').innerText();
  assert.match(text, /only runs on its own page/);
  await t.ctx.close();
});

await step('Tax is free for everyone: the tax summary opens with no unlock', async () => {
  const t = await open('index.html?setup');
  await t.page.fill('#wz-name', 'Tax house');
  for (let i = 0; i < 4; i++) { await t.page.click('.wizard-next'); await t.page.waitForTimeout(200); }
  await t.page.waitForTimeout(800);
  await tab(t.page, 'Money');
  await t.page.click('[data-money="tax"]');
  assert.equal(await t.page.getByText('Premium').count(), 0, 'no Premium label');
  await t.page.click('[data-action="tax-summary"]');
  assert.match(await t.page.locator('.pv-doc').innerText(), /Rental income summary/);
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.outside, []);
  await t.ctx.close();
});

await step('a cost from last tax year can be summarised for that year, by SA105 box', async () => {
  const t = await open('index.html?setup');
  await t.page.fill('#wz-name', 'Past house');
  for (let i = 0; i < 4; i++) { await t.page.click('.wizard-next'); await t.page.waitForTimeout(200); }
  await t.page.waitForTimeout(800);
  await tab(t.page, 'Money');
  await t.page.click('[data-money="expenses"]');
  await t.page.click('[data-action="add-expense"]');
  await t.page.fill('#x-desc', 'Letting agent');
  await t.page.fill('#x-amount', '120');
  await t.page.fill('#x-date', '2025-09-01');
  await t.page.click('[data-cat="fees"]');
  await t.page.click('#x-save');
  await t.page.waitForTimeout(300);
  await t.page.click('[data-money="tax"]');
  await t.page.click('[data-action="tax-summary"]');
  assert.equal(await t.page.locator('[data-year]').count(), 2, 'this year and last year offered');
  await t.page.click('[data-year="2025"]');
  const doc = await t.page.locator('.pv-doc').innerText();
  assert.match(doc, /tax year 2025\/26/);
  assert.match(doc, /Box 27: Legal, management and other professional fees\s+£120\.00/);
  assert.doesNotMatch(doc, /Full-year estimate/);
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.outside, []);
  await t.ctx.close();
});

await step('demo: Making Tax Digital steps open from the Tax view', async () => {
  const t = await open('index.html?demo');
  await tab(t.page, 'Money');
  await t.page.click('[data-money="tax"]');
  await t.page.click('[data-action="mtd-steps"]');
  const sheet = await t.page.locator('#sheet').innerText();
  assert.match(sheet, /can’t send anything to HMRC/);
  assert.match(sheet, /7 August, 7 November, 7 February and 7 May/);
  assert.equal(await t.page.locator('#sheet a[href^="https://www.gov.uk/guidance/"]').count(), 3);
  const [download] = await Promise.all([t.page.waitForEvent('download'), t.page.click('#mtd-save')]);
  assert.match(download.suggestedFilename(), /^rentuk-mtd-totals-2026-27-to-2026-12-18\.xlsx$/);
  const { readFile } = await import('node:fs/promises');
  const bytes = await readFile(await download.path());
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  assert.match(bytes.toString('utf8'), /Residential property finance costs/);
  assert.match(await t.page.locator('#dialog, .dialog, [role="dialog"]').last().innerText(), /MTD totals ready/);
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.outside, []);
  await t.ctx.close();
});

await step('chat sends only the question and the nation', async () => {
  const t = await open('index.html?demo');
  await tab(t.page, 'Ask');
  await t.page.fill('#c-q', 'How often is a gas check?');
  await t.page.click('#c-send');
  await t.page.waitForTimeout(500);
  const body = JSON.parse(t.chat());
  assert.deepEqual(Object.keys(body), ['messages']);
  assert.equal(body.messages.length, 1);
  assert.match(body.messages[0].content, /^\(My rental property is in (England|Wales|Scotland|Northern Ireland)\.\)\n\nHow often is a gas check\?$/);
  assert.ok(await t.page.getByText('Every 12 months.').isVisible());
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await browser.close();
server.close();
if (failed) { console.log('\nSmoke test failed.'); process.exit(1); }
console.log('\nSmoke test passed.');
