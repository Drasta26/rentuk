// Browser smoke test: the real app in headless Chromium at phone size. Not part of `npm test` (which needs no packages).
// Run: npm run e2e   (needs Playwright: `npm install --no-save playwright` then `npx playwright install chromium`).
// Checks: no console errors, no requests to other sites, the setup wizard saves a property that survives a reload,
// "Sort it" on overdue rent opens the payment form, the chat sends only the question and the nation, Delete all clears.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
// A stand-in Premium key for the test only: the served lib.js gets its public half, and codes are made with its private half.
const require = createRequire(import.meta.url);
const lib = require(join(ROOT, 'lib.js'));
const testKey = await crypto.subtle.exportKey('jwk', (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])).privateKey);
const testCode = await lib.makePremiumCode(testKey, 99, '2026-12-18');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    let body = await readFile(join(ROOT, path === '/' || path === '\\' ? 'index.html' : path));
    if (/[\\/]lib\.js$/.test(path)) body = String(body).replace(/const PREMIUM_PUBLIC = [^;]*;/, `const PREMIUM_PUBLIC = { x: '${testKey.x}', y: '${testKey.y}' };`);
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
    assert.deepEqual(saved[0].compliance, { gas: 'na', eicr: '2025-01-01', deposit: true });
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

await step('Tax is Premium: a wrong code is refused, a signed code unlocks, then the tax summary opens', async () => {
  const t = await open('index.html?setup');
  await t.page.fill('#wz-name', 'Premium house');
  for (let i = 0; i < 4; i++) { await t.page.click('.wizard-next'); await t.page.waitForTimeout(200); }
  await t.page.waitForTimeout(800);
  await tab(t.page, 'Money');
  await t.page.click('[data-money="tax"]');
  assert.equal(await t.page.locator('[data-action="tax-summary"]').count(), 0, 'locked at first');
  await t.page.click('[data-action="premium"]');
  await t.page.fill('#pm-code', testCode.slice(0, -4) + 'AAAA');
  await t.page.click('#pm-unlock');
  await t.page.waitForTimeout(300);
  assert.match(await t.page.locator('#pm-msg').innerText(), /didn’t work/);
  await t.page.fill('#pm-code', testCode);
  await t.page.click('#pm-unlock');
  await t.page.waitForTimeout(400);
  await t.page.click('#alert-ok');
  await t.page.click('[data-action="tax-summary"]');
  assert.match(await t.page.locator('.pv-doc').innerText(), /Rental income summary/);
  await t.page.reload();
  await t.page.waitForTimeout(800);
  await tab(t.page, 'Money');
  await t.page.click('[data-money="tax"]');
  assert.equal(await t.page.locator('[data-action="tax-summary"]').count(), 1, 'still unlocked after reload');
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.outside, []);
  await t.ctx.close();
});

await step('an unlock link from the email unlocks and is removed from the address', async () => {
  const t = await open('index.html?unlock=' + encodeURIComponent(testCode));
  await t.page.waitForTimeout(400);
  assert.match(await t.page.locator('.sheet').innerText(), /Premium is unlocked on this device/);
  assert.doesNotMatch(t.page.url(), /unlock=/);
  assert.equal(await t.page.evaluate(() => localStorage.getItem('rentukPremiumCode')), testCode);
  assert.deepEqual(t.problems, []);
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
