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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
let release = ''; // set by the update test: serve the same app under a newer version number
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const file = path === '/' || path === '\\' ? 'index.html' : path;
    let body = await readFile(join(ROOT, file));
    if (release && /(sw\.js|index\.html)$/.test(file)) body = String(body).replace(/\d{4}-\d\d-\d\d\.\d+/g, release);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/html' }).end(body);
  } catch (e) { res.writeHead(404).end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});
let failed = false;
// SHARD=2/4 runs every fourth step starting at the second, so four copies side by side cover them all.
const [shard, shards] = (process.env.SHARD || '1/1').split('/').map(Number);
let stepNo = 0;
const step = async (name, fn) => { if (process.env.ONLY && !name.includes(process.env.ONLY)) return; if (stepNo++ % shards !== shard - 1) return;
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed = true; console.log('FAIL ' + name + '\n     ' + String(e.stack).split('\n').slice(0,6).join(' / ')); }
};

async function open(path, size = { width: 390, height: 844 }, init = null, ctxIn = null) {
  const ctx = ctxIn || await browser.newContext({ viewport: size || { width: 390, height: 844 }, locale: 'en-GB', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  if (init) await page.addInitScript(init);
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

// Automatic backup (Chrome/Edge on computers). The real file picker needs a person, so the test hands the app a real
// file handle from the browser's private file system instead; everything else (IndexedDB, writing, reload) is real.
const fakePicker = () => {
  window.showSaveFilePicker = async () => (await navigator.storage.getDirectory()).getFileHandle('RentUK auto-backup.json', { create: true });
};
const readAutoFile = page => page.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle('RentUK auto-backup.json')).getFile()).text());
const openYourData = async page => { await page.click('.menu-btn'); await page.click('[data-go="data"]'); await page.waitForTimeout(300); };

