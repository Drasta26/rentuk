// The public guide pages must say exactly what rules.js says.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('../scripts/make-guides.js');
const { VERIFIED, NATION_RULES } = require('../rules.js');

test('guide pages are up to date with rules.js (run: node scripts/make-guides.js)', () => {
  for (const [file, html] of Object.entries(build())) {
    assert.equal(fs.readFileSync(path.join(__dirname, '..', 'guides', file), 'utf8'), html, `guides/${file} is out of date`);
  }
});

test('guide pages carry the date, the not-legal-advice line, no scripts, and are in the sitemap', () => {
  const sitemap = fs.readFileSync(path.join(__dirname, '..', 'sitemap.xml'), 'utf8');
  for (const [file, html] of Object.entries(build())) {
    assert.ok(html.includes(VERIFIED), file);
    assert.ok(html.includes('not legal advice'), file);
    assert.ok(!/<script/i.test(html), file);
    assert.ok(!/\bcompliant\b/i.test(html), `${file}: wording rule`);
    assert.ok(sitemap.includes(`guides/${file === 'index.html' ? '' : file}</loc>`), `${file} in sitemap`);
  }
  assert.ok(build()['england.html'].includes(NATION_RULES.england.items[0].detail.slice(0, 40)));
});
