// Fixes from the second end-to-end review (18 Dec 2026): register "not applicable" re-check, mortgage interest,
// rent projection after a fixed-term end, and the nation item lists.
const test = require('node:test');
const assert = require('node:assert/strict');
const { complianceScore, cleanCompliance, rentalEstimate, taxSummary } = require('../lib.js');
const { NATION_RULES } = require('../rules.js');

const reg = (c, today) => complianceScore(c, today, 'england').items.find(i => i.key === 'prsRegister');

test('England register: "not applicable" is asked again once another region opens', () => {
  // Marked N/A on 18 Dec 2026: still N/A until the next region opens on 15 Jan 2027.
  const c = { prsRegister: 'na', naSince: { prsRegister: '2026-12-18' } };
  assert.equal(reg(c, '2027-01-14').status, 'na');
  const later = reg(c, '2027-01-15');
  assert.equal(later.status, 'unverified');
  assert.match(later.note, /15 Jan 2027/);
  // Answered again after that: quiet until the following region opens.
  assert.equal(reg({ prsRegister: 'na', naSince: { prsRegister: '2027-01-20' } }, '2027-02-14').status, 'na');
  // N/A with no date (saved before this fix) is asked again straight away, as the first region is already open.
  assert.equal(reg({ prsRegister: 'na' }, '2026-12-18').status, 'unverified');
  // After the last window, N/A keeps being questioned.
  assert.equal(reg({ prsRegister: 'na', naSince: { prsRegister: '2027-09-01' } }, '2027-11-15').status, 'unverified');
});

test('other "not applicable" answers are never re-asked', () => {
  assert.equal(complianceScore({ gas: 'na' }, '2030-01-01', 'england').items.find(i => i.key === 'gas').status, 'na');
});

test('every naRecheck list is sorted ISO dates', () => {
  for (const r of Object.values(NATION_RULES)) for (const i of r.items) if (i.naRecheck) {
    assert.ok(i.naRecheck.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d)));
    assert.deepEqual([...i.naRecheck].sort(), i.naRecheck);
  }
});

test('cleanCompliance keeps naSince only for answers that are N/A', () => {
  const out = cleanCompliance({ prsRegister: 'na', gas: '2026-01-01', naSince: { prsRegister: '2026-12-18', gas: '2026-12-18', bogus: '2026-12-18' } });
  assert.deepEqual(out.naSince, { prsRegister: '2026-12-18' });
  assert.equal(cleanCompliance({ gas: true, naSince: 'x' }).naSince, undefined);
});

test('mortgage interest is not a cost: it gives a 20% credit instead', () => {
  const props = [{ id: 'a', tenant: { rentAmount: '1000' } }]; // £12,000 a year
  const est = rentalEstimate(props, [
    { propertyId: 'a', date: '2026-05-01', amount: 2000, category: 'repairs' },
    { propertyId: 'a', date: '2026-06-01', amount: 5000, category: 'mortgage' }
  ], 2026);
  assert.equal(est.costs, 2000);
  assert.equal(est.finance, 5000);
  assert.equal(est.useAllowance, false);
  assert.equal(est.profit, 10000);
  assert.equal(est.credit, 1000);
  assert.equal(est.taxAt.basic, 1000);   // 2,000 less 1,000 credit
  assert.equal(est.taxAt.higher, 3000);  // 4,000 less 1,000
});

test('the credit is limited to profit, and the allowance is not combined with it', () => {
  const props = [{ id: 'a', tenant: { rentAmount: '100' } }]; // £1,200 a year
  const est = rentalEstimate(props, [{ propertyId: 'a', date: '2026-06-01', amount: 9000, category: 'mortgage' }], 2026);
  // Costs route: profit 1,200, credit 20% of 1,200 = 240, tax 0. Allowance route: profit 200, tax 40. Costs route wins.
  assert.equal(est.useAllowance, false);
  assert.equal(est.credit, 240);
  assert.equal(est.taxAt.basic, 0);
});

test('rent projection runs past a fixed-term end date until the tenancy is ended', () => {
  const ongoing = rentalEstimate([{ id: 'a', tenant: { rentAmount: '1000', leaseEnd: '2026-10-05' } }], [], 2026);
  assert.equal(ongoing.income, 12000);
  const ended = rentalEstimate([{ id: 'a', tenant: { rentAmount: '1000', endedOn: '2026-10-05' } }], [], 2026);
  assert.ok(ended.income > 5900 && ended.income < 6100);
});

test('taxSummary lists mortgage interest but keeps it out of costs', () => {
  const s = taxSummary([{ id: 'a', name: 'A' }], [{ propertyId: 'a', date: '2026-06-01', amount: 400, category: 'mortgage' }, { propertyId: 'a', date: '2026-06-02', amount: 100, category: 'repairs' }], [], 2026, '2026-12-18');
  assert.equal(s.rows[0].costs, 100);
  assert.equal(s.rows[0].finance, 400);
  assert.equal(s.finance, 400);
});
