// Past tax years for the accountant export and tax summary, and HMRC SA105 box grouping of costs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { taxYearsWithData, sa105Box, taxSummary, ledgerRows, SA105_BOXES } = require('../lib.js');

test('taxYearsWithData lists years with records, newest first, always with the current year', () => {
  assert.deepEqual(taxYearsWithData([], [], '2026-12-21'), [2026]);
  const pays = [{ date: '2025-04-05', amount: 1 }, { date: '2025-04-06', amount: 1 }, { date: '2030-01-01', amount: 1 }, { date: 'bad' }];
  const costs = [{ date: '2023-06-01', amount: 5 }];
  // 5 April 2025 is in 2024/25; a future-dated record is ignored.
  assert.deepEqual(taxYearsWithData(pays, costs, '2026-12-21'), [2026, 2025, 2024, 2023]);
});

test('every app category maps to a real SA105 box; old and unknown categories still work', () => {
  const map = { repairs: 25, maintenance: 25, insurance: 24, rates: 24, utilities: 28, fees: 27, replacement: 36, mortgage: 44, other: 29 };
  for (const [k, b] of Object.entries(map)) { assert.equal(sa105Box(k), b, k); assert.ok(SA105_BOXES[b], `box ${b} has a label`); }
  assert.equal(sa105Box('something-old'), 29);
  assert.equal(sa105Box(undefined), 29);
  assert.equal(sa105Box('__proto__'), 29);
});

test('taxSummary works for a past year and totals costs by SA105 box', () => {
  const props = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  const pays = [{ propertyId: 'a', date: '2025-05-01', amount: 900 }, { propertyId: 'b', date: '2026-01-01', amount: 500 }, { propertyId: 'a', date: '2026-05-01', amount: 900 }];
  const costs = [
    { propertyId: 'a', date: '2025-06-01', amount: 100, category: 'repairs' },
    { propertyId: 'b', date: '2025-07-01', amount: 50, category: 'maintenance' },
    { propertyId: 'a', date: '2025-08-01', amount: 200, category: 'insurance' },
    { propertyId: 'b', date: '2025-09-01', amount: 30, category: 'rates' },
    { propertyId: 'a', date: '2025-10-01', amount: 400, category: 'mortgage' },
    { propertyId: 'a', date: '2026-06-01', amount: 999, category: 'repairs' }];
  const s = taxSummary(props, costs, pays, 2025, '2026-12-21');
  assert.equal(s.to, '2026-04-05');
  assert.equal(s.complete, true);
  assert.deepEqual(s.byBox, { 20: 1400, 25: 150, 24: 230, 44: 400 });
  assert.equal(s.costs, 380);
  assert.equal(taxSummary(props, costs, pays, 2026, '2026-12-21').complete, false);
});

test('accountant rows for a past year carry the SA105 box', () => {
  const rows = ledgerRows([{ id: 'p', name: 'Flat' }], [], [{ propertyId: 'p', date: '2024-05-01', amount: 80, category: 'fees', description: 'Agent' }], '2024-04-06', '2025-04-05');
  assert.deepEqual(rows[1], ['2024-05-01', 'Flat', 'Cost', 'fees', 'Agent', '-80.00', '27']);
});
