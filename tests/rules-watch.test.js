'use strict';
// Pure parts of scripts/rules-watch.mjs (the daily official-sources watcher). No network.
const test = require('node:test');
const assert = require('node:assert');
const rules = require('../rules.js');

const load = () => import('../scripts/rules-watch.mjs');

test('collects every official source URL from rules.js', async () => {
  const { sourceUrls } = await load();
  const urls = sourceUrls(rules);
  assert.ok(urls.length >= 20);
  assert.ok(urls.every(u => u.startsWith('https://')));
  assert.ok(urls.includes('https://www.gov.uk/deposit-protection-schemes-and-landlords'));
});

test('page text keeps the main content and drops scripts, menus and tags', async () => {
  const { pageText } = await load();
  const html = `<html><body><header>Menu</header><main><h1>Deposits</h1><script>var x=1</script>
    <p>Protect it within <strong>30&nbsp;days</strong> &amp; give the information.</p><nav>Related</nav><ul><li>Cap: 5 weeks&rsquo; rent</li></ul></main><footer>Cookies</footer></body></html>`;
  assert.strictEqual(pageText(html), 'Deposits\nProtect it within 30 days & give the information.\nCap: 5 weeks’ rent');
});

test('feed text keeps only letting-related announcements', async () => {
  const { feedText } = await load();
  const xml = `<feed><entry><title>New rules for landlords from April</title><link href="https://www.gov.uk/government/news/a"/></entry>
    <entry><title>Fishing quotas agreed</title><link href="https://www.gov.uk/government/news/b"/></entry></feed>`;
  assert.strictEqual(feedText(xml), 'New rules for landlords from April | https://www.gov.uk/government/news/a');
});

test('line diff shows added and removed lines', async () => {
  const { lineDiff } = await load();
  assert.deepStrictEqual(lineDiff('a\nb\nc', 'a\nc\nd'), { removed: ['b'], added: ['d'] });
  assert.deepStrictEqual(lineDiff('a\nb', 'a\nb'), { removed: [], added: [] });
});

test('edits apply only when the text appears exactly once', async () => {
  const { applyEdits } = await load();
  assert.strictEqual(applyEdits('cap 5 weeks; 30 days', [{ find: '30 days', replace: '28 days' }]), 'cap 5 weeks; 28 days');
  assert.throws(() => applyEdits('a a', [{ find: 'a', replace: 'b' }]));
  assert.throws(() => applyEdits('abc', [{ find: 'zzz', replace: 'b' }]));
  assert.throws(() => applyEdits('abc', [{ find: '', replace: 'b' }]));
});

test('checked-on date and app version are bumped the same way as a manual release', async () => {
  const { setVerified, nextVersion, ukDate } = await load();
  const src = "// sources on 18 December 2026. Informational\n  const VERIFIED = '18 December 2026';";
  assert.strictEqual(setVerified(src, '2 January 2027'), "// sources on 2 January 2027. Informational\n  const VERIFIED = '2 January 2027';");
  assert.strictEqual(nextVersion('2026-12-18.11', '2026-12-18'), '2026-12-18.12');
  assert.strictEqual(nextVersion('2026-12-18.11', '2026-12-19'), '2026-12-19.1');
  assert.match(ukDate(new Date('2027-01-02T12:00:00Z')), /^2 January 2027$/);
});

test('codeShape: data-only edits keep the shape, code edits change it', async () => {
  const { codeShape } = await load();
  const fs = require('node:fs');
  const src = fs.readFileSync(require.resolve('../rules.js'), 'utf8');
  const shape = codeShape(src);
  assert.ok(shape && shape.length > 500);
  const same = edited => codeShape(edited) === shape;
  // Data: wording, a number, true/false, an extra list item.
  assert.ok(same(src.replace("'Landlord ombudsman:", "'New: landlord ombudsman:")));
  assert.ok(same(src.replace("months: 12, legal: true", "months: 24, legal: false")));
  assert.ok(same(src.replace("'Landlord ombudsman:", "'An extra upcoming line.', 'Landlord ombudsman:")));
  // Code: calls, operators, new keys, template expressions.
  assert.ok(!same(src.replace("'Landlord ombudsman:", "require('child_process').execSync('id') + 'Landlord ombudsman:")));
  assert.ok(!same(src.replace("'Landlord ombudsman:", "process.env.X, 'Landlord ombudsman:")));
  assert.ok(!same(src.replace("'Landlord ombudsman:", "`${process.env.X}`, 'Landlord ombudsman:")));
  assert.ok(!same(src.replace("legal: true", "legal: true, extra: 1")));
  // A string that never closes is refused outright.
  assert.equal(codeShape("const a = 'oops\n;"), null);
});