await step('auto-backup: hidden where the browser has no file picker', async () => {
  const t = await open('index.html?setup', { width: 390, height: 844 }, () => { delete window.showSaveFilePicker; });
  await t.page.fill('#wz-name', 'Test house');
  for (let i = 0; i < 4; i++) await t.page.click('.wizard-next');
  await t.page.waitForTimeout(800);
  await t.page.goto(base + 'index.html');
  await t.page.waitForTimeout(800);
  await openYourData(t.page);
  assert.equal(await t.page.locator('#g-auto').count(), 0);
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

for (const size of [{ width: 1280, height: 800 }, { width: 320, height: 568 }]) {
  await step(`auto-backup: turn on, writes after each save, survives reload, turn off (${size.width}x${size.height})`, async () => {
    const t = await open('index.html?setup', size, fakePicker);
    await t.page.fill('#wz-name', 'Test house');
    for (let i = 0; i < 4; i++) await t.page.click('.wizard-next');
    await t.page.waitForTimeout(800);
    await t.page.goto(base + 'index.html');
    await t.page.waitForTimeout(800);
    await openYourData(t.page);
    await t.page.click('#g-auto');
    await t.page.waitForTimeout(800);
    const first = JSON.parse(await readAutoFile(t.page));
    assert.equal(first.properties[0].name, 'Test house');
    assert.match(await t.page.locator('#g-auto-status').innerText(), /^Auto-backup on: RentUK auto-backup\.json, last saved .+\. Documents aren’t included\.$/);
    const sheetFits = await t.page.evaluate(() => { const s = document.getElementById('sheet'); return !s || s.getBoundingClientRect().bottom <= innerHeight + 1; });
    assert.ok(sheetFits, 'Your data sheet fits on screen');
    if (size.width === 320) await t.page.screenshot({ path: '/tmp/auto-320.png' });
    // A change saved anywhere is written to the file about 2 seconds later.
    await t.page.click('.sheet-close');
    await t.page.waitForTimeout(400);
    await tab(t.page, 'Property');
    await t.page.click('[data-action="edit-property"]');
    await t.page.fill('#p-name', 'Renamed');
    await t.page.click('#p-save');
    await t.page.waitForTimeout(2600);
    assert.equal(JSON.parse(await readAutoFile(t.page)).properties[0].name, 'Renamed');
    await t.page.reload(); await t.page.waitForTimeout(1500);
    assert.equal(await t.page.locator('#auto-resume').count(), 0, 'permission still granted, so no resume bar');
    assert.equal(await t.page.locator('#backup-nudge').count(), 0, 'no backup reminder while auto-backup works');
    await openYourData(t.page);
    assert.match(await t.page.locator('#g-auto-status').innerText(), /Auto-backup on/);
    // Delete all must never overwrite the backup file with an empty app.
    if (size.width === 1280) {
      await t.page.click('#delete-all-btn');
      await t.page.fill('#delete-confirm-input', 'DELETE');
      await t.page.click('#delete-go');
      await t.page.waitForTimeout(3000);
      assert.equal(JSON.parse(await readAutoFile(t.page)).properties[0].name, 'Renamed', 'backup file kept after Delete all');
      const kept = await t.page.evaluate(() => window.RentUKFiles.get('setting:auto-backup'));
      assert.equal(kept, undefined, 'Delete all also forgets the auto-backup file');
      assert.deepEqual(t.problems, []);
      await t.ctx.close();
      return;
    }
    await t.page.click('#g-auto-off');
    await t.page.waitForTimeout(300);
    assert.equal(await t.page.locator('#g-auto').count(), 1, 'turned off: the turn-on button is back');
    assert.deepEqual(t.problems, []);
    assert.deepEqual(t.outside, []);
    await t.ctx.close();
  });
}

await step('auto-backup: needs permission again after a restart, so one bar asks once, and a tap resumes', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB', serviceWorkers: 'block' });
  const t = await open('index.html?setup', null, fakePicker, ctx);
  await t.page.fill('#wz-name', 'Test house');
  for (let i = 0; i < 4; i++) await t.page.click('.wizard-next');
  await t.page.waitForTimeout(800);
  await t.page.goto(base + 'index.html'); await t.page.waitForTimeout(800);
  await openYourData(t.page);
  await t.page.click('#g-auto');
  await t.page.waitForTimeout(800);
  await t.page.close();
  // Same browser profile, new page: the browser now says "prompt" until the user taps.
  const lapsed = () => {
    const proto = FileSystemHandle.prototype;
    let granted = false;
    proto.queryPermission = async () => granted ? 'granted' : 'prompt';
    proto.requestPermission = async () => { granted = true; return 'granted'; };
  };
  const u = await open('index.html', null, lapsed, ctx);
  await u.page.waitForTimeout(1500);
  assert.equal(await u.page.locator('#auto-resume').count(), 1, 'one resume bar');
  assert.equal(await u.page.locator('#backup-nudge').count(), 0, 'not two bars at once');
  await u.page.click('#auto-resume .pwa-close');
  await openYourData(u.page);
  assert.match(await u.page.locator('#g-auto-status').innerText(), /^Auto-backup paused/);
  await u.page.click('.sheet-close');
  await u.page.waitForTimeout(3000);
  assert.equal(await u.page.locator('#auto-resume').count(), 0, 'never asks twice in one session');
  await openYourData(u.page);
  await u.page.click('#g-auto-resume');
  await u.page.waitForTimeout(800);
  await openYourData(u.page);
  assert.match(await u.page.locator('#g-auto-status').innerText(), /^Auto-backup on/);
  assert.deepEqual(u.problems, []);
  assert.deepEqual(u.outside, []);
  await ctx.close();
});

// Seeds one property (plus whatever a test needs) before the app starts, and only once so reloads keep later changes.
const seed = data => `if (!localStorage.getItem('properties')) for (const [k, v] of Object.entries(${JSON.stringify(data)})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));`;
// Taps Next to the end of a list and returns every row title in the order shown.
async function walkList(page, key, titles) {
  const seen = [];
  for (let i = 0; i < 60; i++) {
    seen.push(...await page.locator(titles).allInnerTexts());
    const next = page.locator(`[data-page="${key}"][data-dir="1"]`);
    if (!await next.count() || await next.isDisabled()) return seen;
    await next.click();
  }
  throw new Error('Next never reached the end of ' + key);
}

for (const size of [{ width: 390, height: 844 }, { width: 393, height: 660 }, { width: 320, height: 568 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }]) {
  await step(`Next reaches every row exactly once (${size.width}x${size.height})`, async () => {
    const rows = [...Array(30)].map((_, i) => i);
    const day = i => new Date(Date.UTC(2026, 11, 17 - i * 7)).toISOString().slice(0, 10);
    for (const nation of ['england', 'wales', 'scotland', 'ni']) {
      const t = await open('index.html', size, seed({
        rentukLastBackup: String(Date.parse('2026-12-18')), // no backup reminder bar over the list
        properties: [{ id: 'p1', name: 'Test house', nation, tenant: { name: 'Jo', rentAmount: '900', rentFrom: '2026-05-01' }, compliance: { gas: '2026-01-05' } }],
        payments: rows.map(i => ({ id: 'pay' + i, propertyId: 'p1', date: day(i), amount: 100, note: 'payment ' + i })),
        expenses: rows.map(i => ({ id: 'x' + i, propertyId: 'p1', date: day(i), amount: 10, description: 'cost ' + i, category: 'repairs' }))
      }));
      await tab(t.page, 'Checks');
      const labels = await t.page.evaluate(n => window.RentUKLib.NATION_ITEMS(n).map(i => i.label), nation);
      const seen = (await walkList(t.page, 'checks', '#main .check-row strong')).map(x => x.replace(/ good practice$/i, ''));
      assert.deepEqual(seen, labels, nation + ' checks');
      if (nation === 'england') {
        await tab(t.page, 'Money');
        assert.deepEqual(await walkList(t.page, 'payments', '#main .list .row small'), rows.map(i => 'payment ' + i));
        await t.page.click('[data-money="expenses"]');
        assert.deepEqual(await walkList(t.page, 'expenses', '#main .list .row strong'), rows.map(i => 'cost ' + i));
      }
      assert.deepEqual(t.problems, []);
      await t.ctx.close();
    }
  });
}

// The backup reminder (or any bar) must never cover the + button or Next; closing it gives the space back.
for (const size of [{ width: 390, height: 844 }, { width: 393, height: 660 }, { width: 320, height: 568 }]) {
  await step(`the backup bar leaves + and Next clear (${size.width}x${size.height})`, async () => {
    const rows = [...Array(30)].map((_, i) => i);
    const t = await open('index.html', size, seed({
      properties: [{ id: 'p1', name: 'Test house', nation: 'england', tenant: { name: 'Jo', rentAmount: '900', rentFrom: '2026-05-01' }, compliance: {} }],
      expenses: rows.map(i => ({ id: 'x' + i, propertyId: 'p1', date: '2026-12-01', amount: 10, description: 'cost ' + i, category: 'repairs' }))
    }));
    const bar = t.page.locator('#backup-nudge');
    await bar.waitFor();
    await tab(t.page, 'Money');
    await t.page.click('[data-money="expenses"]');
    await t.page.waitForTimeout(400); // the lists re-fit to the new space
    const box = async sel => t.page.locator(sel).boundingBox();
    const top = (await bar.boundingBox()).y, fab = await box('.fab'), next = await box('[data-page="expenses"][data-dir="1"]');
    assert.ok(fab.y + fab.height <= top, '+ is above the bar');
    assert.ok(next.y + next.height <= fab.y, 'Next is above +');
    if (process.env.SHOTS) await t.page.screenshot({ path: join(process.env.SHOTS, `${size.width}-bar.png`) });
    assert.deepEqual(await walkList(t.page, 'expenses', '#main .list .row strong'), rows.map(i => 'cost ' + i));
    await t.page.click('.fab');
    await t.page.locator('.sheet').waitFor();
    await t.page.click('.sheet-close');
    await t.page.click('#backup-nudge .pwa-close');
    await t.page.waitForTimeout(400);
    assert.ok((await box('.fab')).y > fab.y, '+ drops back once the bar is closed');
    assert.deepEqual(t.problems, []);
    await t.ctx.close();
  });
}

await step('setup refuses a last check in the future and says why', async () => {
  const t = await open('index.html?setup', { width: 320, height: 568 });
  await t.page.fill('#wz-name', 'Test house');
  await t.page.click('.wizard-next');
  await t.page.fill('#wz-gas', '2028-03-01');
  await t.page.click('.wizard-next');
  assert.match(await t.page.locator('.wizard .sheet-error').innerText(), /in the future/);
  assert.ok(await t.page.locator('#wz-gas').isVisible(), 'still on the same step');
  if (process.env.SHOTS) await t.page.screenshot({ path: join(process.env.SHOTS, 'wizard-future.png') });
  await t.page.fill('#wz-gas', '2026-03-01');
  await t.page.click('.wizard-next');
  await t.page.locator('.yn').first().waitFor();
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('an electrical check can carry a sooner next test, and clearing the check clears it', async () => {
  const t = await open('index.html', undefined, seed({ rentukLastBackup: String(Date.parse('2026-12-18')),
    properties: [{ id: 'p1', name: 'Test house', nation: 'england', compliance: { eicr: '2025-03-03' } }] }));
  const saved = () => t.page.evaluate(() => JSON.parse(localStorage.getItem('properties'))[0].compliance);
  const row = t.page.locator('#main .check-row').filter({ hasText: 'Electrical' }).first();
  await tab(t.page, 'Checks');
  await row.click();
  await t.page.fill('#c-next', '2025-01-01');
  await t.page.click('.sheet .btn-primary, .sheet [type="submit"], .sheet #c-save');
  assert.match(await t.page.locator('.sheet .sheet-error').innerText(), /after the last one/);
  await t.page.fill('#c-next', '2027-01-20');
  if (process.env.SHOTS) await t.page.screenshot({ path: join(process.env.SHOTS, 'eicr.png') });
  await t.page.click('.sheet .btn-primary, .sheet [type="submit"], .sheet #c-save');
  assert.equal((await saved()).eicrNext, '2027-01-20');
  assert.match(await row.innerText(), /20 Jan(uary)? 2027|Expiring soon/i);
  await row.click();
  await t.page.fill('#c-date', '2026-12-01');
  await t.page.locator('#c-date').dispatchEvent('change');
  assert.equal(await t.page.inputValue('#c-next'), '', 'a new check does not keep the old next date');
  await t.page.click('.sheet-close');
  await row.click();
  await t.page.click('#c-clear');
  assert.deepEqual(await saved(), {});
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

const leaving = { id: 'p1', name: 'Test house', nation: 'england',
  tenant: { name: 'Old Tenant', leaseStart: '2026-04-06', rentAmount: '1000', rentFrom: '2026-04-06', rentDueDay: 6 },
  compliance: { gas: '2026-09-01', deposit: true, alarms: true, rightToRent: true, rraInfo: true, legionella: true } };

await step('ending a tenancy clears per-tenant checks and keeps the rent owed and the tax estimate', async () => {
  const t = await open('index.html', null, seed({ properties: [leaving], payments: [{ id: 'a', propertyId: 'p1', date: '2026-04-06', amount: 1000, note: '' }] }));
  await tab(t.page, 'Property');
  await t.page.click('[data-action="contact"]');
  await t.page.click('#t-edit');
  await t.page.click('#t-end-tenancy');
  await t.page.fill('#e-date', '2026-12-01');
  await t.page.click('#e-yes');
  const p = await t.page.evaluate(() => JSON.parse(localStorage.getItem('properties'))[0]);
  assert.deepEqual(p.compliance, { gas: '2026-09-01', legionella: true });
  await tab(t.page, 'Money');
  await t.page.click('[data-money="tax"]');
  assert.doesNotMatch(await t.page.locator('.stats').innerText(), /£0\b/);
  await tab(t.page, 'Home');
  const card = t.page.locator('.hero-task');
  assert.match(await card.innerText(), /Former tenant owes £7,000\.00/);
  await card.click();
  await t.page.click('[data-paid="0"]');
  await t.page.fill('#pay-amount', '2500');
  await t.page.click('#pay-save');
  assert.match(await t.page.locator('#main').innerText(), /Former tenants owe £4,500\.00/);
  await t.page.click('[data-action="past-rent"]');
  await t.page.click('[data-settle="0"]');
  assert.doesNotMatch(await t.page.locator('#main').innerText(), /Former tenants owe/);
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('a sold property stops asking for checks but stays in the tax figures, and can be let again', async () => {
  const t = await open('index.html', null, seed({
    properties: [leaving, { id: 'p2', name: 'Other house', nation: 'england', tenant: null, compliance: {} }],
    payments: [{ id: 'a', propertyId: 'p1', date: '2026-05-06', amount: 9000, note: '' }] }));
  await tab(t.page, 'Property');
  await t.page.click('[data-action="edit-property"]');
  await t.page.click('#p-ended');
  await t.page.click('#le-yes');
  assert.doesNotMatch(await t.page.locator('#main').innerText(), /Test house/);
  await tab(t.page, 'Money');
  await t.page.click('[data-money="tax"]');
  assert.match(await t.page.locator('#main').innerText(), /Received so far: £9,000\.00/);
  await t.page.click('[data-action="tax-summary"]');
  assert.match(await t.page.locator('.pv-doc').innerText(), /Test house/);
  await t.page.click('#pv-back');
  await t.page.click('.prop-chip');
  assert.match(await t.page.locator('.sheet').innerText(), /No longer let/);
  await t.page.click('.pick[data-id="p1"]');
  await tab(t.page, 'Property');
  await t.page.click('[data-action="edit-property"]');
  await t.page.click('#p-ended');
  assert.equal(await t.page.evaluate(() => JSON.parse(localStorage.getItem('properties'))[0].letEnded), undefined);
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('a new phone can restore a backup from the first screen, and the demo cannot pretend to', async () => {
  const t = await open('index.html');
  const [chooser] = await Promise.all([t.page.waitForEvent('filechooser'), t.page.click('[data-action="restore"]')]);
  await chooser.setFiles({ name: 'RentUK backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ properties: [leaving], expenses: [], payments: [] })) });
  await t.page.click('#imp-yes');
  await t.page.waitForTimeout(200);
  await t.page.reload();
  await t.page.waitForTimeout(400);
  assert.match(await t.page.locator('.prop-chip').innerText(), /Test house/);
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
  const d = await open('index.html?demo');
  await d.page.click('.menu-btn');
  await d.page.click('[data-go="data"]');
  assert.equal(await d.page.locator('#g-import').count(), 0);
  assert.match(await d.page.locator('.sheet').innerText(), /Leave the demo to restore/);
  await d.ctx.close();
});

await step('a new release shows the Update button, never over a form or the chat, and loads by itself next time', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', e => problems.push(String(e)));
  const version = () => page.evaluate(() => window.RentUKPwa.version);
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const bar = page.locator('#pwa-update');
  await page.addInitScript(p => { if (!localStorage.properties) { localStorage.properties = JSON.stringify([p]); localStorage.rentukLastBackup = String(Date.now()); } }, leaving);
  await page.goto(base);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.waitForTimeout(300);
  assert.equal(await bar.count(), 0, 'no bar on first install');

  // Released while the chat is open: no bar over it and no reload; it shows once the chat is closed.
  await tab(page, 'Ask');
  await page.fill('#c-q', 'half a question');
  release = '2099-01-01.1';
  await comeBack();
  await page.waitForFunction(async () => (await caches.keys()).filter(k => k !== 'rentuk-reader-1').join() === 'rentuk-2099-01-01.1');
  await page.waitForTimeout(500);
  assert.equal(await page.inputValue('#c-q'), 'half a question');
  assert.equal(await bar.count(), 0);
  await page.click('#c-back');
  await bar.waitFor();
  await Promise.all([page.waitForEvent('load'), bar.getByText('Update', { exact: true }).click()]);
  assert.equal(await version(), release);
  await page.waitForTimeout(300);
  assert.equal(await bar.count(), 0);

  // Dismissed: loads by itself on the next return.
  release = '2099-01-01.2';
  await comeBack();
  await bar.waitFor();
  await bar.locator('.pwa-close').click();
  await Promise.all([page.waitForEvent('load'), comeBack()]);
  assert.equal(await version(), release);

  // Menu: check by hand.
  const about = async () => { await page.click('.menu-btn'); await page.click('[data-go="about"]'); await page.click('#a-update'); };
  await about();
  await page.getByText('You have the latest version.').waitFor();
  release = '2099-01-01.3';
  await page.click('#a-update');
  await page.getByText('Update now').waitFor();
  await Promise.all([page.waitForEvent('load'), page.click('#a-update')]);
  assert.equal(await version(), release);
  await ctx.setOffline(true);
  await about();
  await page.getByText('Could not check.').waitFor();
  await ctx.close();
  release = '';
  assert.deepEqual(problems, []);
});

// ---- Uploads fill in the records. The files are made up; the real PDF and photo readers run. ----
const sample = n => join(ROOT, 'tests/e2e/files', n);
const house = (over = {}) => `if (!localStorage.getItem('properties')) { localStorage.setItem('properties', JSON.stringify([${JSON.stringify({ id: 'p1', name: 'Oak Lane', address: '2 Example Lane', nation: 'england',
  tenant: { name: 'Alex Sample', rentAmount: '1450', rentDueDay: 1, rentFrom: '2026-11-01', leaseStart: '2026-11-01' }, compliance: {}, ...over })}])); localStorage.setItem('currentPropertyId', 'p1'); localStorage.setItem('rentukLastBackup', String(new Date('2026-12-18T09:00:00').getTime())); }`;
const kept = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k)) || [], key);
async function upload(page, file, from = 'docs') {
  if (from === 'cost') { await tab(page, 'Money'); await page.click('[data-money="expenses"]'); await page.click('[data-action="add-expense"]'); await page.click('#x-doc'); }
  else if (from === 'rent') { await tab(page, 'Money'); await page.click('[data-money="rent"]'); await page.click('[data-action="add-payment"]'); await page.click('#pay-doc'); }
  else { await tab(page, 'Property'); await page.click('[data-action="docs"]'); await page.locator('[data-action="add-doc"]').first().click(); }
  await page.setInputFiles('#dc-file', sample(file));
  await page.locator('#dc-form').waitFor({ timeout: 60000 });
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${page.viewportSize().width}-${file}-${from}.png`) });
}
const sheetFits = page => page.evaluate(() => { const s = document.querySelector('.sheet'); return s.scrollWidth <= s.clientWidth; });

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) await step(`uploads: a PDF invoice goes to Costs and Documents, once (${size.width}x${size.height})`, async () => {
  const t = await open('index.html', size, house());
  await upload(t.page, 'invoice.pdf');
  assert.ok(await sheetFits(t.page), 'nothing is cut off at the side');
  assert.equal((await kept(t.page, 'expenses')).length, 0, 'nothing is saved before the landlord confirms');
  await t.page.click('#dc-save');
  await t.page.getByText('Example Heating Ltd').first().waitFor();
  const [cost] = await kept(t.page, 'expenses'), [doc] = await kept(t.page, 'documents');
  assert.deepEqual([cost.amount, cost.date, cost.category, cost.propertyId, cost.docId], [183, '2026-12-03', 'repairs', 'p1', doc.id]);
  assert.equal(doc.type, 'invoice');
  await t.page.click('[data-action="expense"]');
  await t.page.click('#rec-doc');
  assert.ok(await t.page.locator('#do-open').isVisible(), 'the cost opens its document');
  await t.page.click('.sheet-close');
  // The same invoice again: the box is off, so it is filed but not counted twice.
  await upload(t.page, 'invoice.pdf', 'cost');
  assert.match(await t.page.locator('#dc-note').innerText(), /already in your costs/);
  assert.equal(await t.page.locator('#dc-add').isChecked(), false);
  await t.page.click('#dc-save');
  await t.page.locator('[data-action="doc"]').nth(1).waitFor();
  assert.equal((await kept(t.page, 'expenses')).length, 1);
  assert.deepEqual(t.problems, []); assert.deepEqual(t.outside, []);
  await t.ctx.close();
});

await step('uploads: a photo of a rent payment is recorded as rent received', async () => {
  const t = await open('index.html', null, house());
  await upload(t.page, 'rent.png', 'rent');
  await t.page.click('#dc-save');
  await t.page.locator('[data-action="payment"]').first().waitFor();
  const [pay] = await kept(t.page, 'payments');
  assert.deepEqual([pay.amount, pay.date, pay.propertyId], [1450, '2026-12-02', 'p1']);
  assert.equal((await kept(t.page, 'expenses')).length, 0);
  assert.deepEqual(t.problems, []); assert.deepEqual(t.outside, []);
  await t.ctx.close();
});

for (const file of ['till-receipt.jpg', 'scan.pdf']) await step(`uploads: a photographed or scanned till receipt is read (${file})`, async () => {
  const t = await open('index.html', null, house());
  await upload(t.page, file);
  assert.deepEqual([await t.page.inputValue('#dc-type'), await t.page.inputValue('#dc-amount'), await t.page.inputValue('#dc-date')], ['invoice', '26.73', '2026-11-14']);
  assert.deepEqual(t.problems, []); assert.deepEqual(t.outside, []);
  await t.ctx.close();
});

await step('uploads: a gas certificate updates the check, but never replaces a newer one', async () => {
  const t = await open('index.html', null, house());
  await upload(t.page, 'gas.pdf');
  await t.page.click('#dc-save');
  await t.page.waitForTimeout(300);
  assert.equal((await kept(t.page, 'properties'))[0].compliance.gas, '2026-12-01');
  await t.ctx.close();
  const n = await open('index.html', null, house({ compliance: { gas: '2026-12-10' } }));
  await upload(n.page, 'gas.pdf');
  assert.match(await n.page.locator('#dc-note').innerText(), /newer check/);
  await n.page.click('#dc-save');
  await n.page.locator('[data-action="doc"]').first().waitFor();
  assert.equal((await kept(n.page, 'properties'))[0].compliance.gas, '2026-12-10');
  assert.deepEqual([...t.problems, ...n.problems], []);
  await n.ctx.close();
});

await step('uploads: an invoice for an open repair finishes it with one cost, not two', async () => {
  const t = await open('index.html', null, house() + `localStorage.setItem('issues', JSON.stringify([{ id: 'iss_1', propertyId: 'p1', title: 'Boiler not heating', detail: '', priority: 'urgent', status: 'booked', contractor: '', quote: null, cost: null, reported: '2026-12-01', doneOn: '' }]));`);
  await upload(t.page, 'invoice.pdf');
  await t.page.selectOption('#dc-issue', 'iss_1');
  await t.page.click('#dc-save');
  await t.page.waitForTimeout(300);
  const costs = await kept(t.page, 'expenses'), [issue] = await kept(t.page, 'issues');
  assert.equal(costs.length, 1); assert.equal(costs[0].issueId, 'iss_1'); assert.ok(costs[0].docId);
  assert.deepEqual([issue.status, issue.cost, issue.doneOn], ['done', 183, '2026-12-03']);
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('uploads: if the reader cannot load, the form still works by hand', async () => {
  const t = await open('index.html', null, house());
  await t.page.route('**/reader/**', r => r.abort());
  await upload(t.page, 'invoice.pdf');
  assert.match(await t.page.locator('#dc-status').innerText(), /couldn’t read/);
  await t.page.click('#dc-save');
  assert.match(await t.page.locator('.sheet-error').innerText(), /Add the amount and the date/);
  await t.page.fill('#dc-amount', '12.50'); await t.page.fill('#dc-date', '2026-12-01'); await t.page.fill('#dc-desc', 'Light bulbs');
  await t.page.click('#dc-save');
  await t.page.getByText('Light bulbs').first().waitFor();
  assert.equal((await kept(t.page, 'expenses'))[0].amount, 12.5);
  await t.ctx.close();
});

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  await step(`rent increase helper: earliest date, two reminders, no second set (${size.width}x${size.height})`, async () => {
    const t = await open('index.html', size, house());
    const start = async () => { await tab(t.page, 'Money'); await t.page.click('[data-money="rent"]'); await t.page.click('[data-action="raise-rent"]'); };
    const out = () => t.page.locator('#rr-out').innerText();
    await start();
    // Tenancy began 1 November 2026, so the first year is what holds it back.
    assert.match(await out(), /Earliest start: 1\sNov\s2027/);
    assert.match(await out(), /first year/);
    assert.match(await out(), /by 1\sSept?\s2027/);
    await t.page.click('#rr-save');
    assert.match(await t.page.locator('.sheet-error').innerText(), /higher than the rent now/);
    await t.page.fill('#rr-start', '2024-06-20'); assert.equal(await t.page.inputValue('#rr-day'), '20'); await t.page.fill('#rr-new', '1500');
    assert.match(await out(), /Earliest start: 20\sFeb\s2027/);
    assert.match(await out(), /£50(\.00)? a month more \(3\.4%\)/);
    assert.equal(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await t.page.click('#rr-save');
    assert.match(await t.page.locator('#sheet').innerText(), /Dates added[\s\S]*20\sDec\s2026[\s\S]*20\sFeb\s2027/);
    await t.page.click('#rr-done');
    await start();
    await t.page.fill('#rr-start', '2024-06-20'); await t.page.fill('#rr-new', '1525');
    await t.page.click('#rr-save');
    assert.deepEqual((await kept(t.page, 'aobReminders')).map(x => [x.name, x.dueDate, x.propertyId]), [
      ['Rent notice: last day to give Form 4A', '2026-12-20', 'p1'], ['New rent starts: £1,525.00 a month', '2027-02-20', 'p1']]);
    assert.equal(String((await kept(t.page, 'properties'))[0].tenant.rentAmount), '1450', 'the recorded rent is untouched');
    assert.deepEqual(t.problems, []); assert.deepEqual(t.outside, []);
    await t.ctx.close();
  });
}

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  await step(`edit rent amount: works with no tenant name, and the date can be corrected (${size.width}x${size.height})`, async () => {
    const t = await open('index.html', size, house({ tenant: { name: '', contact: '', leaseStart: '', leaseEnd: '', rentAmount: '900', rentDueDay: 1, rentFrom: '2026-10-01' } }));
    const start = async () => { await tab(t.page, 'Money'); await t.page.click('[data-money="rent"]'); await t.page.click('[data-action="tenant-rent"]'); };
    const tenant = async () => (await kept(t.page, 'properties'))[0].tenant;
    await tab(t.page, 'Money'); await t.page.waitForTimeout(400);
    assert.equal(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.SHOTS) await t.page.screenshot({ path: join(process.env.SHOTS, `${size.width}-rent.png`) });
    await start();
    await t.page.waitForTimeout(400);
    if (process.env.SHOTS) await t.page.screenshot({ path: join(process.env.SHOTS, `${size.width}-edit-rent.png`) });
    assert.equal(await sheetFits(t.page), true);
    await t.page.fill('#t-rent', '950');
    await t.page.click('#t-save');
    assert.equal(Number((await tenant()).rentAmount), 950);
    assert.deepEqual((await tenant()).rentHistory, [{ from: '2026-10-01', amount: 900 }, { from: '2026-12-18', amount: 950 }]);
    await start();
    await t.page.fill('#t-change', '2026-12-01');
    await t.page.click('#t-save');
    assert.deepEqual((await tenant()).rentHistory, [{ from: '2026-10-01', amount: 900 }, { from: '2026-12-01', amount: 950 }]);
    assert.match(await t.page.locator('#main').innerText(), /£2,750/, 'two months at £900 and one at £950');
    // A payment already recorded can be corrected too.
    await t.page.click('[data-action="add-payment"]');
    assert.equal(Number(await t.page.inputValue('#pay-amount')), 950);
    await t.page.click('#pay-save');
    await t.page.locator('[data-action="payment"]').first().click();
    await t.page.fill('#pay-amount', '940');
    await t.page.click('#pay-save');
    assert.deepEqual((await kept(t.page, 'payments')).map(x => x.amount), [940]);
    assert.deepEqual(t.problems, []); assert.deepEqual(t.outside, []);
    await t.ctx.close();
  });
}

await step('rent increase helper: England only', async () => {
  const t = await open('index.html', null, house({ nation: 'wales' }));
  await tab(t.page, 'Money');
  await t.page.locator('[data-action="add-payment"]').waitFor();
  assert.equal(await t.page.locator('[data-action="raise-rent"]').count(), 0);
  await t.ctx.close();
});

// From the five-landlord test (22 Dec 2026): putting mistakes right after they are saved.
await step('deleting asks first, and Cancel goes back to the form', async () => {
  const t = await open('index.html', { width: 320, height: 568 }, seed({
    rentukLastBackup: String(Date.parse('2026-12-18')),
    properties: [{ id: 'p1', name: 'Test house', nation: 'england', tenant: { name: 'Jo', rentAmount: '900', rentFrom: '2026-12-01' }, compliance: {} }],
    payments: [{ id: 'a', propertyId: 'p1', date: '2026-12-01', amount: 900, note: '' }]
  }));
  await tab(t.page, 'Money');
  await t.page.click('[data-action="payment"]');
  await t.page.click('#pay-del');
  assert.match(await t.page.locator('#sheet').innerText(), /£900\.00 received on 1\sDec\s2026/);
  await t.page.click('#cd-no');
  assert.equal(await t.page.inputValue('#pay-amount'), '900');
  await t.page.click('#pay-del');
  await t.page.click('#cd-yes');
  assert.deepEqual(await kept(t.page, 'payments'), []);
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('a wrong rent is fixed for every month, and a wrong end of tenancy is undone', async () => {
  const t = await open('index.html', null, seed({
    rentukLastBackup: String(Date.parse('2026-12-18')),
    properties: [{ id: 'p1', name: 'Test house', nation: 'england', tenant: { name: 'Jo', rentAmount: '75', leaseStart: '2026-10-01', rentFrom: '2026-10-01' }, compliance: { alarms: true } }]
  }));
  await tab(t.page, 'Money');
  await t.page.click('[data-action="tenant-rent"]');
  await t.page.fill('#t-rent', '');
  await t.page.click('#t-save');
  assert.match(await t.page.locator('.sheet-error').innerText(), /Add the monthly rent/);
  await t.page.check('#t-fix');
  assert.equal(await t.page.locator('#t-change').isVisible(), false);
  await t.page.fill('#t-rent', '750');
  await t.page.click('#t-save');
  assert.match(await t.page.locator('#main').innerText(), /£2,250/, 'three months at £750');
  await t.page.click('[data-action="tenant-rent"]');
  await t.page.click('#t-end-tenancy');
  await t.page.fill('#e-date', '2026-09-01');
  await t.page.click('#e-yes');
  assert.match(await t.page.locator('.sheet-error').innerText(), /before the tenancy started/);
  await t.page.fill('#e-date', '2026-12-10');
  await t.page.click('#e-yes');
  assert.equal((await kept(t.page, 'properties'))[0].tenant, null);
  await tab(t.page, 'Property');
  await t.page.click('[data-action="tenant"]');
  await t.page.click('#t-undo');
  const [p] = await kept(t.page, 'properties');
  assert.equal(p.tenant.name, 'Jo'); assert.equal(p.tenant.endedOn, undefined); assert.deepEqual(p.compliance, { alarms: true });
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('correcting the tenancy start moves the due day and the tracking date with it', async () => {
  const t = await open('index.html', null, seed({
    rentukLastBackup: String(Date.parse('2026-12-18')),
    properties: [{ id: 'p1', name: 'Test house', nation: 'england', tenant: { name: 'Jo', rentAmount: '900', leaseStart: '2026-12-14', rentFrom: '2026-12-14', rentDueDay: 14 }, compliance: {} }]
  }));
  await tab(t.page, 'Money');
  await t.page.click('[data-action="tenant-rent"]');
  await t.page.click('[data-ttab="who"]');
  await t.page.fill('#t-start', '2026-12-10');
  await t.page.click('#t-save');
  const [{ tenant }] = await kept(t.page, 'properties');
  assert.deepEqual([tenant.leaseStart, tenant.rentFrom, tenant.rentDueDay], ['2026-12-10', '2026-12-10', 10]);
  await t.ctx.close();
});

await step('a cost can move to the right property, and a repair and its cost stay in step', async () => {
  const t = await open('index.html', null, seed({
    rentukLastBackup: String(Date.parse('2026-12-18')),
    properties: ['p1', 'p2'].map(id => ({ id, name: 'House ' + id, nation: 'england', tenant: null, compliance: {} })), currentPropertyId: 'p1',
    issues: [{ id: 'i1', propertyId: 'p1', title: 'Boiler', priority: 'soon', status: 'done', cost: 180, reported: '2026-12-01', doneOn: '2026-12-02' }],
    expenses: [{ id: 'x1', propertyId: 'p1', date: '2026-12-02', amount: 180, description: 'Boiler', category: 'repairs', issueId: 'i1' }, { id: 'x2', propertyId: 'p1', date: '2026-12-01', amount: 40, description: 'Paint', category: 'other' }]
  }));
  await tab(t.page, 'Money');
  await t.page.click('[data-money="expenses"]');
  await t.page.getByText('Boiler').click();
  await t.page.fill('#x-amount', '200');
  await t.page.click('#x-save');
  assert.equal((await kept(t.page, 'issues'))[0].cost, 200);
  await t.page.getByText('Paint').click();
  await t.page.fill('#x-date', '2062-12-01');
  await t.page.selectOption('#x-prop', 'p2');
  await t.page.click('#x-save');
  assert.match(await t.page.locator('.sheet-error').innerText(), /future/);
  await t.page.fill('#x-date', '2026-12-01');
  await t.page.click('#x-save');
  assert.equal((await kept(t.page, 'expenses'))[1].propertyId, 'p2');
  assert.equal(await t.page.locator('#prop-chip-name').innerText(), 'House p2');
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

await step('the phone Back button closes the form, then goes Home, then leaves', async () => {
  const t = await open('index.html', null, seed({
    rentukLastBackup: String(Date.parse('2026-12-18')),
    properties: [{ id: 'p1', name: 'Test house', nation: 'england', tenant: null, compliance: {} }]
  }));
  const back = async () => { await t.page.goBack(); await t.page.waitForTimeout(200); };
  await tab(t.page, 'Money');
  await t.page.click('[data-money="expenses"]');
  await t.page.click('[data-action="add-expense"]');
  await t.page.waitForTimeout(100);
  await back();
  assert.equal(await t.page.locator('#sheet').count(), 0);
  assert.ok(await t.page.locator('[data-money="expenses"].on').isVisible(), 'still on Costs');
  await back();
  assert.ok(await t.page.locator('.hello').isVisible(), 'Home');
  assert.deepEqual(t.problems, []);
  await back();
  assert.doesNotMatch(t.page.url(), /index\.html/);
  await t.ctx.close();
});

await step('a repeating cost is entered once, fills in what is due, and can be changed, skipped and stopped', async () => {
  const t = await open('index.html', { width: 320, height: 568 }, seed({
    rentukLastBackup: String(Date.parse('2026-12-18')),
    properties: [{ id: 'p1', name: 'Test house', nation: 'england', tenant: null, compliance: {} }]
  }));
  const costs = () => kept(t.page, 'expenses');
  const openNewest = async () => { await t.page.locator('[data-action="expense"]').first().click(); };
  await tab(t.page, 'Money');
  await t.page.click('[data-money="expenses"]');
  await t.page.click('[data-action="add-expense"]');
  await t.page.fill('#x-desc', 'Mortgage interest');
  await t.page.fill('#x-amount', '412.50');
  await t.page.fill('#x-date', '2026-10-05');
  await t.page.selectOption('#x-repeat', 'monthly');
  assert.match(await t.page.locator('#x-next').innerText(), /Adds 2 more up to today\. Next one: 5\sJan\s2027/);
  await t.page.click('#x-save');
  assert.deepEqual((await costs()).map(e => e.date), ['2026-10-05', '2026-11-05', '2026-12-05']);
  assert.match(await t.page.locator('#main').innerText(), /repeats\smonthly/);
  // Paid two days early this month: the plan does not move, and the new amount is used next time.
  await openNewest();
  await t.page.fill('#x-date', '2026-12-03');
  await t.page.fill('#x-amount', '420');
  await t.page.click('#x-save');
  assert.equal((await costs()).length, 3);
  await t.page.clock.setFixedTime(new Date('2027-01-06T10:00:00'));
  await t.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await t.page.waitForTimeout(300);
  let list = await costs();
  assert.deepEqual([list.length, list[3].date, list[3].amount], [4, '2027-01-05', 420]);
  assert.match(await t.page.locator('#main').innerText(), /Added for you: 1 repeating cost\./);
  await openNewest();
  await t.page.click('#x-del');
  assert.match(await t.page.locator('.sheet').innerText(), /carries on from 5\sFeb\s2027/);
  await t.page.click('#cd-yes');
  await openNewest();
  await t.page.check('#x-all');
  await t.page.fill('#x-amount', '400');
  await t.page.selectOption('#x-repeat', '');
  await t.page.click('#x-save');
  list = await costs();
  assert.deepEqual([list.length, list.every(e => e.amount === 400), list.some(e => e.repeat)], [3, true, false]);
  assert.deepEqual(t.problems, []);
  await t.ctx.close();
});

// Layout check (22 Dec 2026): faults the owner saw by eye, at the size of an iPhone browser with its bars showing.
await step('forms open at the top with their buttons in view, and nothing is cut off at the side', async () => {
  for (const [width, height] of [[402, 688], [375, 553], [320, 568]]) {
    const t = await open('index.html?demo', { width, height });
    const at = `${width}x${height}`;
    const box = sel => t.page.locator(sel).first().boundingBox();
    const menu = await box('.topbar [data-action="menu"]');
    assert.ok(menu.x + menu.width <= width - 8, `${at}: the menu button is inside the screen`);
    const check = async (name, button) => {
      await t.page.waitForTimeout(400);
      assert.equal(await t.page.evaluate(() => document.querySelector('#sheet .sheet').scrollTop), 0, `${at}: ${name} opens at the top`);
      if (button) { const b = await box(button); assert.ok(b.y >= 0 && b.y + b.height <= height, `${at}: ${name} button is in view`); }
      const wide = await t.page.evaluate(() => { const s = document.querySelector('#sheet .sheet'); return s.scrollWidth - s.clientWidth; });
      assert.ok(wide <= 0, `${at}: ${name} fits the width`);
      await t.page.click('.sheet-close');
    };
    await tab(t.page, 'Checks');
    await t.page.locator('[data-action="check-info"]').first().click();
    await check('a check');
    await tab(t.page, 'Money');
    await t.page.click('[data-money="rent"]');
    await t.page.click('[data-action="raise-rent"]');
    await check('raise the rent', '#sheet .sheet-actions .btn:last-child');
    await t.page.click('[data-money="expenses"]');
    await t.page.locator('[data-action="expense"]').first().click();
    await check('a cost', '#x-save');
    await t.page.click('[data-money="tax"]');
    await t.page.click('[data-action="mtd-steps"]');
    await check('Making Tax Digital steps');
    await t.ctx.close();
  }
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
