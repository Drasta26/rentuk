// Ending a tenancy or selling a property (21 Dec 2026): nothing carries over to the next tenant, and no money is lost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { currentLedger, endTenancy, pastArrears, rentLedger, rentalEstimate, validateBackup, PER_TENANCY_KEYS } = require('../lib.js');

const old = { name: 'Old', leaseStart: '2026-04-06', rentFrom: '2026-04-06', rentDueDay: 6, rentAmount: '1000' };
const pay = (id, date, amount, more) => ({ id, propertyId: 'p', date, amount, note: '', ...more });

test('per-tenant checks are cleared, property checks stay', () => {
  assert.deepEqual([...PER_TENANCY_KEYS].sort(), ['alarms', 'deposit', 'prtTerms', 'rightToRent', 'rraInfo', 'tin', 'writtenStatement']);
  const p = endTenancy({ id: 'p', tenant: old, compliance: { gas: '2026-09-01', licence: true, rightToRent: true, deposit: 'na', alarms: true } }, '2026-10-05', 'ten_1');
  assert.deepEqual(p.compliance, { gas: '2026-09-01', licence: true });
  assert.equal(p.tenant, null);
  assert.deepEqual(p.pastTenants, [{ ...old, id: 'ten_1', endedOn: '2026-10-05', checks: { rightToRent: true, deposit: 'na', alarms: true } }]);
});

test('the tax estimate counts a former tenancy and the next one, with no day counted twice', () => {
  const p = endTenancy({ id: 'p', tenant: old }, '2026-10-05', 'ten_1'); // 183 of 365 days
  assert.equal(rentalEstimate([p], [], 2026).income, Math.round(12000 * 183 / 365));
  p.tenant = { rentAmount: '1000' }; // no start date: taken to follow on
  assert.equal(rentalEstimate([p], [], 2026).income, 12000);
  p.tenant = { rentAmount: '1000', leaseStart: '2027-01-01' };
  assert.equal(rentalEstimate([p], [], 2026).income, Math.round(12000 * (183 + 95) / 365));
});

test('former tenants keep owing until paid or settled, separately from the current tenant', () => {
  const p = endTenancy({ id: 'p', tenant: old }, '2026-10-05', 'ten_1'); // 6 months due, 6 Apr to 6 Sept
  const pays = [pay('a', '2026-04-06', 4000)];
  const owed = list => pastArrears(p, list, '2026-12-21').map(x => x.ledger.arrears);
  assert.deepEqual(owed(pays), [2000]);
  p.tenant = { name: 'New', rentAmount: '1100', leaseStart: '2026-11-01', rentFrom: '2026-11-01' };
  // The new tenant's rent never pays off the old debt; a late payment marked for the old tenant does, and only that.
  pays.push(pay('b', '2026-11-01', 1100), pay('c', '2026-12-10', 500, { tenancyId: 'ten_1' }));
  assert.deepEqual(owed(pays), [1500]);
  assert.equal(rentLedger(p.tenant, pays, 'p', '2026-12-21').arrears, 1100);
  p.pastTenants[0].settled = true;
  assert.deepEqual(owed(pays), []);
});

test('backups keep the new fields', () => {
  const p = { ...endTenancy({ id: 'p', name: 'A', tenant: old }, '2026-10-05', 'ten_1'), letEnded: '2026-10-05' };
  p.pastTenants[0].settled = true;
  const d = validateBackup({ properties: [p], payments: [pay('c', '2026-12-10', 500, { tenancyId: 'ten_1' })] }).data;
  assert.equal(d.properties[0].letEnded, '2026-10-05');
  assert.equal(d.properties[0].pastTenants[0].id, 'ten_1');
  assert.equal(d.properties[0].pastTenants[0].settled, true);
  assert.equal(d.payments[0].tenancyId, 'ten_1');
});

test('rent paid just before the tenancy starts counts towards it', () => {
  const p = { id: 'p', tenant: { name: 'New', rentAmount: '1000', rentDueDay: 1, leaseStart: '2026-09-01', rentFrom: '2026-09-01' } };
  const due = list => currentLedger(p, list, '2026-09-10').arrears;
  assert.equal(due([pay('a', '2026-08-28', 1000)]), 0);
  assert.equal(due([pay('a', '2026-07-01', 1000)]), 1000); // too early to be this tenancy's rent
  // Tracking that starts part way through: the payment before it was for an earlier month.
  p.tenant.leaseStart = '2025-01-01';
  assert.equal(due([pay('a', '2026-08-28', 1000)]), 1000);
});

test('early rent is never counted for both the old and the new tenant', () => {
  const p = endTenancy({ id: 'p', tenant: { ...old, rentFrom: '2026-08-06', leaseStart: '2026-08-06' } }, '2026-10-05', 'ten_1'); // two months due
  p.tenant = { name: 'New', rentAmount: '1100', rentDueDay: 1, leaseStart: '2026-11-01', rentFrom: '2026-11-01' };
  const check = list => [pastArrears(p, list, '2026-11-10').reduce((n, x) => n + x.ledger.arrears, 0), currentLedger(p, list, '2026-11-10').arrears];
  const paid = [pay('a', '2026-08-06', 1000), pay('b', '2026-09-06', 1000)];
  assert.deepEqual(check([...paid, pay('c', '2026-10-25', 1100)]), [0, 0]);
  // The old tenant still owes: an unmarked payment after they left goes to them, as before.
  assert.deepEqual(check([paid[0], pay('c', '2026-10-25', 1000)]), [0, 1100]);
  // Paid while the old tenant was still there: theirs, not the new tenant's.
  assert.equal(check([...paid, pay('c', '2026-10-04', 1100)])[1], 1100);
});
