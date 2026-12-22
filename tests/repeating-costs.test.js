// Repeating costs: added once each, on the right day, never ahead of time.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../lib.js');

const cost = (date, repeat, more = {}) => L.setRepeat({ id: 1, date, description: 'Mortgage interest', amount: 412.5, category: 'mortgage', propertyId: 'p', ...more }, repeat);
const dates = list => list.map(e => e.date);

test('a monthly cost fills in up to today and never ahead', () => {
  const { list, added } = L.addDueRepeats([cost('2026-09-05', 'monthly')], '2026-12-22');
  assert.deepEqual(dates(list), ['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05']);
  assert.equal(added.length, 3);
  assert.deepEqual(list.filter(e => e.repeat).map(e => [e.date, e.nextOn]), [['2026-12-05', '2027-01-05']]);
  assert.ok(list.every(e => e.amount === 412.5 && e.category === 'mortgage' && e.propertyId === 'p'));
  assert.equal(L.addDueRepeats(list, '2026-12-22').added.length, 0, 'opening again adds nothing');
  assert.equal(L.addDueRepeats(list, '2027-01-05').added.length, 1, 'due on the day itself');
});

test('the 31st keeps its day after a short month, and 29 February works', () => {
  const { list } = L.addDueRepeats([cost('2027-01-31', 'monthly')], '2027-05-01');
  assert.deepEqual(dates(list), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(dates(L.addDueRepeats([cost('2024-02-29', 'yearly')], '2028-03-01').list), ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
  assert.equal(L.nextRepeat('2026-11-30', 'quarterly', 30), '2027-02-28');
});

test('a new amount on the newest one is used from then on, and older ones keep theirs', () => {
  const { list } = L.addDueRepeats([cost('2026-11-05', 'monthly')], '2026-12-22');
  list.find(e => e.repeat).amount = 450;
  assert.deepEqual(L.addDueRepeats(list, '2027-01-06').list.map(e => e.amount), [412.5, 450, 450]);
});

test('deleting the newest skips it and the repeat carries on; deleting all ends it', () => {
  const { list } = L.addDueRepeats([cost('2026-10-05', 'monthly')], '2026-12-22');
  const left = L.removeCosts(list, [list.find(e => e.repeat)]);
  assert.deepEqual(dates(L.addDueRepeats(left, '2027-01-06').list), ['2026-10-05', '2026-11-05', '2027-01-05']);
  assert.deepEqual(L.removeCosts(list, list), []);
});

test('stopped repeats and properties no longer let add nothing', () => {
  assert.equal(L.addDueRepeats([L.stopRepeat(cost('2026-01-05', 'monthly'))], '2026-12-22').added.length, 0);
  assert.equal(L.addDueRepeats([cost('2026-01-05', 'monthly')], '2026-12-22', new Set(['p'])).added.length, 0);
});

test('a start date far too long ago adds nothing instead of hundreds', () => {
  assert.equal(L.addDueRepeats([cost('1990-01-05', 'monthly')], '2026-12-22').added.length, 0);
});

test('a repeat survives backup and restore, and a damaged one becomes a one-off', () => {
  const { list } = L.addDueRepeats([cost('2026-11-05', 'monthly', { id: 'x'.repeat(64) })], '2026-12-22');
  assert.deepEqual(L.validateBackup(JSON.parse(JSON.stringify({ expenses: list }))).data.expenses, list);
  for (const bad of [{ repeat: 'daily' }, { repeat: 'constructor' }, { nextOn: '2020-01-01' }, { nextOn: 'soon' }, { repeatDay: 40 }, { series: '<b>' }]) {
    const [e] = L.validateBackup({ expenses: [{ ...cost('2026-12-05', 'monthly'), ...bad }] }).data.expenses;
    assert.equal(e.repeat, undefined, JSON.stringify(bad));
    assert.equal(e.amount, 412.5);
  }
});

test('repeated mortgage interest reaches the tax estimate as interest, not as a cost', () => {
  const { list } = L.addDueRepeats([cost('2026-10-05', 'monthly')], '2026-12-22');
  const est = L.rentalEstimate([{ id: 'p', name: 'P', tenant: { rentAmount: '1000' } }], list, 2026);
  assert.deepEqual([est.finance, est.costs], [1237.5, 0]);
});
