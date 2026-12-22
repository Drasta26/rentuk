// The document reader's judgement: what kind of paper it is, the amount, the date, and when to hold back.
const test = require('node:test');
const assert = require('node:assert/strict');
const { understand, guessFromName, alreadyRecorded, moneyIn, datesIn, rowsOf } = require('../reader.js');
const { validateBackup } = require('../lib.js');
const ctx = { today: '2026-12-22', rent: '950', tenant: 'Alex Sample', properties: [{ id: 'a', address: '1 High St, SA1 1AA' }, { id: 'b', address: '2 Low St, SA2 2BB' }] };
const read = (text, more) => understand(text, { ...ctx, ...more });

test('money: needs a pound sign or pence; ignores dates, percentages and plain numbers', () => {
  assert.deepEqual(moneyIn('Total £1,234.50 on 12.03.2026 at 20.00% qty 3'), [1234.5]);
  assert.deepEqual(moneyIn('£95 or 18.99.'), [95, 18.99]);
  assert.deepEqual(moneyIn('Invoice 20261203'), []);
});

test('dates are read the UK way, with the year guessed only when missing', () => {
  const d = l => datesIn([l], ctx.today).map(x => x.date);
  assert.deepEqual(d('03/12/2026'), ['2026-12-03']);
  assert.deepEqual(d('3rd December 2026'), ['2026-12-03']);
  assert.deepEqual(d('Dec 3, 2026'), ['2026-12-03']);
  assert.deepEqual(d('3-12-26'), ['2026-12-03']);
  assert.deepEqual(d('2026-12-03'), ['2026-12-03']);
  assert.deepEqual(d('24 Dec'), ['2025-12-24']);
  assert.deepEqual(d('31/02/2026'), []);
});

test('invoice: the full total with VAT, the invoice date (not the due date), the supplier and category', () => {
  const r = read('Example Heating Ltd INVOICE\nInvoice date 03/12/2026 Due date 17/12/2026\nBoiler repair 1 £120.00 £120.00\nSubtotal £152.50\nVAT £30.50\nTotal due £183.00');
  assert.equal(r.type, 'invoice'); assert.equal(r.amount, 183); assert.equal(r.date, '2026-12-03');
  assert.equal(r.supplier, 'Example Heating Ltd'); assert.equal(r.category, 'repairs'); assert.deepEqual(r.notes, []);
});

test('invoice: a deposit already paid does not shrink the cost, and a zero balance is ignored', () => {
  assert.equal(read('Invoice\nTotal £500.00\nAmount paid £200.00\nBalance due £300.00').amount, 500);
  assert.equal(read('Invoice\nTotal £500.00\nBalance due £0.00').amount, 500);
  assert.equal(read('Invoice\nTotal (excl. VAT) £100.00\nTotal VAT £20.00\nTotal\n£120.00').amount, 120);
});

test('invoice: no labelled total gives the largest figure with a caution; no figure gives none', () => {
  const r = read('Receipt\nWork done £80.00\nParts £20.00');
  assert.equal(r.amount, 80); assert.deepEqual(r.notes, ['amount']);
  assert.equal(read('Invoice\nthank you').amount, null);
});

test('a date in the future is never used', () => {
  assert.equal(read('Invoice\nInvoice date 03/01/2027\nTotal £10.00').date, '');
});

test('an invoice for a gas safety check is a cost, not a certificate', () => {
  const r = read('Sample Plumbing\nInvoice 12\nDate 01/12/2026\nLandlord gas safety certificate\nTotal £75.00');
  assert.equal(r.type, 'invoice'); assert.equal(r.category, 'maintenance');
});

test('rent: a bank screen that matches the tenant or the exact rent', () => {
  const r = read('Payment received\n+£950.00\nFrom ALEX SAMPLE\nDate 1 December 2026\nBalance £4,310.22');
  assert.equal(r.type, 'rent'); assert.equal(r.amount, 950); assert.equal(r.date, '2026-12-01');
  assert.equal(read("You've sent £950.00 to A Landlord\n1 Dec").type, 'rent');
});

test('money the landlord sent to a tradesperson is not rent', () => {
  assert.notEqual(read("You've sent £120.00 to Example Roofing\n1 Dec 2026").type, 'rent');
});

test('an invoice that says "pay by bank transfer" is still an invoice', () => {
  assert.equal(read('Invoice\nTotal due £950.00\nPlease pay by bank transfer').type, 'invoice');
});

test('certificates: the check date, not the next due date; EPC rating', () => {
  const g = read('Landlord Gas Safety Record\nDate of inspection: 1 December 2026\nNext inspection due: 1 December 2027');
  assert.equal(g.type, 'gas'); assert.equal(g.date, '2026-12-01');
  const e = read('Energy performance certificate (EPC)\nEnergy rating\nD\nValid until 14 March 2033\nProperties can be let if they have an energy rating from A to E.\nDate of assessment 15 March 2023\nDate of certificate 16 March 2023');
  assert.equal(e.type, 'epc'); assert.equal(e.date, '2023-03-15'); assert.equal(e.rating, 'D');
});

test('an unsatisfactory electrical report never updates the check by itself', () => {
  const r = read('Electrical Installation Condition Report\nDate of inspection 02/12/2026\nOutcome: UNSATISFACTORY');
  assert.equal(r.type, 'eicr'); assert.equal(r.keepOnly, true); assert.deepEqual(r.notes, ['unsatisfactory']);
});

