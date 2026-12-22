// Reads an uploaded receipt, invoice, rent payment or certificate on this device, so its details can be filled in.
// Nothing is sent anywhere: the PDF reader and the photo reader are this site's own files (see reader/README.md).
// `understand(text, ctx)` is plain logic (unit tested); `readFile(file)` needs a browser.
// It only suggests: the landlord always checks the details before anything is saved.
(function (root) {
  'use strict';

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const pad = n => String(n).padStart(2, '0');

  // ---- Money ----
  // £1,234.56, £95, 95.00. A number with neither a pound sign nor pence is not treated as money.
  function moneyIn(line) {
    const out = [];
    const re = /(£\s?|GBP\s?)?(?<![\d.,/])(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?(?![\d/]|[.,]\d|\s?%)/gi;
    for (const m of line.matchAll(re)) {
      if (!m[1] && !m[3]) continue;
      const n = parseFloat(m[2].replace(/,/g, '') + (m[3] || ''));
      if (n > 0 && n < 1000000) out.push(n);
    }
    return out;
  }
  const TOTAL = /\btotal\b|\bamount (?:due|payable|paid|charged)\b|\bbalance due\b/i;
  const NOT_TOTAL = /sub.?total|\bnet\b|\bex(?:cl\w*)?\b\.?|total (?:vat|tax|discount|hours|savings?)|(?:vat|tax) total|before vat|previous|brought forward/i;
  // The whole bill: the largest figure beside a "total" label, else the largest figure on the page (`sure: false`).
  function totalIn(lines) {
    const labelled = [];
    lines.forEach((line, i) => {
      if (!TOTAL.test(line) || NOT_TOTAL.test(line)) return;
      const here = moneyIn(line);
      if (here.length) return labelled.push(...here);
      // A label on its own line: the figure is usually on one of the next two lines.
      if (line.split(/\s+/).length > 4 || /qty|quantity|price|description|rate/i.test(line)) return;
      const next = lines.slice(i + 1, i + 3).map(moneyIn).find(x => x.length);
      if (next) labelled.push(next[0]);
    });
    if (labelled.length) return { amount: Math.max(...labelled), sure: true };
    const all = lines.filter(l => !/balance|public liability|cover|insured/i.test(l)).flatMap(moneyIn);
    return all.length ? { amount: Math.max(...all), sure: false } : { amount: null, sure: false };
  }

  // A mortgage paper's yearly interest: the only part that counts for tax. Null when the paper doesn't clearly say.
  function interestIn(lines) {
    const found = [];
    lines.forEach((line, i) => {
      if (!/\binterest\b/i.test(line) || /interest.?only|interest rate|rate of interest/i.test(line)) return;
      const total = /total/i.test(line) || /interest (?:charged|paid|payable) (?:in|during|for|this)/i.test(line);
      // Only the figure after the word "interest": a line can also hold the payment and the balance.
      const after = moneyIn(line.slice(line.search(/\binterest\b/i)));
      const next = !moneyIn(line).length && line.split(/\s+/).length <= 6 ? moneyIn(lines[i + 1] || '') : [];
      const n = after.length ? after[0] : next.length === 1 ? next[0] : null;
      if (n) found.push({ n, total });
    });
    const best = found.some(f => f.total) ? found.filter(f => f.total) : found;
    return best.length && best.every(f => f.n === best[0].n) ? best[0].n : null;
  }

  // ---- Dates (UK order: day, month, year) ----
  function iso(y, m, d) {
    y = Number(y); m = Number(m); d = Number(d);
    if (y < 100) y += 2000;
    const t = new Date(Date.UTC(y, m - 1, d));
    if (y < 2000 || y > 2100 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return '';
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  // Every date in the text with the words just before it, which say what kind of date it is.
  function datesIn(lines, today) {
    const out = [];
    const mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
    const forms = [
      [/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/gi, m => iso(m[1], m[2], m[3])],
      [/(?<![\d./-])(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(\d{4}|\d{2})(?![\d/])/g, m => iso(m[3], m[2], m[1])],
      [new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+(?:of\\s+)?${mon},?[\\s-]+(\\d{4}|\\d{2})(?![\\d:])`, 'gi'), m => iso(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1])],
      [new RegExp(`\\b${mon}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)`, 'gi'), m => iso(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2])],
      // Bank apps often leave the year out: take the most recent one that isn't in the future.
      [new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s+${mon}(?![a-z])(?!,?[\\s-]+\\d{2,4}(?![\\d:]))`, 'gi'), m => {
        const mm = MONTHS.indexOf(m[2].toLowerCase()) + 1, y = Number(today.slice(0, 4));
        const d = iso(y, mm, m[1]);
        return d && d > today ? iso(y - 1, mm, m[1]) : d;
      }]
    ];
    lines.forEach((line, i) => {
      const found = [];
      for (const [re, make] of forms) for (const m of line.matchAll(re)) { const date = make(m); if (date) found.push({ at: m.index, end: m.index + m[0].length, date }); }
      found.sort((a, b) => a.at - b.at);
      found.forEach((f, k) => {
        const before = line.slice(k ? found[k - 1].end : 0, f.at).trim();
        out.push({ date: f.date, label: (before || (k ? '' : lines[i - 1] || '')).slice(-40).toLowerCase() });
      });
    });
    return out;
  }
  const BAD_DATE = /\bdue\b|expir|until|renew|\bnext\b|birth|\bdob\b|pay by|payable by|\bto$|\bfrom$|period|start|valid|before/;
  // The best date for the record: one with a fitting label, else the first with no off-putting label. Never in the future.
  function pickDate(lines, today, good) {
    const past = datesIn(lines, today).filter(d => d.date <= today);
    const hit = past.find(d => good.test(d.label) && !BAD_DATE.test(d.label)) || past.find(d => !BAD_DATE.test(d.label));
    return hit ? hit.date : '';
  }

  // ---- What kind of paper is it? ----
  const BILL = /\binvoice\b|amount due|total due|balance due|sub.?total|\bvat (?:no|reg)|order (?:number|confirmation)|till receipt|\bcash sale\b/;
  // A refund or credit note says so in a short line of its own; small print about refunds doesn't count.
  const REFUND = /\bcredit note\b|\brefund (?:against|issued|total|amount|receipt|processed|note)\b|\btotal (?:refund(?:ed)?|credit)\b(?! card)|you(?:'ve| have) been refunded/i;
  const isRefund = lines => lines.some(l => REFUND.test(l) && l.split(/\s+/).length <= 10 && !/\b(?:will|may|can|be|if|no refund|policy)\b/i.test(l));
  const CERTS = [
    ['epc', /energy performance certificate/],
    ['eicr', /electrical installation condition report|\beicr\b/],
    ['gas', /gas safety (?:record|certificate|report)|\bcp ?12\b/]
  ];
  const DEPOSIT = /deposit (?:protection )?certificate|certificate of (?:deposit )?protection|deposit (?:is|has been|was) (?:now )?(?:protected|registered)/;
  const AGREEMENT = /tenancy agreement|assured (?:shorthold|periodic) tenancy|occupation contract|private residential tenancy/;
  const STATEMENT = /(?:landlord|rental|rent|client) statement|statement (?:to|for) landlord|(?:net|balance|paid|payment) to landlord/;
  const POLICY = /policy schedule|certificate of insurance|statement of insurance|insurance schedule/;
  const RENT = /rent (?:receipt|received|payment)|receipt for rent|payment of rent/;
  const TRANSFER = /(?:payment|transfer|money|funds) (?:received|sent|complete|successful|in\b)|(?:you.{0,3}ve |you )?(?:received|sent|paid)\b|faster payment|standing order|paid in|bank transfer|bank credit/;
  const CATEGORIES = [
    ['mortgage', /\bmortgage\b/],
    ['insurance', /(?:landlord|buildings|contents|property|rent guarantee)(?:'s|s)?(?: and contents)? insurance|policy (?:number|schedule)|insurance (?:premium|schedule)/],
    ['rates', /council tax|business rates|ground rent|service charge/],
    ['repairs', /repair|call.?out|\bfix(?:ed|ing)?\b|\bleak|replacement part|emergency/],
    ['maintenance', /servic(?:e|ing) (?:of |to )?(?:the )?boiler|boiler service|annual service|gas safety|\beicr\b|electrical inspection|clean|garden|paint|decorat|pest|chimney|\bpat test/],
    ['fees', /letting(?:s)? agent|management fee|letting fee|solicitor|legal fee|legal services|accountan|referencing|inventory (?:service|clerk|report)|deposit protection fee/],
    ['replacement', /washing machine|fridge|freezer|cooker|\boven\b|dishwasher|mattress|\bsofa\b|wardrobe|carpet|curtain|\bbed\b/],
    ['utilities', /\bkwh\b|electricity|water (?:bill|services|charges)|wastewater|broadband|\benergy bill/],
    ['repairs', /plumb|roof|gutter|electrician|heating|builder|diy/] // a trade's name alone is the weakest clue
  ];
  const SCHEMES = [['SafeDeposits Scotland', /safe ?deposits scotland/], ['Letting Protection Service Scotland', /letting protection service scotland/],
    ['TDS Northern Ireland', /tds northern ireland/], ['mydeposits', /my ?deposits/], ['DPS', /deposit protection service|\bdps\b/], ['TDS', /tenancy deposit scheme|\btds\b/]];

  // Who the bill is from: the first company-looking line, else the first line that reads like a name.
  function supplierIn(lines) {
    const tidy = l => l.replace(/^(?:from|supplier|merchant|seller)\s*:?\s*/i, '').replace(/\s*(?:sales |tax |vat )?(?:invoice|receipt)\b.*$/i, '').replace(/[|_~*#=<>{}\[\]\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const top = lines.slice(0, 12).filter(l => !/^(?:bill|invoice|sold|deliver(?:ed)?|ship)\w* to\b|^to:|landlord:|customer/i.test(l)).map(tidy);
    const company = top.find(l => /\b(?:ltd|limited|llp|plc|& sons?|& co)\b/i.test(l));
    if (company) return company.replace(/^(.*?\b(?:ltd|limited|llp|plc|& sons?|& co)\b\.?).*$/i, '$1');
    return top.find(l => /^[A-Za-z]/.test(l) && (l.match(/[A-Za-z]/g) || []).length >= 4 && !/\d{2}|@|www|http|\b(?:date|number|page|total|description|paid|tel|phone|thank|copy|amount)\b/i.test(l)) || '';
  }

  const squash = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const postcodeOf = s => { const m = String(s || '').toUpperCase().match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/); return m ? squash(m[0]) : ''; };

  // ctx: { today, rent, tenant, properties: [{ id, address }], fileName, isImage }
  // Returns suggestions only: { type, amount, date, supplier, category, rating, next, scheme, ref, propertyId, notes }.
  // `notes` are codes the app turns into plain-English cautions. `keepOnly` means: file it, but add nothing.
  function understand(text, ctx) {
    const today = ctx.today;
    const lines = String(text || '').replace(/[’‘]/g, "'").split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const all = lines.join('\n').toLowerCase(), flat = all.replace(/\n/g, ' ');
    const out = { type: '', amount: null, date: '', supplier: '', category: '', rating: '', next: '', scheme: '', ref: '', propertyId: null, notes: [], keepOnly: false };

    // Which property: only when the paper shows the postcode of exactly one of them.
    const seen = squash(all);
    const matches = (ctx.properties || []).filter(p => { const c = postcodeOf(p.address); return c && seen.includes(c); });
    if (matches.length === 1) out.propertyId = matches[0].id;

    const refund = isRefund(lines) && !AGREEMENT.test(flat) && !DEPOSIT.test(flat);
    const bill = refund || BILL.test(flat);
    const cert = !bill && CERTS.find(([, re]) => re.test(flat));
    const total = totalIn(lines);
    const rent = Number(ctx.rent) || 0;
    const amounts = lines.flatMap(moneyIn);
    const tenantWords = String(ctx.tenant || '').toLowerCase().split(/\s+/).filter(w => w.length > 2);
    const tenantSeen = tenantWords.length > 0 && new RegExp(`(?<![a-z])${tenantWords[tenantWords.length - 1].replace(/[^a-z0-9]/g, '.')}(?![a-z])`).test(flat);

    if (cert) {
      out.type = cert[0];
      out.date = pickDate(lines, today, out.type === 'epc' ? /assessment|certificate|issued?/ : /inspect|test|check|issued?|carried out|complet|\bdate\b/);
      if (out.type === 'epc') { const m = lines.join(' ').match(/[Rr]ating(?: is)?\s*:?\s+([A-G])\b/); if (m) out.rating = m[1]; }
      if (out.type === 'eicr') {
        const retest = datesIn(lines, today).find(d => /next (?:inspect|test|due|periodic)|re-?inspect|re-?test/.test(d.label) && out.date && d.date > out.date);
        if (retest) out.next = retest.date;
        if (/\bunsatisfactory\b/.test(flat)) { out.notes.push('unsatisfactory'); out.keepOnly = !/(?<!un)\bsatisfactory\b/.test(flat); }
      }
      return out;
    }
    if (!bill && DEPOSIT.test(flat)) {
      out.type = 'deposit';
      const near = lines.findIndex(l => /deposit (?:amount|value)|amount (?:of deposit|protected)|deposit.*£/i.test(l));
      const m = near < 0 ? [] : moneyIn(lines[near]).concat(moneyIn(lines[near + 1] || ''));
      out.amount = m[0] || total.amount;
      out.date = pickDate(lines, today, /protect|registered|certificate/);
      const s = SCHEMES.find(([, re]) => re.test(flat)); if (s) out.scheme = s[0];
      const r = lines.join('\n').match(/(?:deposit id|certificate (?:number|no\.?)|reference(?: number)?|\bref\b\.?|deposit (?:number|account))\s*[:#]?\s*([A-Z0-9][A-Z0-9/-]{4,30})/i);
      if (r && /\d/.test(r[1])) out.ref = r[1];
      return out;
    }
    if (!bill && AGREEMENT.test(flat)) { out.type = 'tenancy'; return out; }
    if (STATEMENT.test(flat)) { out.type = 'other'; out.keepOnly = true; out.notes.push('statement'); return out; }

    // Rent: says so, or a payment that matches the tenant's name or the exact monthly rent.
    const rentHit = rent > 0 && amounts.includes(rent);
    if (!bill && (RENT.test(flat) || (TRANSFER.test(flat) && (rentHit || tenantSeen || /\brent\b|received from|payment received/.test(flat))))) {
      out.type = 'rent';
      out.amount = rentHit ? rent : total.amount;
      if (!rentHit && !total.sure && amounts.length > 1) out.notes.push('amount');
      out.date = pickDate(lines, today, /\bdate\b|paid|received|sent|on$/);
      return out;
    }

    const policy = !bill && POLICY.test(flat);
    if (bill || policy || total.sure || /\breceipt\b/.test(flat)) {
      out.type = policy ? 'insurance' : 'invoice';
      out.amount = total.amount;
      if (total.amount && !total.sure) out.notes.push('amount');
      out.date = pickDate(lines, today, /invoice date|issued?|tax point|paid|\bdate\b/);
      out.supplier = supplierIn(lines);
      const c = CATEGORIES.find(([, re]) => re.test(flat));
      out.category = policy ? 'insurance' : c ? c[0] : 'other';
      if (out.category === 'mortgage') { out.amount = interestIn(lines); out.notes = ['mortgage']; }
      if (refund) { out.keepOnly = true; out.notes = ['refund']; }
      return out;
    }
    return out;
  }

  // Before (or without) reading: a guess from the file name alone.
  function guessFromName(name, isImage) {
    const n = String(name || '');
    return /invoice|receipt|\bbill\b/i.test(n) ? 'invoice' : /gas|cp12/i.test(n) ? 'gas' : /eicr|electric/i.test(n) ? 'eicr' : /epc|energy/i.test(n) ? 'epc'
      : /deposit/i.test(n) ? 'deposit' : /\brent\b|payment/i.test(n) ? 'rent' : /tenan|agreement|contract/i.test(n) ? 'tenancy'
      : /inventory/i.test(n) ? 'inventory' : /insur|policy/i.test(n) ? 'insurance' : isImage ? 'photo' : 'other';
  }

  // The same amount already recorded for this property around the same day (e.g. typed in earlier, or uploaded twice).
  function alreadyRecorded(list, propertyId, amount, date) {
    if (!(amount > 0) || !date) return null;
    const day = s => Date.parse(s + 'T00:00:00Z') / 86400000;
    return (list || []).find(x => x.propertyId === propertyId && Math.abs(Number(x.amount) - amount) < 0.005 && x.date && Math.abs(day(x.date) - day(date)) <= 7) || null;
  }

  // ---- Getting the words out of the file (browser only) ----
  const at = f => new URL('reader/' + f, root.document.baseURI).href;
  const MAX_PAGES = 4, MAX_SIDE = 2200;
  let ocr = null, script = null;

  function loadOcr() {
    if (!script) script = new Promise((resolve, reject) => {
      const s = root.document.createElement('script');
      s.src = at('tesseract.min.js'); s.onload = resolve;
      s.onerror = () => { script = null; s.remove(); reject(new Error('Reader not available')); };
      root.document.head.appendChild(s);
    });
    return script;
  }
  async function photoText(canvas) {
    await loadOcr();
    // Kept for the next document; a failed start is forgotten so it can be tried again.
    if (!ocr) ocr = new Promise((resolve, reject) => {
      root.Tesseract.createWorker('eng', 1, {
        workerPath: at('worker.min.js'), corePath: at('tesseract-core-simd-lstm.wasm.js'), langPath: at('').replace(/\/$/, ''),
        workerBlobURL: false, cacheMethod: 'none', errorHandler: reject
      }).then(resolve, reject);
    }).catch(e => { ocr = null; throw e; });
    const worker = await ocr;
    return (await worker.recognize(canvas)).data.text;
  }
  function canvasOf(w, h, max) {
    const k = Math.min(max, MAX_SIDE / Math.max(w, h));
    const c = root.document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    return { c, g, k };
  }
  async function pdfText(file) {
    const pdfjs = await import(at('pdf.min.mjs'));
    pdfjs.GlobalWorkerOptions.workerSrc = at('pdf.worker.min.mjs');
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: at(''), isEvalSupported: false });
    try {
      const doc = await task.promise;
      let text = '';
      const pages = Math.min(doc.numPages, MAX_PAGES);
      for (let n = 1; n <= pages; n++) text += rowsOf((await (await doc.getPage(n)).getTextContent()).items) + '\n';
      if (text.replace(/\s/g, '').length >= 40) return text;
      // A scan: no words inside, so read the first two pages as pictures.
      text = '';
      for (let n = 1; n <= Math.min(pages, 2); n++) {
        const page = await doc.getPage(n), size = page.getViewport({ scale: 1 });
        const { c, g, k } = canvasOf(size.width, size.height, 3);
        await page.render({ canvasContext: g, canvas: c, viewport: page.getViewport({ scale: k }) }).promise;
        text += await photoText(c) + '\n';
      }
      return text;
    } finally { task.destroy(); }
  }
  // PDF text comes in loose pieces: put pieces at the same height back on one line, left to right.
  function rowsOf(items) {
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      const row = rows.find(r => Math.abs(r.y - y) < 3);
      if (row) row.parts.push([x, it.str]); else rows.push({ y, parts: [[x, it.str]] });
    }
    return rows.sort((a, b) => b.y - a.y).map(r => r.parts.sort((a, b) => a[0] - b[0]).map(p => p[1]).join(' ')).join('\n');
  }
  async function readFile(file) {
    if (file.type === 'application/pdf') return pdfText(file);
    const img = await root.createImageBitmap(file); // HEIC opens on Apple devices only; elsewhere this fails and the form is filled in by hand
    const { c, g } = canvasOf(img.width, img.height, 2);
    g.drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    return photoText(c);
  }

  const api = { understand, guessFromName, alreadyRecorded, moneyIn, totalIn, datesIn, rowsOf, readFile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RentUKReader = api;
})(typeof window !== 'undefined' ? window : globalThis);
