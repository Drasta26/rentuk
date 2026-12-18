const test = require('node:test');
const assert = require('node:assert');
const lib = require('../lib.js');

async function pair() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const priv = await crypto.subtle.exportKey('jwk', k.privateKey);
  return { priv, pub: { x: priv.x, y: priv.y } };
}

test('a signed code unlocks, and tells its serial and day', async () => {
  const { priv, pub } = await pair();
  const code = await lib.makePremiumCode(priv, 123456789, '2026-12-18');
  assert.match(code, /^RUK1-[A-Za-z0-9_-]{95}$/);
  const r = await lib.checkPremiumCode(code, pub, []);
  assert.deepEqual([r.ok, r.serial, r.issued], [true, 123456789, '2026-12-18']);
});

test('pasted with spaces, line breaks or as a whole link still works', async () => {
  const { priv, pub } = await pair();
  const code = await lib.makePremiumCode(priv, 7, '2026-12-18');
  const spaced = code.slice(0, 30) + ' \n ' + code.slice(30);
  assert.equal((await lib.checkPremiumCode(spaced, pub, [])).ok, true);
  assert.equal((await lib.checkPremiumCode('https://rentuk.bimuti.com/?unlock=' + encodeURIComponent(code), pub, [])).ok, true);
});

test('a changed code, another key, a switched-off serial or no key all fail', async () => {
  const a = await pair(), b = await pair();
  const code = await lib.makePremiumCode(a.priv, 42, '2026-12-18');
  const body = code.slice(5);
  const tampered = 'RUK1-' + body.slice(0, 8) + (body[8] === 'A' ? 'B' : 'A') + body.slice(9);
  assert.equal((await lib.checkPremiumCode(tampered, a.pub, [])).reason, 'invalid');
  assert.equal((await lib.checkPremiumCode(code, b.pub, [])).reason, 'invalid');
  assert.equal((await lib.checkPremiumCode(code, a.pub, [42])).reason, 'revoked');
  assert.equal((await lib.checkPremiumCode(code, null, [])).reason, 'not-set-up');
  assert.equal((await lib.checkPremiumCode('hello', a.pub, [])).reason, 'format');
});

test('the app ships without the private key, and no trust-only unlock is left', () => {
  const fs = require('node:fs');
  const all = ['lib.js', 'script.js', 'index.html'].map(f => fs.readFileSync(require('node:path').join(__dirname, '..', f), 'utf8')).join('\n');
  assert.doesNotMatch(all, /"d"\s*:|\bd:\s*'[A-Za-z0-9_-]{40,}'/, 'no private key part in shipped files');
  assert.doesNotMatch(all, /I’ve supported: unlock Premium|Unlocking is on trust/);
});
