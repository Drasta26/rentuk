// Faults found by the five-landlord test on 22 Dec 2026: correcting, undoing and changing things after they are saved.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../lib.js');

const pay = (date, amount, more = {}) => ({ id: 'x' + date, propertyId: 'p', date, amount, ...more });

test('a tenant who has not moved in yet owes nothing, even if tracking began earlier', () => {
  const p = { id: 'p', tenant: { rentAmount: '1100', leaseStart: '2027-02-01', rentFrom: '2026-12-22' } };
  assert.equal(L.currentLedger(p, [], '2027-01-05').arrears, 0);
  assert.equal(L.currentLedger(p, [], '2027-01-05').nextDue, '2027-02-01');
  assert.equal(L.currentLedger(p, [], '2027-02-02').overdue, 1100);
});

test('rent is due on its day and overdue from the next', () => {
  const p = { id: 'p', tenant: { rentAmount: '750', rentFrom: '2026-11-22', rentDueDay: 22 } };
  const paid = [pay('2026-11-22', 750)];
  let r = L.currentLedger(p, paid, '2026-12-22');
  assert.deepEqual([r.overdue, r.dueToday], [0, 750]);
  r = L.currentLedger(p, [], '2026-12-22');
  assert.deepEqual([r.overdue, r.dueToday, r.arrears], [750, 750, 1500]);
  r = L.currentLedger(p, paid, '2026-12-23');
  assert.deepEqual([r.overdue, r.dueToday], [750, 0]);
  r = L.currentLedger(p, [...paid, pay('2026-12-22', 500)], '2026-12-22');
  assert.deepEqual([r.overdue, r.dueToday], [0, 250]);
});

test('rent paid on the first day is not shown as the next one due', () => {
  const p = { id: 'p', tenant: { rentAmount: '750', rentFrom: '2026-12-22', rentDueDay: 22 } };
  assert.equal(L.currentLedger(p, [pay('2026-12-22', 750)], '2026-12-22').nextDue, '2027-01-22');
});

test('fixing a wrong amount replaces it for its whole time and leaves other changes alone', () => {
  const plain = { rentAmount: 75, rentFrom: '2026-10-01' };
  assert.deepEqual(L.correctRent(plain, 750, '2026-12-22'), { rentAmount: 750, rentHistory: undefined });
  const t = { rentAmount: 850, rentHistory: [{ from: '2026-04-01', amount: 700 }, { from: '2026-10-01', amount: 80 }, { from: '2027-04-01', amount: 850 }] };
  assert.deepEqual(L.correctRent(t, 800, '2026-12-22'), { rentAmount: 850, rentHistory: [{ from: '2026-04-01', amount: 700 }, { from: '2026-10-01', amount: 800 }, { from: '2027-04-01', amount: 850 }] });
  assert.deepEqual(L.nextRent(t, '2026-12-22'), { from: '2027-04-01', amount: 850 });
  assert.equal(L.nextRent(plain, '2026-12-22'), null);
});

test('the tax estimate uses each rent only for the days it applied', () => {
  const tenant = { rentAmount: '1200', leaseStart: '2025-01-01', rentFrom: '2026-04-06', rentHistory: [{ from: '2026-04-06', amount: 1000 }, { from: '2026-10-06', amount: 1200 }] };
  const est = L.rentalEstimate([{ id: 'p', tenant }], [], 2026).income;
  assert.equal(est, Math.round(12000 * 183 / 365 + 14400 * 182 / 365));
  // A rise that starts after the tax year changes nothing in it.
  tenant.rentHistory = [{ from: '2026-04-06', amount: 1000 }, { from: '2027-04-10', amount: 1200 }];
  assert.equal(L.rentalEstimate([{ id: 'p', tenant }], [], 2026).income, 12000);
});

test('a tenancy ended by mistake comes back with its checks and payments', () => {
  const p = { id: 'p', compliance: { gas: '2026-09-01', deposit: true, alarms: true }, tenant: { name: 'Aoife', rentAmount: '800', leaseStart: '2026-11-01', rentFrom: '2026-11-01' } };
  const ended = L.endTenancy(p, '2026-12-01', 'ten_1');
  const [saved] = L.validateBackup({ properties: [{ ...ended, name: 'x' }] }).data.properties; // survives a backup
  assert.deepEqual(saved.pastTenants[0].checks, { deposit: true, alarms: true });
  const back = L.reopenTenancy(ended);
  assert.deepEqual(back.compliance, p.compliance);
  assert.deepEqual(back.tenant, { ...p.tenant, id: 'ten_1' });
  assert.deepEqual(back.pastTenants, []);
  // Rent recorded against the ended tenancy still counts after it comes back, and after it ends again.
  const pays = [pay('2026-12-05', 1600, { tenancyId: 'ten_1' })];
  assert.equal(L.currentLedger(back, pays, '2026-12-22').arrears, 0);
  assert.equal(L.pastArrears(L.endTenancy(back, '2026-12-20', 'ten_2'), pays, '2026-12-22').length, 0);
  assert.equal(L.lastEnded({ ...ended, tenant: { name: 'New' } }), null, 'not once someone else has moved in');
});

test('every phone number in the contact box is found', () => {
  assert.deepEqual(L.phonesIn('07700 900111, 07700900222 sam07700900333@example.com'), ['07700900111', '07700900222']);
  assert.deepEqual(L.phonesIn('07700900111 07700900222'), ['07700900111', '07700900222']);
  assert.deepEqual(L.phonesIn('+44 7700 900111'), ['+447700900111']);
  assert.deepEqual(L.phonesIn(''), []);
});
