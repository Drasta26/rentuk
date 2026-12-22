const test = require('node:test');
const assert = require('node:assert/strict');
const { changeRent, rentAt } = require('../lib.js');

const t = { rentAmount: 900, rentFrom: '2026-10-01' };
const changed = { ...t, rentAmount: 950, rentHistory: [{ from: '2026-10-01', amount: 900 }, { from: '2026-12-18', amount: 950 }] };

test('a new amount counts from its date and keeps the old one before it', () => {
  const rentHistory = changeRent(t, 950, '2026-12-18');
  assert.deepEqual(rentHistory, changed.rentHistory);
  assert.equal(rentAt({ ...t, rentAmount: 950, rentHistory }, '2026-12-01'), 900);
});
test('a mistake can be fixed from the day tracking began', () => {
  assert.deepEqual(changeRent(changed, 975, '2026-10-01'), [{ from: '2026-10-01', amount: 975 }]);
});
test('changing only the date moves the last change, earlier or later', () => {
  for (const from of ['2026-11-01', '2027-01-01'])
    assert.deepEqual(changeRent(changed, 950, from, true), [{ from: '2026-10-01', amount: 900 }, { from, amount: 950 }]);
});
test('saving with nothing changed leaves the history alone', () => {
  assert.equal(changeRent(changed, 950, '2026-12-22', false), changed.rentHistory);
  assert.equal(changeRent(t, 900, '2026-12-22', true), undefined);
});
