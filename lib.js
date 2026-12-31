// Small pure helpers shared by the app and the tests.
(function (root) {
  'use strict';

  // Escape text before it is inserted into HTML with innerHTML.
  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const MAX_TEXT = 500;
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  // IDs end up inside onclick handlers, so only allow plain numbers or simple tokens.
  function isSafeId(id) {
    return (typeof id === 'number' && Number.isFinite(id)) || (typeof id === 'string' && ID_RE.test(id));
  }
  // Control characters (including line breaks) are dropped from text fields; they have no use in names or notes.
  function text(v) { return v === null || v === undefined ? '' : String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, MAX_TEXT); }
  function date(v) { return typeof v === 'string' && DATE_RE.test(v) ? v : ''; }
  function idOrNull(v) { return isSafeId(v) ? v : null; }

  // UK nations have different letting law, so every property records which one it is in.
  const NATIONS = { england: 'England', wales: 'Wales', scotland: 'Scotland', ni: 'Northern Ireland' };
  function nationOf(p) { return p && Object.hasOwn(NATIONS, p.nation) ? p.nation : 'england'; }
  // A date belongs to one property, or to every property when propertyId is empty.
  function datesFor(list, propertyId) {
    return (list || []).filter(d => d && (d.propertyId == null || d.propertyId === '' || d.propertyId === propertyId));
  }

  // Compliance rules per UK nation live in rules.js (checked against official sources; see the date there).
  const RULES = (typeof module !== 'undefined' && module.exports) ? require('./rules.js') : root.RentUKRules;
  const NATION_ITEMS = n => (RULES.NATION_RULES[n] || RULES.NATION_RULES.england).items;
  // Kept for older callers: the England checklist.
  const COMPLIANCE_ITEMS = NATION_ITEMS('england');
  const ALL_KEYS = [...new Set(Object.values(RULES.NATION_RULES).flatMap(r => r.items.map(i => i.key)))];
  const PER_TENANCY_KEYS = [...new Set(Object.values(RULES.NATION_RULES).flatMap(r => r.items.filter(i => i.perTenancy).map(i => i.key)))];
  const EPC_BANDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  // Plain labels. "Up to date" means what the landlord recorded is current; it is never a legal guarantee.
  const STATUS_LABEL = { ok: 'Up to date', soon: 'Expiring soon', expired: 'Expired', missing: 'Action required',
    action: 'Action required', na: 'Not applicable', unverified: 'Unable to verify' };
  const SOON_DAYS = 60;

  function addMonths(isoDate, months) {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + months, d));
    return dt.toISOString().slice(0, 10);
  }

  function daysBetween(fromIso, toIso) {
    return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86400000);
  }

  // Score 0-100 for one property in one nation, from what the landlord has recorded.
  // Each recorded value is a date (last check), true (done), 'na' (not applicable) or 'unsure'.
  // Days since the rules were last checked by hand (VERIFIED is written like '18 December 2026'). 0 if unreadable.
  function rulesAgeDays(todayIso) {
    const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const m = /^(\d{1,2}) (\w+) (\d{4})$/.exec(RULES.VERIFIED);
    const month = m ? months.indexOf(m[2].toLowerCase()) : -1;
    if (month < 0) return 0;
    const iso = `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return Math.max(0, daysBetween(iso, todayIso));
  }

  // Only legal duties count; not-applicable items are left out; up to date = 1, expiring soon = 0.5, else 0.
  function complianceScore(compliance, todayIso, nation) {
    const c = compliance || {};
    let points = 0, counted = 0;
    const items = NATION_ITEMS(nation).map(item => {
      const v = c[item.key];
      let status = 'missing', expires = '', daysLeft = null, note = '';
      if (v === 'na' && item.canNA) {
        status = 'na';
        // Not applicable "for now" (England register): ask again once a new region opens after it was marked.
        if (Array.isArray(item.naRecheck)) {
          const since = (c.naSince && c.naSince[item.key]) || '';
          const due = item.naRecheck.filter(d => d > since && d <= todayIso).pop();
          if (due) { status = 'unverified'; note = `Another region opened on ${new Date(due + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}: check whether yours is open now`; }
        }
      }
      else if (v === 'unsure') status = 'unverified';
      else if (item.kind === 'yes') status = v === true ? 'ok' : 'missing';
      else if (typeof v === 'string' && DATE_RE.test(v)) {
        expires = addMonths(v, item.months);
        // An electrical report can ask for the next test sooner than the legal maximum.
        const sooner = item.key === 'eicr' ? date(c.eicrNext) : '';
        if (sooner && sooner > v && sooner < expires) expires = sooner;
        daysLeft = daysBetween(todayIso, expires);
        status = daysLeft < 0 ? 'expired' : daysLeft <= SOON_DAYS ? 'soon' : 'ok';
        if (item.key === 'epc' && item.minimum && EPC_BANDS.indexOf(c.epcRating) > EPC_BANDS.indexOf(item.minimum) && status !== 'expired') {
          status = 'action'; note = `Rated ${c.epcRating}: below the minimum ${item.minimum} to let, unless an exemption is registered`;
        }
      }
      if (item.legal && status !== 'na') {
        counted++;
        points += status === 'ok' ? 1 : status === 'soon' ? 0.5 : 0;
      }
      return { ...item, status, expires, daysLeft, note, statusLabel: STATUS_LABEL[status] };
    });
    const score = counted ? Math.round((points / counted) * 100) : 100;
    const level = score >= 90 ? 'great' : score >= 60 ? 'fair' : 'poor';
    return { score, level, items, counted };
  }


  // ---- Tax estimate (UK tax year 6 April to 5 April). Rough guide only, not tax advice. ----
  // Checked against GOV.UK on 30 Oct 2026: MTD for Income Tax thresholds use income before expenses;
  // property allowance is £1,000 and cannot be combined with actual expenses.
  const PROPERTY_ALLOWANCE = 1000;
  // Making Tax Digital starts two tax years after the year whose income is over the limit (GOV.UK, checked 22 Dec 2026):
  // over £50,000 in 2024/25 → April 2026, over £30,000 in 2025/26 → April 2027, over £20,000 in 2026/27 → April 2028.
  // Later years keep the £20,000 limit.
  const MTD_LIMITS = { 2024: 50000, 2025: 30000 };
  function mtdFor(income, startYear) {
    const over = startYear < 2024 ? Infinity : MTD_LIMITS[startYear] || 20000;
    return income > over ? { due: true, from: `6 April ${startYear + 2}`, over } : { due: false };
  }

  function taxYearStart(iso) {
    const y = Number(iso.slice(0, 4));
    return iso.slice(5) >= '04-06' ? y : y - 1;
  }

  function taxYear(startYear) {
    return {
      start: `${startYear}-04-06`, end: `${startYear + 1}-04-05`,
      label: `${startYear}/${String(startYear + 1).slice(2)}`
    };
  }

  // Days in [a, b] (inclusive ISO dates) that overlap [c, d].
  function overlapDays(a, b, c, d) {
    const from = a > c ? a : c, to = b < d ? b : d;
    return to < from ? 0 : daysBetween(from, to) + 1;
  }

  // Mortgage interest (category 'mortgage') is not a deductible cost for individual landlords: it earns a basic-rate
  // (20%) tax credit instead, worked out here on the lower of the interest and the property profit (simplified:
  // HMRC also limits it by income above the personal allowance). The £1,000 property allowance cannot be combined
  // with costs or with that credit, so the estimate uses whichever leaves less tax at the basic rate.
  const FINANCE_CATEGORY = 'mortgage';
  // A property's tenancies, oldest first: past ones (by the day they ended), then the current one.
  function tenanciesOf(p) {
    const past = ((p && p.pastTenants) || []).filter(Boolean).slice().sort((a, b) => String(a.endedOn || '').localeCompare(String(b.endedOn || '')));
    return p && p.tenant ? [...past, p.tenant] : past;
  }
  function rentalEstimate(properties, expenses, startYear) {
    const ty = taxYear(startYear);
    const yearDays = daysBetween(ty.start, ty.end) + 1;
    const inYear = e => e && date(e.date) && e.date >= ty.start && e.date <= ty.end;
    const rows = (properties || []).map(p => {
      // Past tenancies count too: rent earned before a tenant left (or the property was sold) is still this year's income.
      let income = 0, after = '';
      tenanciesOf(p).forEach(t => {
        // With no start date, a tenancy is taken to begin once the one before it ended, so no day is counted twice.
        const leaseFrom = date(t.leaseStart) || after || ty.start;
        // Tenancies run on until they are ended (a fixed-term end date does not stop rent), as in rentLedger.
        const leaseTo = date(t.endedOn) || ty.end;
        // Each rent counts only for the days it applied, so a rise part-way through the year is not backdated.
        const { list } = rentHistoryOf(t);
        const starts = [leaseFrom, ...list.slice(1).map(r => r.from).filter(d => d > leaseFrom && d <= leaseTo)];
        starts.forEach((from, i) => {
          const to = starts[i + 1] ? addDays(starts[i + 1], -1) : leaseTo;
          income += rentAt(t, from) * 12 * overlapDays(ty.start, ty.end, from, to) / yearDays;
        });
        if (date(t.endedOn)) after = addDays(t.endedOn, 1);
      });
      const mine = (expenses || []).filter(e => inYear(e) && e.propertyId === p.id);
      const sum = list => list.reduce((s2, e) => s2 + (Number(e.amount) || 0), 0);
      const finance = sum(mine.filter(e => e.category === FINANCE_CATEGORY));
      const costs = sum(mine.filter(e => e.category !== FINANCE_CATEGORY));
      return { id: p.id, name: p.name, income: Math.round(income), costs: Math.round(costs * 100) / 100, finance: Math.round(finance * 100) / 100 };
    });
    const income = rows.reduce((s2, r) => s2 + r.income, 0);
    const costs = Math.round(rows.reduce((s2, r) => s2 + r.costs, 0) * 100) / 100;
    const finance = Math.round(rows.reduce((s2, r) => s2 + r.finance, 0) * 100) / 100;
    const allowance = Math.min(PROPERTY_ALLOWANCE, income);
    const costProfit = Math.max(0, income - costs);
    const credit = Math.round(0.2 * Math.min(finance, costProfit));
    const useAllowance = (income - allowance) * 0.2 < costProfit * 0.2 - credit;
    const profit = useAllowance ? Math.max(0, income - allowance) : costProfit;
    const less = useAllowance ? 0 : credit;
    const tax = rate => Math.max(0, Math.round(profit * rate - less));
    return {
      taxYear: ty, rows, income, costs, finance, credit: less, useAllowance, profit,
      taxAt: { basic: tax(0.2), higher: tax(0.4), additional: tax(0.45) },
      mtd: mtdFor(income, startYear)
    };
  }

  // HMRC Self Assessment UK property pages (SA105). Box numbers and what goes in each were checked against the
  // 2025-26 form and notes on GOV.UK on 21 Dec 2026. Our grouping of the app's cost categories, not HMRC's:
  // utilities paid for tenants go in box 28 (cost of services, PIM2076), unknown categories in box 29 (other).
  const SA105_VERIFIED = '21 December 2026';
  const SA105_BOXES = {
    20: 'Total rents and other income from property',
    24: 'Rent, rates, insurance and ground rents',
    25: 'Property repairs and maintenance',
    27: 'Legal, management and other professional fees',
    28: 'Costs of services provided, including wages',
    29: 'Other allowable property expenses',
    36: 'Costs of replacing domestic items',
    44: 'Residential property finance costs'
  };
  const SA105_BY_CATEGORY = {
    insurance: 24, rates: 24, repairs: 25, maintenance: 25, fees: 27,
    utilities: 28, other: 29, replacement: 36, mortgage: 44
  };
  function sa105Box(category) {
    return Object.hasOwn(SA105_BY_CATEGORY, String(category)) ? SA105_BY_CATEGORY[category] : 29;
  }

  // Tax years (start years, newest first) that have a recorded payment or cost, always including the current one.
  function taxYearsWithData(payments, expenses, todayIso, max = 7) {
    const now = taxYearStart(todayIso);
    const years = new Set([now]);
    [...(payments || []), ...(expenses || [])].forEach(x => {
      if (x && date(x.date) && x.date <= todayIso) years.add(taxYearStart(x.date));
    });
    return [...years].sort((a, b) => b - a).slice(0, max);
  }

  // Tax-year summary from what was actually recorded: rent received and costs by category, per property.
  // Figures for a tax return or an accountant; the tax itself is not worked out here (see rentalEstimate).
  function taxSummary(properties, expenses, payments, startYear, todayIso) {
    const ty = taxYear(startYear);
    const to = todayIso && todayIso < ty.end ? todayIso : ty.end;
    const round = n => Math.round(n * 100) / 100;
    const rows = (properties || []).map(p => {
      const byCategory = {};
      (expenses || []).filter(e => e && e.propertyId === p.id && date(e.date) && e.date >= ty.start && e.date <= to)
        .forEach(e => { const k = String(e.category || 'other'); byCategory[k] = round((byCategory[k] || 0) + (Number(e.amount) || 0)); });
      // Mortgage interest is listed but kept out of "costs": it is not deducted from rent (see rentalEstimate).
      const costs = round(Object.entries(byCategory).filter(([k]) => k !== FINANCE_CATEGORY).reduce((a, [, b]) => a + b, 0));
      const rent = received(payments, ty.start, to, p.id);
      return { id: p.id, name: p.name, rent, byCategory, costs, finance: byCategory[FINANCE_CATEGORY] || 0, net: round(rent - costs) };
    });
    const rent = round(rows.reduce((a, r) => a + r.rent, 0)), costs = round(rows.reduce((a, r) => a + r.costs, 0));
    const finance = round(rows.reduce((a, r) => a + r.finance, 0));
    // All properties together, by SA105 box (box 20 is rent received as recorded).
    const byBox = { 20: rent };
    rows.forEach(r => Object.entries(r.byCategory).forEach(([k, v]) => { const b = sa105Box(k); byBox[b] = round((byBox[b] || 0) + v); }));
    return { taxYear: ty, to, complete: to === ty.end, rows, rent, costs, finance, net: round(rent - costs), byBox,
      allowanceBetter: Math.min(PROPERTY_ALLOWANCE, rent) > costs };
  }

  // ---- Rent tracking: what was due, what was actually received, and any arrears ----
  // Rent is presumed received on its due date (collectRent adds the payment, marked `auto`), unless the landlord says it wasn't.
  function monthDue(y, m, day) {
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10);
  }
  // Monthly due dates on `day` from `from` (inclusive) to `to` (inclusive).
  function dueDates(from, to, day) {
    if (!date(from) || !date(to) || from > to) return [];
    const out = [];
    let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)) - 1;
    for (let i = 0; i < 600; i++) {
      const d = monthDue(y, m, day);
      if (d > to) break;
      if (d >= from) out.push(d);
      m++; if (m > 11) { m = 0; y++; }
    }
    return out;
  }
  function dueDayOf(t) {
    const n = parseInt(t && t.rentDueDay, 10);
    if (n >= 1 && n <= 31) return n;
    return date(t && t.leaseStart) ? Number(t.leaseStart.slice(8)) : 1;
  }
  // Where tracking starts: the date the landlord chose (stored, so it never moves), else the tenancy start.
  // With neither, rent is not tracked yet: nothing is counted as due.
  // Never before the tenancy starts: a tenant who has not moved in yet owes nothing.
  function rentFromOf(t) {
    const from = date(t && t.rentFrom), lease = date(t && t.leaseStart);
    return (from && lease && lease > from ? lease : from || lease) || null;
  }
  // Rent history: [{ from, amount }], oldest first. The rent on a date is the latest change on or before it.
  function rentHistoryOf(t) {
    const base = parseFloat(t && t.rentAmount) || 0;
    const list = Array.isArray(t && t.rentHistory) ? t.rentHistory.filter(r => r && date(r.from) && parseFloat(r.amount) >= 0)
      .map(r => ({ from: r.from, amount: parseFloat(r.amount) })).sort((a, b) => a.from.localeCompare(b.from)) : [];
    return { base, list };
  }
  // The rent history after an edit. A new amount counts from `from`, replacing anything recorded on or after that day.
  // With the amount unchanged and a date picked by the landlord (`dateEdited`), the last change moves to that date.
  function changeRent(t, amount, from, dateEdited) {
    const { base, list } = rentHistoryOf(t);
    const history = list.length ? list : [{ from: rentFromOf(t) || from, amount: base }];
    if (amount === base && !(dateEdited && history.length > 1)) return t.rentHistory;
    const before = amount === base ? history.slice(0, -1) : history;
    return [...before.filter(r => r.from < from), { from, amount }];
  }
  // Fixes a wrong amount without recording a rent change: the amount in force on `todayIso` (or the first one) is replaced.
  function correctRent(t, amount, todayIso) {
    const { list } = rentHistoryOf(t);
    if (!list.length) return { rentAmount: amount, rentHistory: undefined };
    let at = 0;
    list.forEach((r, i) => { if (r.from <= todayIso) at = i; });
    const history = list.map((r, i) => (i === at ? { ...r, amount } : r));
    return { rentAmount: history[history.length - 1].amount, rentHistory: history };
  }
  // A rent change already recorded but not started yet: { from, amount }, or null.
  function nextRent(t, todayIso) {
    const now = rentAt(t, todayIso);
    return rentHistoryOf(t).list.find(r => r.from > todayIso && r.amount !== now) || null;
  }
  // ---- Rent increase dates, England only (rules.js, RENT_INCREASE) ----
  // Dates the rent went up, oldest first. Cuts do not count.
  function rentRises(t) {
    const { list } = rentHistoryOf(t);
    return list.filter((r, i) => i > 0 && r.amount > list[i - 1].amount).map(r => r.from);
  }
  // The earliest date a new rent can start if the notice is given on `noticeOn`. It must be all of:
  // two months after the notice; a year after the tenancy began; a year after the last rise; the first day of a rental month.
  // A full year is never earlier than the form's 52-week rule, so the date errs on the late (safe) side.
  function earliestRentRise({ noticeOn, leaseStart, lastRise, periodDay }) {
    if (!date(noticeOn) || !date(leaseStart) || leaseStart > noticeOn) return null;
    const { noticeMonths, gapMonths } = RULES.RENT_INCREASE;
    const limits = [
      { why: 'notice', on: addMonths(noticeOn, noticeMonths) },
      { why: 'first-year', on: addMonths(leaseStart, gapMonths) }
    ];
    if (date(lastRise)) limits.push({ why: 'last-rise', on: addMonths(lastRise, gapMonths) });
    const limit = limits.reduce((a, b) => (b.on > a.on ? b : a));
    const day = periodDay >= 1 && periodDay <= 31 ? Math.floor(periodDay) : Number(leaseStart.slice(8));
    const from = dueDates(limit.on, addDays(limit.on, 62), day)[0];
    if (!from) return null;
    // The last day the notice can be given for that start date.
    let noticeBy = addMonths(from, -noticeMonths);
    while (addMonths(noticeBy, noticeMonths) > from) noticeBy = addDays(noticeBy, -1);
    return { from, noticeBy, why: limit.why, limit: limit.on, day };
  }
  function rentAt(t, iso) {
    const { base, list } = rentHistoryOf(t);
    let amount = list.length ? list[0].amount : base;
    for (const r of list) if (r.from <= iso) amount = r.amount;
    return amount;
  }
  // Rent due between two dates (inclusive), using the rent in force on each due date.
  function expectedBetween(t, fromIso, toIso) {
    const start = rentFromOf(t);
    if (!start || !(parseFloat(t && t.rentAmount) > 0)) return 0;
    const ended = date(t && t.endedOn);
    const from = fromIso > start ? fromIso : start;
    const to = ended && ended < toIso ? ended : toIso;
    return Math.round(dueDates(from, to, dueDayOf(t)).reduce((n, d) => n + rentAt(t, d), 0) * 100) / 100;
  }
  // Tenants often pay the first rent before they move in, so untagged payments up to 31 days before a tenancy starts
  // count towards it. Not when tracking starts later than the tenancy (that money paid for earlier, untracked months),
  // and not while the tenant before was still there or still owed rent when they left.
  function countsFrom(p, i, payments, todayIso) {
    const all = tenanciesOf(p), t = all[i], start = rentFromOf(t), lease = date(t && t.leaseStart);
    if (!start || !lease || start > lease) return start;
    let from = addDays(lease, -31);
    const prev = all[i - 1];
    if (prev) {
      if (!date(prev.endedOn)) return start;
      const before = (payments || []).filter(x => x && (x.tenancyId || x.date <= prev.endedOn));
      if (!prev.settled && rentLedger(prev, before, p.id, todayIso, countsFrom(p, i - 1, payments, todayIso)).arrears) return start;
      const free = addDays(prev.endedOn, 1);
      if (free > from) from = free;
    }
    return from < start ? from : start;
  }
  // The current tenancy's ledger, with any rent paid early.
  function currentLedger(p, payments, todayIso) {
    const t = p && p.tenant;
    return rentLedger(t, payments, p && p.id, todayIso, t ? countsFrom(p, tenanciesOf(p).length - 1, payments, todayIso) : null);
  }
  // A fixed-term end date does not stop rent (tenancies roll on as periodic); only an ended tenancy does.
  // `countFrom`: the first day a payment counts, when that is before tracking starts (see countsFrom).
  function rentLedger(tenant, payments, propertyId, todayIso, countFrom) {
    const t = tenant || {};
    const rent = parseFloat(t.rentAmount) || 0;
    const from = rentFromOf(t);
    const day = dueDayOf(t);
    const ended = date(t.endedOn) && t.endedOn < todayIso ? t.endedOn : null;
    const until = ended || todayIso;
    const dues = rent > 0 && from ? dueDates(from, until, day).map(d => ({ d, amount: rentAt(t, d) })) : [];
    const paidList = from ? (payments || []).filter(x => x && x.propertyId === propertyId && date(x.date) && x.date >= (countFrom || from)
      // A payment marked as a former tenant's never pays off anyone else's rent.
      && (!x.tenancyId || x.tenancyId === t.id))
      .sort((a, b) => a.date.localeCompare(b.date)) : [];
    const paid = Math.round(paidList.reduce((s, x) => s + (Number(x.amount) || 0), 0) * 100) / 100;
    const expected = Math.round(dues.reduce((n, x) => n + x.amount, 0) * 100) / 100;
    const balance = Math.round((expected - paid) * 100) / 100;
    // Oldest due date not yet covered by payments (payments pay off the oldest rent first).
    let covered = paid, oldestUnpaid = null;
    for (const x of dues) { if (covered + 0.005 >= x.amount) covered -= x.amount; else { oldestUnpaid = x.d; break; } }
    const nextDue = rent > 0 && from && !ended ? (dueDates(todayIso >= from ? addDays(todayIso, 1) : from, addDays(todayIso > from ? todayIso : from, 62), day)[0] || null) : null;
    // Rent due today is not late until tomorrow.
    const last = dues[dues.length - 1];
    const dueToday = last && last.d === todayIso && !ended && balance > 0.004 ? Math.round(Math.min(balance, last.amount) * 100) / 100 : 0;
    const lastPayment = paidList.length ? paidList[paidList.length - 1] : null;
    return {
      rent, from, day, expected, paid, balance, tracked: !!(rent > 0 && from),
      arrears: balance > 0.004 ? balance : 0,
      dueToday, overdue: balance > 0.004 ? Math.round((balance - dueToday) * 100) / 100 : 0,
      credit: balance < -0.004 ? -balance : 0,
      oldestUnpaid, daysOverdue: oldestUnpaid ? daysBetween(oldestUnpaid, todayIso) : 0,
      nextDue, nextAmount: nextDue ? rentAt(t, nextDue) : 0, lastPayment, dueCount: dues.length
    };
  }
  // Rent that has fallen due since the last look is added as received, so the landlord does nothing in a normal month.
  // `tenant.rentCollectedTo` is the last day already looked at: rent the landlord marks as not received is never added back.
  // Only what is still owed for that month is added (rent paid early counts), and older arrears are left alone.
  // Changes `p.tenant.rentCollectedTo`; returns the payments to add.
  function collectRent(p, payments, todayIso) {
    const t = p && p.tenant, start = rentFromOf(t);
    if (!t || p.letEnded || !(parseFloat(t.rentAmount) > 0) || !start) return [];
    // Tenancies saved before this existed start from today: rent already shown as unpaid stays that way.
    const done = date(t.rentCollectedTo) || addDays(todayIso, -1);
    const added = presumeRent(p, payments, start > done ? start : addDays(done, 1), todayIso);
    if (!t.rentCollectedTo || t.rentCollectedTo < todayIso) t.rentCollectedTo = todayIso;
    return added;
  }
  function presumeRent(p, payments, fromIso, toIso) {
    const list = (payments || []).filter(x => x && x.date <= toIso), added = [];
    dueDates(fromIso, toIso, dueDayOf(p.tenant)).forEach(d => {
      const id = `rent_${p.id}_${d}`;
      const amount = Math.round(Math.min(rentAt(p.tenant, d), currentLedger(p, [...list, ...added], d).balance) * 100) / 100;
      if (amount > 0.004 && !list.some(x => x.id === id)) added.push({ id, propertyId: p.id, date: d, amount, note: '', auto: true });
    });
    return added;
  }
  // After the tenancy is edited: presumed rent follows a corrected amount and start date, and a tracking date set
  // for the first time or moved earlier counts the months since as received. Returns the new payments list.
  function rentEdited(p, old, payments, todayIso) {
    const t = p.tenant, from = rentFromOf(t), before = parseFloat(old && old.rentAmount) > 0 ? rentFromOf(old) : null;
    let list = (payments || []).filter(x => !(x.auto && x.propertyId === p.id && !x.tenancyId && before && from && from > before && x.date >= before && x.date < from))
      .map(x => x.auto && x.propertyId === p.id && before && x.date >= before && x.amount === rentAt(old, x.date) && rentAt(t, x.date) !== x.amount
        ? { ...x, amount: rentAt(t, x.date) } : x);
    if (!from || !(parseFloat(t.rentAmount) > 0) || p.letEnded) return list;
    if (!before) t.rentCollectedTo = addDays(from, -1);
    else if (from < before) list = [...list, ...presumeRent(p, list, from, before <= todayIso ? addDays(before, -1) : todayIso)];
    return [...list, ...collectRent(p, list, todayIso)];
  }
  // The landlord records what really arrived: it takes the place of the presumed payment for that month.
  const RENT_MATCH_DAYS = 20;
  function presumedFor(payments, propertyId, dateIso) {
    const gap = x => Math.abs(daysBetween(x.date, dateIso));
    return (payments || []).filter(x => x && x.auto && x.propertyId === propertyId && gap(x) <= RENT_MATCH_DAYS)
      .sort((a, b) => gap(a) - gap(b))[0] || null;
  }

  // Former tenants of one property who still owe rent, newest first, unless the landlord has stopped chasing it.
  // Payments with no name on them belong to a former tenant only until the next tenancy's rent starts.
  function pastArrears(p, payments, todayIso) {
    const all = tenanciesOf(p);
    return all.map((t, i) => {
      if (t === p.tenant || t.settled) return null;
      const next = all[i + 1], nextStart = next ? countsFrom(p, i + 1, payments, todayIso) : null;
      const mine = (payments || []).filter(x => x && (x.tenancyId || !nextStart || x.date < nextStart));
      return { tenant: t, ledger: rentLedger(t, mine, p.id, todayIso, countsFrom(p, i, payments, todayIso)) };
    }).filter(x => x && x.ledger.arrears > 0).reverse();
  }

  // Ends the current tenancy: it moves to the property's history, and checks done once per tenant
  // (`perTenancy` in rules.js) go back to "not recorded", so the next tenant never inherits them.
  function endTenancy(p, endedOn, id) {
    if (!p || !p.tenant) return p;
    const compliance = { ...(p.compliance || {}) };
    const checks = {}; // kept with the past tenancy, so an ending made by mistake can be undone in full
    PER_TENANCY_KEYS.forEach(k => { if (compliance[k] !== undefined) checks[k] = compliance[k]; delete compliance[k]; });
    // A tenancy that was brought back keeps its id, so payments already marked with it still count.
    // Brought back later, its rent is collected again from the day it was ended.
    const seen = p.tenant.rentCollectedTo > endedOn ? { rentCollectedTo: endedOn } : {};
    return { ...p, tenant: null, compliance, pastTenants: [{ ...p.tenant, ...seen, id: p.tenant.id || id, endedOn, checks }, ...(p.pastTenants || [])].slice(0, 50) };
  }
  // The tenancy that ended last (only while nobody else has moved in).
  function lastEnded(p) {
    return p && !p.tenant && !p.letEnded ? tenanciesOf(p).pop() || null : null;
  }
  // Undo "End tenancy": the last tenancy and its own checks come back as they were.
  function reopenTenancy(p) {
    const t = lastEnded(p);
    if (!t) return p;
    const { endedOn, settled, checks, ...tenant } = t;
    return { ...p, tenant, compliance: { ...(p.compliance || {}), ...(checks || {}) }, pastTenants: p.pastTenants.filter(x => x !== t) };
  }

  // Money actually received between two dates (inclusive), for one property or all.
  function received(payments, fromIso, toIso, propertyId) {
    return Math.round((payments || []).filter(x => x && date(x.date) && x.date >= fromIso && x.date <= toIso &&
      (propertyId == null || x.propertyId === propertyId)).reduce((s, x) => s + (Number(x.amount) || 0), 0) * 100) / 100;
  }

  // ---- Maintenance: issues move from reported to done; urgent ones come first ----
  const ISSUE_STATUS = { open: 'Reported', quoted: 'Quote in', booked: 'Booked', done: 'Done' };
  const ISSUE_PRIORITY = { urgent: 'Urgent', soon: 'Soon', routine: 'Routine' };
  const PRIORITY_RANK = { urgent: 0, soon: 1, routine: 2 };
  function sortIssues(list) {
    return [...(list || [])].sort((a, b) =>
      ((a.status === 'done') - (b.status === 'done')) ||
      ((PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2)) ||
      String(a.reported || '').localeCompare(String(b.reported || '')));
  }
  function issueSummary(list, propertyId, todayIso) {
    const open = (list || []).filter(i => i && i.status !== 'done' && (propertyId == null || i.propertyId === propertyId));
    const urgent = open.filter(i => i.priority === 'urgent');
    const oldest = open.map(i => date(i.reported)).filter(Boolean).sort()[0] || null;
    return { open: open.length, urgent: urgent.length, oldestDays: oldest ? daysBetween(oldest, todayIso) : 0, first: sortIssues(open)[0] || null };
  }
  function cleanIssue(i) {
    const num = v => { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
    return {
      id: i.id, propertyId: idOrNull(i.propertyId), title: text(i.title) || 'Repair', detail: text(i.detail),
      priority: Object.hasOwn(ISSUE_PRIORITY, i.priority) ? i.priority : 'routine',
      status: Object.hasOwn(ISSUE_STATUS, i.status) ? i.status : 'open',
      contractor: text(i.contractor), quote: num(i.quote), cost: num(i.cost),
      reported: date(i.reported), doneOn: date(i.doneOn)
    };
  }

  // ---- Deposits: cap and protection deadline by nation (checked 18 Nov 2026; see rules.js sources) ----
  // England: 5 weeks' rent (6 if annual rent is £50,000 or more), protect within 30 days.
  // Wales: no security-deposit cap found, protect within 30 days. Scotland: 2 months' rent, lodge within
  // 30 working days. Northern Ireland: 1 month's rent, protect within 28 days.
  function addWorkingDays(iso, n) {
    let d = iso, left = n;
    while (left > 0) { d = addDays(d, 1); const wd = new Date(d + 'T00:00:00Z').getUTCDay(); if (wd !== 0 && wd !== 6) left--; }
    return d;
  }
  function depositCheck(nation, tenant, todayIso) {
    const t = tenant || {};
    const amount = parseFloat(t.depositAmount) || 0;
    const rent = rentAt(t, todayIso); // the rent now, not one that starts later
    let cap = null, capText = '';
    if (rent > 0) {
      if (nation === 'england') { const weeks = rent * 12 >= 50000 ? 6 : 5; cap = Math.floor(rent * 12 / 52 * weeks * 100) / 100; capText = `${weeks} weeks’ rent`; }
      else if (nation === 'scotland') { cap = rent * 2; capText = '2 months’ rent'; }
      else if (nation === 'ni') { cap = rent; capText = '1 month’s rent'; }
    }
    const received = date(t.depositReceived);
    const protectedOn = date(t.depositProtected);
    // Scotland counts from the start of the tenancy; England, Wales and NI from receiving the deposit.
    const startScot = date(t.leaseStart) || received;
    const deadline = received ? (nation === 'scotland' ? addWorkingDays(startScot, 30) : addDays(received, nation === 'ni' ? 28 : 30)) : null;
    const deadlineText = nation === 'scotland' ? '30 working days of the tenancy starting (bank holidays not taken off)' : nation === 'ni' ? '28 days' : '30 days';
    return {
      amount, cap, capText, overCap: cap != null && amount > cap + 0.004,
      deadline, deadlineText,
      due: !!(amount > 0 && received && !protectedOn),
      late: !!(deadline && ((protectedOn && protectedOn > deadline) || (!protectedOn && todayIso > deadline))),
      protectedOn
    };
  }

  // ---- Documents: the list lives with the other records; the files themselves stay in this browser's IndexedDB ----
  const DOC_TYPES = {
    gas: 'Gas safety record', eicr: 'Electrical report', epc: 'Energy certificate (EPC)', tenancy: 'Tenancy agreement or terms',
    deposit: 'Deposit certificate', inventory: 'Inventory', id: 'Right to Rent / ID check', licence: 'Licence or registration',
    insurance: 'Insurance', invoice: 'Invoice or receipt', rent: 'Rent payment', photo: 'Photo', other: 'Other'
  };
  // Only PDFs and common photos. No HTML, SVG or other types that could run script when opened.
  const DOC_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
  const MAX_DOC_BYTES = 10 * 1024 * 1024;
  function docFileOk(file) {
    if (!file) return { ok: false, error: 'Choose a file first.' };
    if (!DOC_MIME.includes(file.type)) return { ok: false, error: 'Only PDF files and photos (JPEG, PNG, WebP, HEIC) can be added.' };
    if (file.size > MAX_DOC_BYTES) return { ok: false, error: 'That file is over 10 MB. Try a smaller scan or photo.' };
    if (!file.size) return { ok: false, error: 'That file is empty.' };
    return { ok: true };
  }
  function cleanDoc(d) {
    return {
      id: d.id, propertyId: idOrNull(d.propertyId), name: text(d.name).slice(0, 120) || 'Document',
      type: Object.hasOwn(DOC_TYPES, d.type) ? d.type : 'other', mime: DOC_MIME.includes(d.mime) ? d.mime : '',
      size: Number.isFinite(Number(d.size)) ? Math.max(0, Math.round(Number(d.size))) : 0, added: date(d.added), expires: date(d.expires)
    };
  }

  // ---- CSV for an accountant. Cells that start like a formula are made literal (spreadsheet formula injection). ----
  function csvCell(v) {
    let t = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t;
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function buildCsv(rows) {
    return rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }
  // One line per rent payment and cost in [from, to], oldest first. Money in is positive, money out negative.
  function ledgerRows(properties, payments, expenses, fromIso, toIso) {
    const name = id => { const p = (properties || []).find(x => x.id === id); return p ? p.name : 'Unknown property'; };
    const inRange = d => date(d) && d >= fromIso && d <= toIso;
    const rows = [
      ...(payments || []).filter(x => inRange(x.date)).map(x => [x.date, name(x.propertyId), 'Rent received', 'Rent', x.note || (x.auto ? 'Rent, counted as received on its due date' : 'Rent payment'), (Number(x.amount) || 0).toFixed(2), '20']),
      ...(expenses || []).filter(e => inRange(e.date)).map(e => [e.date, name(e.propertyId), 'Cost', e.category || 'other', e.description || '', (-(Number(e.amount) || 0)).toFixed(2), String(sa105Box(e.category || 'other'))])
    ].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    return [['Date', 'Property', 'Type', 'Category', 'Description', 'Amount (GBP)', 'SA105 box'], ...rows];
  }

  // ---- Making Tax Digital: year-to-date totals for a quarterly update (one UK property business, all properties) ----
  // Labels are HMRC's own category names from the MTD for Income Tax quarterly update direction (checked on GOV.UK
  // 21 Dec 2026), so bridging software can match them. Updates are cumulative, so the totals run from 6 April to today
  // (or the year end). Replacing domestic items (SA105 box 36) is not a quarterly category: it is left out and
  // reported separately for the tax return.
  const MTD_ROWS = [
    ['Total rent', 20],
    ['Rent, rates, insurance and ground rents', 24],
    ['Property repairs and maintenance', 25],
    ['Legal, management and other professional fees', 27],
    ['Costs of services provided, including wages', 28],
    ['Other allowable property expenses', 29],
    ['Residential property finance costs', 44]
  ];
  function mtdTotals(expenses, payments, startYear, todayIso) {
    const s = taxSummary([], [], [], startYear, todayIso);
    const ty = s.taxYear, to = s.to;
    const round = n => Math.round(n * 100) / 100;
    const byBox = { 20: received(payments, ty.start, to) };
    (expenses || []).filter(e => e && date(e.date) && e.date >= ty.start && e.date <= to)
      .forEach(e => { const b = sa105Box(e.category || 'other'); byBox[b] = round((byBox[b] || 0) + (Number(e.amount) || 0)); });
    return { taxYear: ty, from: ty.start, to, complete: to === ty.end,
      rows: MTD_ROWS.map(([label, box]) => [label, byBox[box] || 0]), replacement: byBox[36] || 0 };
  }

  // ---- A small .xlsx file (Office Open XML), written on the device with no library. Text cells use shared
  // strings and numbers are real numbers, which the common spreadsheet readers all accept. ----
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  // Uncompressed ("stored") zip. Fixed 1 Jan 2026 timestamps keep the output repeatable.
  function zipStore(files) {
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    const u16 = n => [n & 0xFF, (n >>> 8) & 0xFF];
    const u32 = n => [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF];
    const DOS_TIME = 0, DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
    files.forEach(([name, text]) => {
      const nameB = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const common = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(DOS_TIME), ...u16(DOS_DATE), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameB.length), ...u16(0)];
      const local = Uint8Array.from([...u32(0x04034b50), ...common]);
      parts.push(local, nameB, data);
      central.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), nameB);
      offset += local.length + nameB.length + data.length;
    });
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const end = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
    const all = [...parts, ...central, end];
    const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
    let at = 0; all.forEach(b => { out.set(b, at); at += b.length; });
    return out;
  }
  const xmlEsc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  // sheets: [{ name, rows: [[text or number, ...], ...] }]
  function buildXlsx(sheets) {
    const strings = [], index = new Map();
    const sid = t => { if (!index.has(t)) { index.set(t, strings.length); strings.push(t); } return index.get(t); };
    const col = i => String.fromCharCode(65 + i);
    const sheetXml = rows => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => {
        const ref = col(ci) + (ri + 1);
        if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
        if (v === null || v === undefined || v === '') return '';
        return `<c r="${ref}" t="s"><v>${sid(String(v))}</v></c>`;
      }).join('') + '</row>').join('') + '</sheetData></worksheet>';
    const sheetFiles = sheets.map((sh, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh.rows)]);
    const NS = 'http://schemas.openxmlformats.org';
    return zipStore([
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>` +
        sheets.map((sh, i) => `<sheet name="${xmlEsc(sh.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS}/package/2006/relationships">` +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="${NS}/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`],
      ...sheetFiles,
      // Written last, once every sheet has added its strings.
      ['xl/sharedStrings.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="${NS}/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">` +
        strings.map(t => `<si><t xml:space="preserve">${xmlEsc(t)}</t></si>`).join('') + '</sst>']
    ]);
  }

  // Monthly repeat for a rent due day: days 29 and 30 fall back to the month's last day when it is shorter.
  function monthlyRule(day) {
    return day >= 31 ? 'FREQ=MONTHLY;BYMONTHDAY=-1' : day === 30 ? 'FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1'
      : day === 29 ? 'FREQ=MONTHLY;BYMONTHDAY=28,29;BYSETPOS=-1' : `FREQ=MONTHLY;BYMONTHDAY=${day}`;
  }

  // ---- Calendar export (iCalendar, RFC 5545) ----
  function icsText(v) {
    return String(v).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
  }

  function buildIcs(events, stampIso) {
    const stamp = stampIso.replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RentUK//Reminders//EN', 'CALSCALE:GREGORIAN'];
    for (const e of events) {
      if (!DATE_RE.test(e.date || '')) continue;
      const day = e.date.replace(/-/g, '');
      const next = addDays(e.date, 1).replace(/-/g, '');
      lines.push('BEGIN:VEVENT', `UID:${icsText(e.uid)}@rentuk`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`, `SUMMARY:${icsText(e.title)}`);
      if (e.description) lines.push(`DESCRIPTION:${icsText(e.description)}`);
      // Only simple monthly repeats are allowed (used for rent due dates).
      if (e.rrule && /^FREQ=MONTHLY;BYMONTHDAY=(-1|[1-9]|1\d|2[0-8]|28,29;BYSETPOS=-1|28,29,30;BYSETPOS=-1)$/.test(e.rrule)) lines.push(`RRULE:${e.rrule}`);
      const alarm = Number.isInteger(e.alarmDays) && e.alarmDays >= 0 && e.alarmDays <= 60 ? e.alarmDays : 14;
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(e.title)}`, `TRIGGER:-P${alarm}D`, 'END:VALARM', 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  function addDays(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }


  // ---- Demo data: made-up records, dated relative to today so the demo never goes stale ----
  function demoData(todayIso) {
    const ago = n => addDays(todayIso, -n);
    const tenant = (name, rent, startAgo) => ({
      name, contact: '07700 900' + String(100 + name.length) + ', ' + name.split(' ')[0].toLowerCase() + '@example.com',
      leaseStart: ago(startAgo), leaseEnd: addDays(ago(startAgo), 365), rentAmount: String(rent),
      rentDueDay: 1, rentFrom: ago(Math.min(startAgo, 95)), rentCollectedTo: todayIso
    });
    const properties = [
      { id: 'demo_maple', name: 'Maple Court flat (demo)', address: '1 Example Road, Sampletown', nation: 'england',
        tenant: tenant('Sam Example', 1150, 120), createdAt: todayIso,
        compliance: { gas: ago(100), eicr: ago(400), epc: ago(1000), epcRating: 'C', deposit: true, alarms: true, rightToRent: true, rraInfo: true, licence: 'na', legionella: true, prsRegister: true, ico: ago(100) } },
      { id: 'demo_oak', name: 'Oak Lane house (demo)', address: '2 Example Lane, Sampletown', nation: 'england',
        tenant: tenant('Alex Sample', 1450, 300), createdAt: todayIso,
        compliance: { gas: ago(350), eicr: ago(1900), epc: ago(2000), epcRating: 'D', deposit: true, alarms: true, rightToRent: true, licence: 'na', legionella: true, prsRegister: 'na', ico: ago(200) } },
      { id: 'demo_station', name: 'Station Road studio (demo)', address: '3 Example Street, Sampletown', nation: 'england',
        tenant: tenant('Jo Test', 795, 30), createdAt: todayIso,
        compliance: { epc: ago(700), deposit: true } }
    ];
    const ty = taxYear(taxYearStart(todayIso)).start;
    const inYear = n => { const d = ago(n); return d < ty ? ty : d; };
    const expenses = [
      ['demo_maple', 'Boiler service', 95, 'maintenance', 60],
      ['demo_maple', 'Landlord insurance', 310, 'insurance', 150],
      ['demo_oak', 'Gutter repair', 240, 'repairs', 40],
      ['demo_oak', 'Landlord insurance', 380, 'insurance', 150],
      ['demo_station', 'Deep clean between tenants', 180, 'other', 35]
    ].map(([propertyId, description, amount, category, n], i) =>
      ({ id: 9000 + i, date: inYear(n), description, amount, category, propertyId }))
      .map(e => e.category === 'insurance' ? setRepeat(e, 'yearly') : e);
    const reminders = [
      { id: 1, name: 'Gas Safety Check', dueDate: addDays(todayIso, 15), type: 'gas', completed: false, propertyId: null },
      { id: 4, name: 'Insurance Renewal', dueDate: addDays(todayIso, 25), type: 'insurance', completed: false, propertyId: null }
    ];
    const aobReminders = [{ id: 9100, name: 'Check smoke alarms', dueDate: addDays(todayIso, 9), completed: false, propertyId: 'demo_oak' }];
    // Made-up rent: Maple and Oak counted as received, Station Road marked as not received for the latest month.
    const payments = [];
    properties.forEach((p, pi) => {
      const dues = dueDates(p.tenant.rentFrom, todayIso, 1);
      dues.forEach((d, i) => {
        if (p.id === 'demo_station' && i === dues.length - 1) return;
        payments.push({ id: 9200 + pi * 20 + i, propertyId: p.id, date: d, amount: Number(p.tenant.rentAmount), note: '', auto: true });
      });
    });
    const issues = [
      { id: 9300, propertyId: 'demo_oak', title: 'Boiler losing pressure', detail: 'Tenant reports radiators cold in the mornings.', priority: 'urgent', status: 'booked', contractor: 'Example Heating Ltd', quote: 180, cost: null, reported: ago(3), doneOn: '' },
      { id: 9301, propertyId: 'demo_oak', title: 'Loose stair handrail', detail: '', priority: 'soon', status: 'open', contractor: '', quote: null, cost: null, reported: ago(6), doneOn: '' },
      { id: 9302, propertyId: 'demo_maple', title: 'Dripping kitchen tap', detail: 'Washer replaced.', priority: 'routine', status: 'done', contractor: 'Sample Plumbing', quote: 60, cost: 55, reported: ago(40), doneOn: ago(34) }
    ];
    return { properties, expenses, reminders, aobReminders, payments, issues, currentPropertyId: 'demo_oak' };
  }

  function cleanCompliance(c) {
    const out = {};
    if (!c || typeof c !== 'object') return out;
    for (const key of ALL_KEYS) {
      const v = c[key];
      if (v === true || v === 'na' || v === 'unsure') out[key] = v;
      else { const d = date(v); if (d) out[key] = d; }
    }
    if (EPC_BANDS.includes(c.epcRating)) out.epcRating = c.epcRating;
    if (date(c.eicrNext) && date(out.eicr)) out.eicrNext = c.eicrNext;
    // When each "not applicable" answer was given (only used for items that are re-asked, such as the England register).
    if (c.naSince && typeof c.naSince === 'object') {
      const since = {};
      for (const key of ALL_KEYS) { const d = date(c.naSince[key]); if (d && out[key] === 'na') since[key] = d; }
      if (Object.keys(since).length) out.naSince = since;
    }
    return out;
  }

  function cleanTenant(t) {
    if (!t || typeof t !== 'object') return null;
    const rent = parseFloat(t.rentAmount);
    const day = parseInt(t.rentDueDay, 10);
    return {
      name: text(t.name), contact: text(t.contact),
      leaseStart: date(t.leaseStart), leaseEnd: date(t.leaseEnd),
      rentAmount: Number.isFinite(rent) && rent >= 0 ? String(rent) : '',
      ...(day >= 1 && day <= 31 ? { rentDueDay: day } : {}),
      ...(date(t.rentFrom) ? { rentFrom: t.rentFrom } : {}),
      ...(date(t.rentCollectedTo) ? { rentCollectedTo: t.rentCollectedTo } : {}),
      ...(Number.isFinite(parseFloat(t.depositAmount)) && parseFloat(t.depositAmount) >= 0 ? { depositAmount: String(parseFloat(t.depositAmount)) } : {}),
      ...(t.depositScheme ? { depositScheme: text(t.depositScheme) } : {}),
      ...(t.depositRef ? { depositRef: text(t.depositRef) } : {}),
      ...(date(t.depositReceived) ? { depositReceived: t.depositReceived } : {}),
      ...(date(t.depositProtected) ? { depositProtected: t.depositProtected } : {}),
      ...(isSafeId(t.id) ? { id: t.id } : {}),
      ...(t.settled === true ? { settled: true } : {}),
      ...(date(t.endedOn) ? { endedOn: t.endedOn } : {}),
      ...(date(t.endedOn) && t.checks && typeof t.checks === 'object' ? { checks: cleanCompliance(Object.fromEntries(PER_TENANCY_KEYS.map(k => [k, t.checks[k]]))) } : {}),
      ...(Array.isArray(t.rentHistory) ? { rentHistory: t.rentHistory.slice(0, 60).filter(r => r && date(r.from) && Number.isFinite(parseFloat(r.amount)) && parseFloat(r.amount) >= 0)
        .map(r => ({ from: r.from, amount: parseFloat(r.amount) })) } : {})
    };
  }

  // A repeat is kept only when every part of it makes sense; otherwise the cost stays as a one-off.
  function cleanRepeat(e) {
    const day = Number(e.repeatDay);
    return typeof e.repeat === 'string' && Object.hasOwn(REPEATS, e.repeat) && isSafeId(e.series) && String(e.series).length <= SERIES_MAX && date(e.date) && date(e.nextOn) && e.nextOn > e.date && Number.isInteger(day) && day >= 1 && day <= 31
      ? { repeat: e.repeat, repeatDay: day, nextOn: e.nextOn } : {};
  }
  // Check and clean an imported backup. Unknown fields are dropped and
  // records with unsafe IDs are skipped, so a crafted file cannot inject script.
  function validateBackup(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'Backup file is not a RentUK backup.' };
    }
    const list = (k) => (Array.isArray(raw[k]) ? raw[k].filter(x => x && typeof x === 'object' && isSafeId(x.id)) : null);
    const props = list('properties'), exps = list('expenses'), rems = list('reminders'), aobs = list('aobReminders'), pays = list('payments'), iss = list('issues'), docs = list('documents');
    if (!props && !exps && !rems && !aobs && !pays && !iss && !docs) {
      return { ok: false, error: 'Backup file has no RentUK data.' };
    }
    const data = {};
    let skipped = ['properties', 'expenses', 'reminders', 'aobReminders', 'payments', 'issues', 'documents']
      .reduce((n, k) => n + (Array.isArray(raw[k]) ? raw[k].length : 0), 0);
    if (props) data.properties = props.map(p => ({
      id: p.id, name: text(p.name) || 'Untitled property', address: text(p.address), nation: nationOf(p),
      tenant: cleanTenant(p.tenant), createdAt: text(p.createdAt),
      ...(date(p.letEnded) ? { letEnded: p.letEnded } : {}),
      ...(Array.isArray(p.pastTenants) ? { pastTenants: p.pastTenants.slice(0, 50).map(cleanTenant).filter(Boolean) } : {}),
      ...(p.compliance ? { compliance: cleanCompliance(p.compliance) } : {})
    }));
    if (exps) data.expenses = exps
      .map(e => ({ id: e.id, date: date(e.date), description: text(e.description),
        amount: parseFloat(e.amount), category: text(e.category), propertyId: idOrNull(e.propertyId),
        ...(isSafeId(e.issueId) ? { issueId: e.issueId } : {}), ...(isSafeId(e.docId) ? { docId: e.docId } : {}),
        ...(isSafeId(e.series) && String(e.series).length <= SERIES_MAX ? { series: e.series } : {}), ...cleanRepeat(e) }))
      .filter(e => Number.isFinite(e.amount));
    if (rems) data.reminders = rems.map(r => ({
      id: r.id, name: text(r.name), dueDate: date(r.dueDate), type: text(r.type),
      completed: r.completed === true, propertyId: idOrNull(r.propertyId)
    }));
    if (aobs) data.aobReminders = aobs.map(a => ({
      id: a.id, name: text(a.name), dueDate: date(a.dueDate), completed: a.completed === true, propertyId: idOrNull(a.propertyId)
    }));
    if (pays) data.payments = pays
      .map(x => ({ id: x.id, propertyId: idOrNull(x.propertyId), date: date(x.date), amount: parseFloat(x.amount), note: text(x.note),
        ...(isSafeId(x.tenancyId) ? { tenancyId: x.tenancyId } : {}), ...(isSafeId(x.docId) ? { docId: x.docId } : {}), ...(x.auto === true ? { auto: true } : {}) }))
      .filter(x => Number.isFinite(x.amount) && x.amount >= 0 && x.date && x.propertyId);
    if (iss) data.issues = iss.map(cleanIssue).filter(i => i.propertyId);
    if (docs) data.documents = docs.map(cleanDoc).filter(d => d.propertyId && d.mime);
    data.currentPropertyId = idOrNull(raw.currentPropertyId);
    for (const k of ['properties', 'expenses', 'reminders', 'aobReminders', 'payments', 'issues', 'documents']) skipped -= data[k] ? data[k].length : 0;
    return { ok: true, data, skipped };
  }

  // Read JSON from storage; a missing, blocked or corrupt value gives the fallback.
  function readJson(storage, key, fallback) {
    try {
      const raw = storage.getItem(key);
      if (raw === null) return fallback;
      const v = JSON.parse(raw);
      return v === null || v === undefined ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  // Stored lists must be arrays of objects; anything else (wrong type, null entries) is dropped so the app still opens.
  function asList(v, fallback) {
    return Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : fallback;
  }

  // Write several keys; returns { ok, reason } instead of throwing when storage is full or blocked.
  function writeAll(storage, entries) {
    try {
      for (const [key, value] of Object.entries(entries)) {
        storage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
      return { ok: true };
    } catch (e) {
      const full = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
      return { ok: false, reason: full ? 'full' : 'unavailable' };
    }
  }

  // Every key RentUK keeps in this browser. Other apps on the same site keep their own keys, so only these are cleared.
  const DATA_KEYS = ['expenses', 'properties', 'reminders', 'aobReminders', 'payments', 'issues', 'documents', 'currentPropertyId', 'rentukInstallHintDismissed', 'rentukLastBackup', 'rentukBackupSnooze', 'rentukAutoBackupAt', 'rentukThanksAt'];

  // Remove all RentUK keys; returns { ok } instead of throwing when storage is blocked.
  function clearAll(storage, keys = DATA_KEYS) {
    try {
      keys.forEach(k => storage.removeItem(k));
      return { ok: true };
    } catch (e) {
      return { ok: false };
    }
  }

  // Pull a phone number and an email out of the one contact field. The email must look like a plain address,
  // so a pasted '?bcc=...' cannot add extra headers to the mailto link.
  function contactWays(text) {
    const value = String(text || '');
    const email = (value.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/) || [])[0] || '';
    const phone = (value.replace(email, '').match(/\+?\d[\d\s()-]{6,}\d/) || [])[0] || '';
    return { email, phone: phone.replace(/[^\d+]/g, '') };
  }

  // True when another tab erased RentUK data, so this tab must reload instead of writing its stale copy back.
  const SAVED_KEYS = ['expenses', 'properties', 'reminders', 'aobReminders', 'payments', 'issues', 'documents', 'currentPropertyId'];
  function erasedElsewhere(e, storage) {
    if (!e || e.storageArea !== storage) return false;
    return e.key === null || (SAVED_KEYS.includes(e.key) && e.newValue === null);
  }

  // Backup reminder: due once there is something to lose, then weekly.
  // Times are milliseconds; 0 means never. "Later" pauses it for a week.
  // No reminder while automatic backup to a file is on and working (computers only).
  const DAY_MS = 86400000;
  const BACKUP_EVERY_DAYS = 7;
  function backupDue(now, hasData, lastBackup, snoozedAt, autoWorking) {
    if (!hasData || autoWorking) return false;
    if (snoozedAt && now - snoozedAt < 7 * DAY_MS) return false;
    return !lastBackup || now - lastBackup >= BACKUP_EVERY_DAYS * DAY_MS;
  }

  // Automatic backup to a file the user picked (Chrome/Edge on computers, File System Access API).
  // supported: the browser has showSaveFilePicker; hasFile: a file handle is kept; permission: 'granted' | 'prompt' | 'denied'.
  // 'off' = not set up, 'on' = writing after each save, 'paused' = needs a tap to resume, 'unsupported' = hidden.
  function autoBackupState(supported, hasFile, permission) {
    if (!supported) return 'unsupported';
    if (!hasFile) return 'off';
    return permission === 'granted' ? 'on' : 'paused';
  }
  // Only write when it is on and there is something to keep, so an empty app never overwrites a good backup.
  function autoBackupShouldWrite(state, hasData) {
    return state === 'on' && !!hasData;
  }

  // Thank-you note with the Ko-fi link after a win (a report, move-in pack or tax summary made).
  // At most once a week, so it never nags. 0 means never shown.
  function thanksDue(now, lastShown) {
    return !lastShown || now - lastShown >= 7 * DAY_MS;
  }

  // ---- Optional password on a backup file (off by default) ----
  // AES-256-GCM, key from the password with PBKDF2-SHA-256. Done on the device with the browser's own Web Crypto;
  // the password is never stored or sent anywhere. A forgotten password cannot be recovered by anyone.
  const BACKUP_KDF_ROUNDS = 600000;
  const subtle = () => (root.crypto || globalThis.crypto).subtle;
  const b64 = bytes => { let t = ''; new Uint8Array(bytes).forEach(b => { t += String.fromCharCode(b); }); return btoa(t); };
  const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  async function backupKey(password, salt, rounds) {
    const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const isLockedBackup = o => !!o && typeof o === 'object' && o.rentukLocked === 1;
  async function lockBackup(jsonText, password, rounds = BACKUP_KDF_ROUNDS) {
    const c = root.crypto || globalThis.crypto;
    const salt = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
    const data = await subtle().encrypt({ name: 'AES-GCM', iv }, await backupKey(password, salt, rounds), new TextEncoder().encode(jsonText));
    return JSON.stringify({ rentukLocked: 1, note: 'RentUK backup protected with a password. Restore it in RentUK: Menu, Your data.', kdf: 'PBKDF2-SHA-256', rounds, salt: b64(salt), iv: b64(iv), data: b64(data) });
  }
  // Returns the backup text, or throws if the password is wrong or the file is damaged.
  async function unlockBackup(locked, password) {
    const rounds = Number(locked.rounds);
    if (!isLockedBackup(locked) || locked.kdf !== 'PBKDF2-SHA-256' || !(rounds >= 1 && rounds <= 5000000)) throw new Error('not a RentUK protected backup');
    const key = await backupKey(password, unb64(String(locked.salt)), rounds);
    return new TextDecoder().decode(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(String(locked.iv)) }, key, unb64(String(locked.data))));
  }

  // ---- Repeating costs ----
  // The newest cost of a series carries the plan: `repeat` (how often), `nextOn` (date of the next one) and `repeatDay`
  // (day of the month it was set up on, so 31 Jan gives 28 Feb, then 31 Mar). `series` links the costs together.
  // Costs are only ever added up to today, never ahead, so the tax figures hold nothing that has not been paid yet.
  const REPEATS = { monthly: 1, quarterly: 3, yearly: 12 };
  const SERIES_MAX = 40; // leaves room for a date, as each copy's id is its series plus its date
  const REPEAT_MAX = 100; // most costs one repeat may add at once (about eight years of monthly ones)
  function nextRepeat(fromIso, repeat, day) {
    const first = addMonths(fromIso.slice(0, 8) + '01', REPEATS[repeat]);
    const last = Number(addDays(addMonths(first, 1), -1).slice(8));
    return first.slice(0, 8) + String(Math.min(day || Number(fromIso.slice(8)), last)).padStart(2, '0');
  }
  // Dates that fall due up to today (one more than REPEAT_MAX means too many), and the one after them.
  function repeatDates(nextOn, repeat, day, todayIso) {
    const due = [];
    let next = nextOn;
    while (next <= todayIso && due.length <= REPEAT_MAX) { due.push(next); next = nextRepeat(next, repeat, day); }
    return { due, next };
  }
  function setRepeat(cost, repeat) {
    if (!Object.hasOwn(REPEATS, repeat)) return stopRepeat(cost);
    const repeatDay = Number(cost.date.slice(8));
    return Object.assign(cost, { repeat, repeatDay, nextOn: nextRepeat(cost.date, repeat, repeatDay), series: cost.series || `s${cost.id}`.replace(/[^\w-]/g, '').slice(0, SERIES_MAX) });
  }
  function stopRepeat(cost) { delete cost.repeat; delete cost.repeatDay; delete cost.nextOn; return cost; }
  const seriesOf = (expenses, cost) => cost && cost.series ? expenses.filter(e => e.series === cost.series) : cost ? [cost] : [];
  // Add every repeat that has fallen due. `skip` is a Set of property ids whose costs do not repeat (no longer let).
  function addDueRepeats(expenses, todayIso, skip = new Set()) {
    const list = expenses.slice(), added = [];
    expenses.filter(e => e.repeat && e.nextOn && !skip.has(e.propertyId)).forEach(e => {
      const { repeat, repeatDay, series } = e;
      const { due, next } = repeatDates(e.nextOn, repeat, repeatDay, todayIso);
      if (!due.length || due.length > REPEAT_MAX) return;
      const copies = due.map(date => ({ id: `${series}_${date}`, date, description: e.description, amount: e.amount, category: e.category, propertyId: e.propertyId, series }))
        .filter(c => !list.some(x => x.id === c.id));
      stopRepeat(e);
      Object.assign(copies[copies.length - 1] || e, { repeat, repeatDay, nextOn: next });
      list.push(...copies); added.push(...copies);
    });
    return { list, added };
  }
  // Delete costs. If the one carrying the plan goes, the newest one left in its series takes it over.
  function removeCosts(expenses, gone) {
    const left = expenses.filter(e => !gone.includes(e));
    gone.filter(e => e.repeat).forEach(({ repeat, repeatDay, nextOn, series }) => {
      const heir = newestOf(left.filter(e => e.series === series));
      if (heir) Object.assign(heir, { repeat, repeatDay, nextOn });
    });
    return left;
  }
  const newestOf = list => list.reduce((a, e) => !a || String(e.date) >= String(a.date) ? e : a, null);

  // Every phone number in the contact box (joint tenants often share it), up to four.
  function phonesIn(text) {
    const rest = String(text || '').replace(/[^\s,;]+@[^\s,;]+/g, ' ')
      .replace(/\s+(?=(?:0|\+)\d{9})/g, ', '); // two numbers with only a space between them
    return [...new Set((rest.match(/\+?\d[\d\s()-]{6,}\d/g) || []).map(n => n.replace(/[^\d+]/g, '')).filter(n => n.length <= 15))].slice(0, 4);
  }
  const RentUKLib = { collectRent, rentEdited, presumedFor, REPEATS, REPEAT_MAX, nextRepeat, repeatDates, setRepeat, stopRepeat, seriesOf, addDueRepeats, removeCosts, newestOf, phonesIn, correctRent, nextRent, lastEnded, reopenTenancy, currentLedger, RENT_INCREASE: RULES.RENT_INCREASE, rentRises, earliestRentRise, tenanciesOf, pastArrears, endTenancy, PER_TENANCY_KEYS, isLockedBackup, lockBackup, unlockBackup, changeRent, rentAt, expectedBetween, monthlyRule, DOC_TYPES, DOC_MIME, MAX_DOC_BYTES, docFileOk, cleanDoc, depositCheck, addWorkingDays, cleanTenant, STATUS_LABEL, EPC_BANDS, NATION_ITEMS, RULES_VERIFIED: RULES.VERIFIED, rulesAgeDays, UPCOMING: n => (RULES.NATION_RULES[n] || RULES.NATION_RULES.england).upcoming, buildCsv, ledgerRows, ISSUE_STATUS, ISSUE_PRIORITY, sortIssues, issueSummary, cleanIssue, dueDates, rentLedger, received, dueDayOf, NATIONS, nationOf, datesFor, backupDue, BACKUP_EVERY_DAYS, autoBackupState, autoBackupShouldWrite, thanksDue, escapeHtml, isSafeId, validateBackup, readJson, writeAll, DATA_KEYS, clearAll, erasedElsewhere, contactWays, asList,
    COMPLIANCE_ITEMS, complianceScore, cleanCompliance,
    taxYearStart, taxYear, rentalEstimate, taxSummary, taxYearsWithData, sa105Box, SA105_BOXES, SA105_VERIFIED, mtdTotals, buildXlsx, crc32, buildIcs, demoData, MAX_BACKUP_BYTES: 5 * 1024 * 1024 };

  if (typeof module !== 'undefined' && module.exports) module.exports = RentUKLib;
  else root.RentUKLib = RentUKLib;
})(typeof window !== 'undefined' ? window : globalThis);
