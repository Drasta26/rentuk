// England rent increase dates (lib.js earliestRentRise, rules.js RENT_INCREASE).
const test = require('node:test');
const assert = require('node:assert/strict');
const { earliestRentRise, rentRises, RENT_INCREASE } = require('../lib.js');

const rise = (noticeOn, leaseStart, lastRise, periodDay) => {
  const r = earliestRentRise({ noticeOn, leaseStart, lastRise, periodDay });
  return r && [r.from, r.noticeBy, r.why];
};

test('two months’ notice, then the first day of the next rental month', () => {
  // The guidance's own shape: a tenancy that runs from the 20th can only change on a 20th.
  assert.deepEqual(rise('2026-12-22', '2024-06-20'), ['2027-03-20', '2027-01-20', 'notice']);
  assert.deepEqual(rise('2026-12-20', '2024-06-20'), ['2027-02-20', '2026-12-20', 'notice']);
});

test('never in the first year of a tenancy', () => {
  assert.deepEqual(rise('2026-12-22', '2026-09-01'), ['2027-09-01', '2027-07-01', 'first-year']);
});

test('never within a year of the last increase', () => {
  assert.deepEqual(rise('2026-12-22', '2020-02-01', '2026-06-01'), ['2027-06-01', '2027-04-01', 'last-rise']);
  // An old increase no longer holds anything back.
  assert.equal(rise('2026-12-22', '2020-02-01', '2023-06-01')[2], 'notice');
});

test('month ends never shorten the notice', () => {
  // 31 December plus two months has no matching day, so it moves later, not earlier.
  assert.equal(rise('2026-12-31', '2020-01-01')[0], '2027-04-01');
  const { from, noticeBy } = earliestRentRise({ noticeOn: '2027-01-15', leaseStart: '2020-01-31', periodDay: 31 });
  assert.equal(from, '2027-03-31'); assert.equal(noticeBy, '2027-01-31');
  const feb = earliestRentRise({ noticeOn: '2026-12-20', leaseStart: '2020-01-31', periodDay: 30 });
  assert.equal(feb.from, '2027-02-28'); assert.equal(feb.noticeBy, '2026-12-28');
});

test('every answer obeys all the rules, across many dates', () => {
  const plus = (iso, m) => { const [y, mo, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + m, d)).toISOString().slice(0, 10); };
  const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
  for (let i = 0; i < 800; i += 7) for (const start of ['2020-02-29', '2025-08-31', '2026-05-01', '2026-11-15']) for (const last of ['', '2026-03-31', '2026-10-01']) {
    const noticeOn = new Date(Date.UTC(2026, 11, 1) + i * 86400000).toISOString().slice(0, 10);
    const lastRise = last > start ? last : '';
    const r = earliestRentRise({ noticeOn, leaseStart: start, lastRise });
    assert.ok(r.from >= plus(noticeOn, 2), 'two months');
    assert.ok(plus(r.noticeBy, 2) <= r.from && r.noticeBy >= noticeOn, 'last notice day');
    assert.ok(days(start, r.from) >= 52 * 7, 'first year');
    if (lastRise) assert.ok(days(lastRise, r.from) >= 52 * 7, 'a year since the last');
    const day = Number(start.slice(8)), d = Number(r.from.slice(8));
    assert.ok(d === day || (d < day && d === new Date(Date.UTC(+r.from.slice(0, 4), +r.from.slice(5, 7), 0)).getUTCDate()), 'first day of a rental month');
  }
});

test('bad or missing dates give no answer', () => {
  assert.equal(rise('', '2024-06-20'), null);
  assert.equal(rise('2026-12-22', ''), null);
  assert.equal(rise('2026-12-22', '2027-01-01'), null);
});

test('only rises count as increases, not the starting rent or a cut', () => {
  const t = { rentAmount: 950, rentHistory: [{ from: '2024-01-01', amount: 900 }, { from: '2025-02-01', amount: 850 }, { from: '2026-02-01', amount: 950 }] };
  assert.deepEqual(rentRises(t), ['2026-02-01']);
  assert.deepEqual(rentRises({ rentAmount: 900 }), []);
});

test('the source is an official page', () => {
  assert.match(RENT_INCREASE.url, /^https:\/\/www\.gov\.uk\//);
  assert.match(RENT_INCREASE.formPage.url, /^https:\/\/www\.gov\.uk\//);
});
