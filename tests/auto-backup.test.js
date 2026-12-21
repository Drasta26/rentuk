const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { backupDue, BACKUP_EVERY_DAYS, autoBackupState, autoBackupShouldWrite, DATA_KEYS } = require('../lib.js');

const day = 86400000, now = 100 * day;

test('backup reminder interval is 7 days', () => {
  assert.equal(BACKUP_EVERY_DAYS, 7);
});

test('backupDue: Later still pauses for a week, and nothing to lose still means no reminder', () => {
  assert.equal(backupDue(now, true, now - 10 * day, now - 3 * day), false);
  assert.equal(backupDue(now, true, now - 10 * day, now - 7 * day), true);
  assert.equal(backupDue(now, false, 0, 0), false);
});

test('backupDue: no reminder while automatic backup is on and working', () => {
  assert.equal(backupDue(now, true, 0, 0, true), false);
  assert.equal(backupDue(now, true, now - 20 * day, 0, true), false);
  assert.equal(backupDue(now, true, now - 20 * day, 0, false), true);
});

test('autoBackupState: hidden where the browser has no file picker', () => {
  assert.equal(autoBackupState(false, true, 'granted'), 'unsupported');
  assert.equal(autoBackupState(false, false, ''), 'unsupported');
});

test('autoBackupState: off without a file, on when allowed, paused otherwise', () => {
  assert.equal(autoBackupState(true, false, ''), 'off');
  assert.equal(autoBackupState(true, true, 'granted'), 'on');
  assert.equal(autoBackupState(true, true, 'prompt'), 'paused');
  assert.equal(autoBackupState(true, true, 'denied'), 'paused');
});

test('autoBackupShouldWrite: only when on and there is data (never overwrite a backup with an empty app)', () => {
  assert.equal(autoBackupShouldWrite('on', true), true);
  assert.equal(autoBackupShouldWrite('on', false), false);
  assert.equal(autoBackupShouldWrite('paused', true), false);
  assert.equal(autoBackupShouldWrite('off', true), false);
  assert.equal(autoBackupShouldWrite('unsupported', true), false);
});

test('Delete all also clears the auto-backup time', () => {
  assert.ok(DATA_KEYS.includes('rentukAutoBackupAt'));
});

test('auto-backup writes the same JSON as Save backup, and only where showSaveFilePicker exists', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  assert.match(src, /async function exportData\(password\) \{\n\s+let dataStr = backupJson\(\);/);
  assert.match(src, /await w\.write\(backupJson\(\)\);/);
  assert.match(src, /typeof window\.showSaveFilePicker === 'function'/);
});

test('CSP is unchanged: network only to this site and the chat relay', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /connect-src 'self' https:\/\/rentuk-chat\.bimuti\.com;/);
});
