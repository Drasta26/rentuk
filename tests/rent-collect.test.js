const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib.js');

const prop = extra => ({ id: 'p1', tenant: { name: 'A', rentAmount: '900', rentDueDay: 1, rentFrom: '2026-01-01', ...extra } });
const collect = (p, pays, today) => { const got = L.collectRent(p, pays, today); pays.push(...got); return got.map(x => x.date); };

test('rent is added on its due date, once, and never ahead of it', () => {
  const p = prop({ rentFrom: '2026-03-01', rentCollectedTo: '2026-02-28' }), pays = [];
  assert.deepStrictEqual(collect(p, pays, '2026-03-01'), ['2026-03-01']);
  assert.deepStrictEqual(collect(p, pays, '2026-03-31'), []);
  assert.deepStrictEqual(collect(p, pays, '2026-05-02'), ['2026-04-01', '2026-05-01']);
  assert.strictEqual(L.rentLedger(p.tenant, pays, 'p1', '2026-05-02').arrears, 0);
});

test('rent marked as not received is not added back and shows as overdue', () => {
  const p = prop({ rentFrom: '2026-03-01', rentCollectedTo: '2026-02-28' }), pays = [];
  collect(p, pays, '2026-03-01');
  pays.length = 0;
  assert.deepStrictEqual(collect(p, pays, '2026-03-20'), []);
  assert.strictEqual(L.rentLedger(p.tenant, pays, 'p1', '2026-03-20').arrears, 900);
});

test('an existing tenancy starts from today, so older unpaid rent stays unpaid', () => {
  const p = prop(), pays = [];
  assert.deepStrictEqual(collect(p, pays, '2026-03-15'), []);
  assert.strictEqual(p.tenant.rentCollectedTo, '2026-03-15');
  assert.deepStrictEqual(collect(p, pays, '2026-04-01'), ['2026-04-01']);
});

test('rent already paid is not counted twice, and only the rest is added', () => {
  const early = [{ id: 'a', propertyId: 'p1', date: '2026-02-27', amount: 900 }];
  const p = prop({ leaseStart: '2026-03-01', rentFrom: '2026-03-01', rentCollectedTo: '2026-02-28' });
  assert.deepStrictEqual(L.collectRent(p, early, '2026-03-01'), []);
  const part = [{ id: 'b', propertyId: 'p1', date: '2026-02-27', amount: 400 }];
  assert.strictEqual(L.collectRent(prop({ leaseStart: '2026-03-01', rentFrom: '2026-03-01', rentCollectedTo: '2026-02-28' }), part, '2026-03-01')[0].amount, 500);
});

test('no rent for an ended letting, and a recorded payment replaces the presumed one', () => {
  assert.deepStrictEqual(L.collectRent({ ...prop(), letEnded: true }, [], '2026-03-01'), []);
  const pays = [{ id: 'rent_p1_2026-03-01', propertyId: 'p1', date: '2026-03-01', amount: 900, auto: true }];
  assert.strictEqual(L.presumedFor(pays, 'p1', '2026-03-04'), pays[0]);
  assert.strictEqual(L.presumedFor(pays, 'p1', '2026-04-01'), null);
});

test('tenancy edits: a new tracking date counts past months; a corrected amount follows', () => {
  const p = prop();
  let pays = L.rentEdited(p, {}, [], '2026-03-15');
  assert.deepStrictEqual(pays.map(x => x.date), ['2026-01-01', '2026-02-01', '2026-03-01']);
  const old = { ...p.tenant };
  p.tenant.rentAmount = '950';
  pays = L.rentEdited(p, old, pays, '2026-03-15');
  assert.deepStrictEqual(pays.map(x => x.amount), [950, 950, 950]);
  const later = { ...p.tenant };
  p.tenant.rentFrom = '2026-03-01';
  assert.deepStrictEqual(L.rentEdited(p, later, pays, '2026-03-15').map(x => x.date), ['2026-03-01']);
});
