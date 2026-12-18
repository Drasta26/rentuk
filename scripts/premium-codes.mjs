#!/usr/bin/env node
// Make RentUK Premium codes on the owner's own computer.
//
//   node scripts/premium-codes.mjs init        once: makes the key pair and writes the public half into lib.js
//   node scripts/premium-codes.mjs make [n]     makes n codes (default 1) and prints each with its unlock link
//
// The private key is kept OUTSIDE this repository, in ~/.rentuk/premium-private-key.json. Never commit it, share it
// or paste it anywhere: anyone with it can make codes. If it is lost, run init again (old codes stop working after
// the next release). A list of issued serial numbers and dates (no names or emails) is kept in ~/.rentuk/premium-codes.csv
// so a leaked code can be switched off by adding its serial to PREMIUM_REVOKED in lib.js.

import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const lib = require(join(repo, 'lib.js'));
const dir = join(homedir(), '.rentuk');
const keyFile = join(dir, 'premium-private-key.json');
const logFile = join(dir, 'premium-codes.csv');
const site = 'https://rentuk.bimuti.com/';

const [cmd, arg] = process.argv.slice(2);

if (cmd === 'init') {
  if (existsSync(keyFile)) { console.error(`A key already exists at ${keyFile}. Not replacing it.`); process.exit(1); }
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const priv = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const pub = await crypto.subtle.exportKey('jwk', pair.publicKey);
  mkdirSync(dir, { recursive: true });
  writeFileSync(keyFile, JSON.stringify(priv), { mode: 0o600 });
  chmodSync(keyFile, 0o600);
  const libPath = join(repo, 'lib.js');
  const text = readFileSync(libPath, 'utf8');
  const line = /const PREMIUM_PUBLIC = [^;]*;/;
  if (!line.test(text)) { console.error('Could not find PREMIUM_PUBLIC in lib.js.'); process.exit(1); }
  writeFileSync(libPath, text.replace(line, `const PREMIUM_PUBLIC = { x: '${pub.x}', y: '${pub.y}' };`));
  console.log(`Private key saved to ${keyFile} (keep it safe; never commit or share it).`);
  console.log('Public key written into lib.js. Run the tests, bump the version, and release so the app can check codes.');
} else if (cmd === 'make') {
  if (!existsSync(keyFile)) { console.error('No key yet. Run: node scripts/premium-codes.mjs init'); process.exit(1); }
  const priv = JSON.parse(readFileSync(keyFile, 'utf8'));
  const pub = { x: priv.x, y: priv.y };
  const n = Math.max(1, Math.min(100, Number(arg) || 1));
  const today = new Date().toISOString().slice(0, 10);
  if (!existsSync(logFile)) appendFileSync(logFile, 'serial,issued\n');
  for (let i = 0; i < n; i++) {
    const serial = crypto.getRandomValues(new Uint32Array(1))[0];
    const code = await lib.makePremiumCode(priv, serial, today);
    const check = await lib.checkPremiumCode(code, pub, []);
    if (!check.ok) { console.error('Self-check failed; no code issued.'); process.exit(1); }
    appendFileSync(logFile, `${serial},${today}\n`);
    console.log(`\nSerial ${serial}\nCode: ${code}\nLink: ${site}?unlock=${encodeURIComponent(code)}`);
  }
  console.log(`\nIssued ${n}. Serials logged in ${logFile}.`);
} else {
  console.log('Usage: node scripts/premium-codes.mjs init | make [count]');
}
