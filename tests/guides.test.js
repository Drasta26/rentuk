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
    // No code runs on the guide pages: the only script tag allowed is structured data (JSON, never executed).
    const scripts = html.match(/<script\b[^>]*>/gi) || [];
    assert.ok(scripts.every(t => t === '<script type="application/ld+json">'), `${file}: only JSON-LD`);
    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
    assert.ok(/<title>[^<]{20,65}<\/title>/.test(html), `${file}: title length`);
    const desc = html.match(/<meta name="description" content="([^"]*)">/)[1];
    assert.ok(desc.length >= 70 && desc.length <= 170, `${file}: description length ${desc.length}`);
    assert.ok(html.includes('<meta property="og:url"') && html.includes('twitter:card'), `${file}: share tags`);
    assert.ok(!/\bcompliant\b/i.test(html), `${file}: wording rule`);
    assert.ok(sitemap.includes(`guides/${file === 'index.html' ? '' : file}</loc>`), `${file} in sitemap`);
  }
  assert.ok(build()['england.html'].includes(NATION_RULES.england.items[0].detail.slice(0, 40)));
});
