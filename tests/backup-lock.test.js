// Optional password on backup files.
const test = require('node:test');
const assert = require('node:assert/strict');
const { lockBackup, unlockBackup, isLockedBackup, validateBackup, demoData } = require('../lib.js');

const ROUNDS = 1000; // small for a fast test; the app uses the default (600,000)

test('a protected backup hides the data and opens again with the right password', async () => {
  const plain = JSON.stringify(demoData('2026-12-18'));
  const file = await lockBackup(plain, 'correct horse battery', ROUNDS);
  const locked = JSON.parse(file);
  assert.equal(isLockedBackup(locked), true);
  assert.ok(!file.includes('demo'), 'no readable data in the file');
  const back = await unlockBackup(locked, 'correct horse battery');
  assert.equal(back, plain);
  assert.equal(validateBackup(JSON.parse(back)).ok, true);
});

test('a wrong password or a changed file is refused', async () => {
  const locked = JSON.parse(await lockBackup('{"properties":[]}', 'right-password', ROUNDS));
  await assert.rejects(unlockBackup(locked, 'wrong-password'));
  const tampered = { ...locked, data: locked.data.slice(0, -4) + 'AAAA' };
  await assert.rejects(unlockBackup(tampered, 'right-password'));
  await assert.rejects(unlockBackup({ ...locked, rounds: 0 }, 'right-password'));
});

test('each protected backup uses a fresh salt and the app default is 600,000 rounds', async () => {
  const a = JSON.parse(await lockBackup('{}', 'same-password', ROUNDS));
  const b = JSON.parse(await lockBackup('{}', 'same-password', ROUNDS));
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.data, b.data);
  assert.equal(JSON.parse(await lockBackup('{}', 'same-password')).rounds, 600000);
});

test('an ordinary backup is not treated as protected', () => {
  assert.equal(isLockedBackup(demoData('2026-12-18')), false);
  assert.equal(isLockedBackup(null), false);
});