test('deposit certificate: amount, date, scheme and reference', () => {
  const r = read('The Deposit Protection Service\nDeposit protection certificate\nDeposit ID: 1234567\nDeposit amount £1,096.00\nDate protected 5 November 2026');
  assert.deepEqual([r.type, r.amount, r.date, r.scheme, r.ref], ['deposit', 1096, '2026-11-05', 'DPS', '1234567']);
});

test('agent statements and tenancy agreements are filed, never turned into one wrong figure', () => {
  const s = read('Landlord Statement\nRent received £950.00\nManagement fee £95.00\nPaid to landlord £855.00');
  assert.equal(s.keepOnly, true); assert.equal(s.amount, null);
  assert.equal(read('Assured periodic tenancy agreement\nRent £950.00 a month\nDeposit £1,096.00').type, 'tenancy');
});

test('the property is picked only when exactly one postcode matches', () => {
  assert.equal(read('Invoice\nWork at 2 Low St SA2 2BB\nTotal £10.00').propertyId, 'b');
  assert.equal(read('Invoice\nSA1 1AA and SA2 2BB\nTotal £10.00').propertyId, null);
});

test('unreadable text suggests nothing', () => {
  const r = read('~~ |||');
  assert.equal(r.type, ''); assert.equal(r.amount, null); assert.equal(r.date, '');
});

test('the same cost near the same day is spotted, but only for that property', () => {
  const list = [{ propertyId: 'a', amount: 95, date: '2026-12-01' }];
  assert.ok(alreadyRecorded(list, 'a', 95, '2026-12-04'));
  assert.equal(alreadyRecorded(list, 'b', 95, '2026-12-04'), null);
  assert.equal(alreadyRecorded(list, 'a', 95, '2026-12-20'), null);
});

test('file names give a first guess; PDF pieces go back into rows', () => {
  assert.equal(guessFromName('Gas invoice.pdf'), 'invoice');
  assert.equal(guessFromName('IMG_1.jpg', true), 'photo');
  assert.equal(rowsOf([{ str: '£9.00', transform: [1, 0, 0, 1, 90, 50.5] }, { str: 'Total', transform: [1, 0, 0, 1, 10, 50] }]), 'Total £9.00');
});

test('backups keep the link from a cost or payment to its document', () => {
  const r = validateBackup({ expenses: [{ id: 1, amount: 5, docId: 'doc_1' }, { id: 2, amount: 5, docId: '<b>' }], payments: [{ id: 'p', propertyId: 'a', date: '2026-12-01', amount: 5, docId: 'doc_2' }] });
  assert.equal(r.data.expenses[0].docId, 'doc_1'); assert.equal('docId' in r.data.expenses[1], false); assert.equal(r.data.payments[0].docId, 'doc_2');
});

test('mortgage statement: the interest, never the payments or the balance', () => {
  const r = read('Sample Buy to Let\nAnnual mortgage statement\nStatement date 31 March 2026\nInterest rate 4.50%\nInterest charged £6,120.55\nTotal payments £9,840.00\nBalance outstanding £142,300.10');
  assert.equal(r.category, 'mortgage'); assert.equal(r.amount, 6120.55); assert.deepEqual(r.notes, ['mortgage']);
  // Monthly lines and a total: the total. Monthly lines alone, or none: left for the landlord to fill in.
  assert.equal(read('Mortgage statement\n1 Jan 2026 Interest £500.10\n1 Feb 2026 Interest £501.20\nTotal interest £1,001.30\nTotal payments £2,000.00').amount, 1001.3);
  assert.equal(read('Mortgage statement\n1 Jan 2026 Interest £500.10\n1 Feb 2026 Interest £501.20\nTotal payments £2,000.00').amount, null);
  assert.equal(read('Mortgage statement\nTotal payments £9,840.00').amount, null);
});

test('a refund or credit note is only filed; refund small print changes nothing', () => {
  const r = read('Aqua Plumbing Ltd\nCREDIT NOTE CN19\nDate: 20/11/2026\nRefund against invoice 2231\nTotal credit £44.00');
  assert.equal(r.type, 'invoice'); assert.equal(r.keepOnly, true); assert.deepEqual(r.notes, ['refund']);
  assert.equal(read("Payment received\nYou've been refunded £44.00\nExample Roofing\n1 Dec 2026").keepOnly, true);
  for (const small of ['Refunds within 30 days with this receipt', 'If we agree, a credit note will be issued', 'Total credit card £44.00', 'No refund without a receipt'])
    assert.equal(read('Example Tools\nReceipt\n1 Dec 2026\nTotal £44.00\n' + small).keepOnly, false, small);
});

test('electrical report: the inspection date and the next test date are told apart', () => {
  const eicr = (done, next) => read(`Electrical Installation Condition Report\nDate of inspection: ${done}\nOverall assessment: SATISFACTORY\nRecommended next inspection by: ${next}`);
  let r = eicr('3 March 2025', '3 March 2027');
  assert.equal(r.date, '2025-03-03'); assert.equal(r.next, '2027-03-03');
  r = eicr('3 March 2020', '3 March 2025'); // already past
  assert.equal(r.date, '2020-03-03'); assert.equal(r.next, '2025-03-03');
  assert.equal(read('Electrical Installation Condition Report\nDate of inspection: 3 March 2025').next, '');
});
