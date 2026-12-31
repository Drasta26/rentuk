// Wait for DOM to be fully loaded before running app
document.addEventListener('DOMContentLoaded', function() {
  // Never run inside another site's frame (GitHub Pages can't send a frame-blocking header, so the app refuses instead).
  let framed = true;
  try { framed = window.top !== window.self; } catch (e) { framed = true; }
  if (framed) {
    document.body.innerHTML = '<p style="padding:24px;text-align:center;font:16px system-ui,sans-serif">RentUK only runs on its own page. <a href="https://rentuk.bimuti.com/" target="_top" rel="noopener">Open RentUK</a></p>';
    return;
  }
  const esc = window.RentUKLib.escapeHtml;
  const NB = '\u00a0'; // a space that never breaks, so a date or “· 5 days left” is not split over two lines
  // Today's date on this device's clock (so BST evenings are not counted as tomorrow or yesterday).
  const localIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const { readJson, writeAll, asList } = window.RentUKLib;
  // localStorage itself can throw (e.g. blocked in some private modes), so fall back to an in-memory store.
  const memoryStore = () => {
    const mem = {};
    return { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  };
  // Demo mode (?demo): made-up data in memory only, so the visitor's real data is never touched.
  // A first visit (nothing saved yet) opens a simple welcome page; "See an example" opens the demo.
  const params = new URLSearchParams(location.search);
  let store;
  try { store = window.localStorage; store.getItem('_'); } catch (e) { store = null; }
  const hasRealData = !!store && asList(readJson(store, 'properties', []), []).length > 0;
  const isDemo = params.has('demo');
  const storageMissing = !store && !isDemo;
  if (!store || isDemo) store = memoryStore();
  if (isDemo) writeAll(store, window.RentUKLib.demoData(localIso()));
  let storageWarned = false;
  // Data storage: this browser's localStorage only. Nothing is sent to any server.
  let expenses = asList(readJson(store, 'expenses', []), []);
  let properties = asList(readJson(store, 'properties', []), []);
  let currentPropertyId = store.getItem('currentPropertyId') || null;
  let reminders = asList(readJson(store, 'reminders', null), null) || [
    { id: 1, name: 'Gas Safety Check', dueDate: '', type: 'gas', completed: false, propertyId: null },
    { id: 2, name: 'Boiler Service', dueDate: '', type: 'maintenance', completed: false, propertyId: null },
    { id: 3, name: 'Electrical Safety Check', dueDate: '', type: 'electrical', completed: false, propertyId: null },
    { id: 4, name: 'Insurance Renewal', dueDate: '', type: 'insurance', completed: false, propertyId: null },
    { id: 5, name: 'EPC Renewal', dueDate: '', type: 'epc', completed: false, propertyId: null },
    { id: 6, name: 'Deposit Protection', dueDate: '', type: 'deposit', completed: false, propertyId: null }
  ];

  // AOB reminders (dynamic)
  let aobReminders = asList(readJson(store, 'aobReminders', []), []);
  // Rent received: presumed on each due date (`auto`), or recorded by the landlord.
  let payments = asList(readJson(store, 'payments', []), []);
  // Maintenance issues (repairs) per property.
  let issues = asList(readJson(store, 'issues', []), []);
  // Document list (the files themselves are in IndexedDB, see files.js).
  let documents = asList(readJson(store, 'documents', []), []);

  // Get current property
  function getCurrentProperty() {
    return properties.find(p => p.id === currentPropertyId) || activeProperties()[0] || properties[0] || null;
  }
  // Properties still being let. Sold or no-longer-let ones (`letEnded`) keep their records for tax but ask for nothing.
  function activeProperties() { return properties.filter(p => !p.letEnded); }

  // Set current property
  function setCurrentProperty(propertyId) {
    currentPropertyId = propertyId;
    writeAll(store, { currentPropertyId: String(propertyId) });
    loadDashboard();
    loadExpenses();
    loadReminders();
  }

  // Make a popup behave as a proper dialog for keyboard and screen-reader users.
  function makeDialog(el, onClose) {
    const opener = document.activeElement;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    const heading = el.querySelector('h3');
    if (heading) { heading.id = heading.id || 'dlg-' + Date.now(); el.setAttribute('aria-labelledby', heading.id); }
    const focusables = () => [...el.querySelectorAll('button, a[href], input, select, textarea')].filter(n => !n.disabled && n.offsetParent !== null);
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); (onClose || (() => el.remove()))(); }
      if (e.key !== 'Tab') return;
      const f = focusables(); if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    new MutationObserver((m, obs) => {
      if (!el.isConnected) { obs.disconnect(); if (opener && opener.isConnected) opener.focus(); }
    }).observe(document.body, { childList: true });
    // Never take the focus from a field the landlord has already started on.
    requestAnimationFrame(() => { if (el.contains(document.activeElement)) return; const f = el.querySelector('input, .yn') || focusables()[0]; focusAtTop(el, f); });
  }
  // A popup opens at its top. If its first control is further down, the close button gets the focus,
  // so the words above that control are not skipped.
  function focusAtTop(el, first) {
    if (!first) return;
    const box = el.querySelector('.sheet, .wizard') || el, close = box.querySelector('.sheet-close, .wizard-close');
    const foot = box.classList.contains('scrolls') && box.querySelector(':scope > .sheet-actions, :scope > .wizard-actions');
    const limit = Math.min(box.getBoundingClientRect().bottom, foot ? foot.getBoundingClientRect().top : Infinity);
    const below = close && first.getBoundingClientRect().bottom > limit;
    (below ? close : first).focus({ preventScroll: true });
    box.scrollTop = 0;
  }

  // Custom Alert System
  function showCustomAlert(message, title = 'RentUK') {
    openSheet(esc(title), `<p class="story">${esc(message)}</p><div class="sheet-actions"><button class="btn" id="alert-ok">OK</button></div>`,
      s => { s.querySelector('#alert-ok').onclick = closeSheet; });
  }

  // Start the app (local-only, no sign-in)
  function initApp() {
    loadLocalData();
    loadMainUI();
    if (isDemo) { showDemoBanner(); render(); }
    else if (params.has('setup') && !properties.length) { autoInit(); showSetupWizard(); }
    else if (storageMissing) { showStorageBanner(); showCustomAlert('This browser is blocking storage, so nothing you enter will be kept after you close the page. Try a normal (not private) window.', 'Storage unavailable'); }
    else autoInit().finally(() => setTimeout(maybeRemindBackup, 1500));
  }

  // ---- App shell: one screen at a time, no scrolling. Bottom tabs, tiles, sheets and Next/Back pages. ----
  const svg = d => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    home: svg('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M9.5 15.5l2 2 3.5-4"/>'),
    checks: svg('<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
    money: svg('<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/><path d="M7 15h4"/>'),
    dates: svg('<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="M9 14.5l2 2 4-4"/>'),
    more: svg('<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>'),
    chevron: svg('<path d="M9 6l6 6-6 6"/>'),
    back: svg('<path d="M15 6l-6 6 6 6"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    lock: svg('<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    tick: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>'),
    alert: svg('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>'),
    pound: svg('<path d="M16 6.5A4 4 0 0 0 9 9v9"/><path d="M6.5 13h7"/><path d="M6 19h12"/>'),
    phone: svg('<path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'),
    chat: svg('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8"/>'),
    mail: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 7l8 6 8-6"/>'),
    clipboard: svg('<rect x="5" y="4" width="14" height="17" rx="3"/><path d="M9 3.5h6v3H9z"/><path d="M9 12h6M9 16h4"/>'),
    sparkle: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 16l.6 1.6 1.6.6-1.6.6-.6 1.7-.6-1.7-1.6-.6 1.6-.6z"/>'),
    heart: svg('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
    share: svg('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>'),
    megaphone: svg('<path d="M4 10v4h3l8 4V6L7 10z"/><path d="M18 9.5a3.5 3.5 0 0 1 0 5"/>'),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>'),
    wrench: svg('<path d="M15 4a5 5 0 0 0-4.6 6.9L4 17.3 6.7 20l6.4-6.4A5 5 0 0 0 20 9l-3 1-2-2 1-3z"/>'),
    hammer: svg('<path d="M14 4l6 6-2 2-6-6z"/><path d="M13 9l-8 8 2 2 8-8"/>'),
    bolt: svg('<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>'),
    house: svg('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>'),
    trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
    down: svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
    up: svg('<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>'),
    send: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'),
    doc: svg('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 13h6M10 17h4"/>'),
    report: svg('<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 16v-3M12 16V9M16 16v-5"/>'),
    pencil: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
    pin: svg('<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>'),
    menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    property: svg('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>'),
    thumb: svg('<path d="M7 11v9H4v-9z"/><path d="M7 11l4-7a2 2 0 0 1 3 2l-1 4h5a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7"/>')
  };
  // A small rounded square holding one icon; tone is sky, indigo, deep or glass.
  const chip = (name, tone = 'indigo', extra = '') => `<span class="ichip ichip-${tone} ${extra}" aria-hidden="true">${ICON[name]}</span>`;
  const TABS = [
    { id: 'home', label: 'Home' }, { id: 'checks', label: 'Checks' }, { id: 'money', label: 'Money' },
    { id: 'property', label: 'Property' }
  ];
  let screen = 'home';
  let moneyView = 'rent';
  let propView = 'main';
  let homeList = false; // Home shows one thing; "more things to do" opens the full list
  const pageAt = {};

  function loadMainUI() {
    document.getElementById('app').innerHTML = `
      <header class="topbar">
        <h1 class="brand"><img src="icons/icon-192.png" alt="" width="32" height="32"><span>RentUK</span></h1>
        <button class="prop-chip" data-action="properties" aria-haspopup="dialog">
          <span id="prop-chip-name"></span>${ICON.chevron}
        </button>
        <button class="icon-btn menu-btn" data-action="menu" aria-haspopup="dialog" aria-label="Menu: your data, help and settings">${ICON.menu}</button>
      </header>
      <main id="main" class="screen" tabindex="-1" aria-live="polite"></main>
      <nav class="tabbar" aria-label="Sections">
        ${TABS.map(t => `<button data-tab="${t.id}">${ICON[t.id]}<span>${t.label}</span></button>`).slice(0, 2).join('')}
        <button class="tab-ask" data-action="ask" aria-label="Ask the RentUK assistant (AI)"><img src="icons/assistant.svg" alt="" width="36" height="36"><span>Ask</span></button>
        ${TABS.map(t => `<button data-tab="${t.id}">${ICON[t.id]}<span>${t.label}</span></button>`).slice(2).join('')}
      </nav>`;
    document.getElementById('app').addEventListener('click', onAppClick);
    render(true);
  }

  // Old names still used by the setup wizard, import and reminder helpers.
  function loadDashboard() { render(); }
  function loadPropertySelector() { render(); }
  function loadExpenses() { render(); }
  function loadReminders() { render(); }
  function loadTenants() { render(); }

  function go(tab) {
    screen = SCREENS[tab] ? tab : 'home';
    homeList = false;
    propView = 'main';
    render(true);
    document.getElementById('main').focus({ preventScroll: true });
  }

  function render(animate) {
    const main = document.getElementById('main');
    if (!main) return;
    const p = getCurrentProperty();
    document.getElementById('prop-chip-name').textContent = p ? p.name : 'No property yet';
    document.querySelector('.tabbar').hidden = !p;
    document.querySelector('.prop-chip').hidden = !p;
    document.querySelector('.menu-btn').hidden = !p;
    main.className = 'screen screen-' + (p ? screen : 'welcome');
    // Draw a list with every row first, measure, then page it by a number of rows that fits on every page.
    allRows = true;
    main.innerHTML = p ? SCREENS[screen](p) : welcomeScreen();
    allRows = false;
    // Measured with animations paused, because entrance animations shift content while they run.
    const list = p && main.querySelector('[data-list]');
    if (list) {
      const scrolled = main.scrollTop;
      main.scrollTop = 0; // positions are measured from the top
      main.classList.add('measuring');
      fitList(main, list);
      main.innerHTML = SCREENS[screen](p);
      main.classList.remove('measuring');
      main.scrollTop = scrolled;
    }
    document.querySelectorAll('.tabbar button').forEach(b => {
      const on = b.dataset.tab === screen;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    bindCompliance(main);
    if (animate) animateScores(main);
  }

  // Lists page instead of scroll. Every page of a list has the same number of rows, so Next and Back can never skip one.
  const pageSize = {}; // rows per page for each list, set by fitList()
  let allRows = false; // true only while render() draws every row to measure them
  function fitList(main, list) {
    const key = list.dataset.list, nav = main.querySelector('.pager');
    const rows = [...list.children].map(el => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; });
    const n = rows.length;
    const span = (from, to) => rows[Math.min(to, n) - 1].bottom - rows[from].top;
    const box = main.getBoundingClientRect(), style = getComputedStyle(main);
    const floor = box.bottom - parseFloat(style.paddingBottom); // the lowest point clear of the tab bar
    const inFlow = [...main.children].filter(el => getComputedStyle(el).position !== 'fixed');
    const bottom = Math.max(...inFlow.map(el => el.getBoundingClientRect().bottom));
    // Next sits on the right, so it must also end above the floating + button.
    const fab = main.querySelector('.fab');
    const navEnd = nav.getBoundingClientRect().bottom;
    const toNav = Math.min(floor, fab ? fab.getBoundingClientRect().top - 8 : Infinity) - navEnd + span(0, n);
    const toEnd = Math.min(toNav, floor - bottom + span(0, n));
    const navHeight = nav.getBoundingClientRect().height + (parseFloat(style.rowGap) || 0);
    const rowsThatFit = free => {
      if (span(0, n) <= free + navHeight) return n;
      const fits = size => { for (let i = 0; i < n; i += size) if (span(i, i + size) > free) return false; return true; };
      let size = Math.max(1, n - 1);
      while (size > 1 && !fits(size)) size--;
      return size;
    };
    // Fit the whole screen. If that leaves only a row or two, let the notes under Back and Next scroll instead.
    let per = rowsThatFit(toEnd);
    if (per < 3) per = rowsThatFit(toNav);
    // If the page size changed (a turned phone, bigger text), stay on the page holding the row that was at the top.
    if (pageSize[key] && pageSize[key] !== per) pageAt[key] = Math.floor((pageAt[key] || 0) * pageSize[key] / per);
    pageSize[key] = per;
  }
  function pager(key, items, renderRow) {
    const per = allRows ? items.length : pageSize[key];
    const pages = Math.ceil(items.length / per);
    const at = allRows ? 0 : Math.min(pageAt[key] || 0, pages - 1);
    if (!allRows) pageAt[key] = at;
    const rows = items.slice(at * per, at * per + per).map(renderRow).join('');
    const nav = pages > 1 || allRows ? `
      <div class="pager">
        <button class="pager-btn" data-page="${key}" data-dir="-1" ${at === 0 ? 'disabled' : ''}>${ICON.back}Back</button>
        ${pages > 7 ? `<span class="pager-count">Page ${at + 1} of ${pages}</span>`
          : `<span class="pager-dots" aria-label="Page ${at + 1} of ${pages}">${Array.from({ length: pages }, (_, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('')}</span>`}
        <button class="pager-btn" data-page="${key}" data-dir="1" ${at === pages - 1 ? 'disabled' : ''}>Next${ICON.chevron}</button>
      </div>` : '';
    return `<div class="list" data-list="${key}">${rows}</div>${nav}`;
  }

  const daysFrom = iso => Math.round((new Date(iso + 'T00:00:00Z') - new Date(todayIso() + 'T00:00:00Z')) / 86400000);
  function whenText(iso) {
    const d = daysFrom(iso);
    const span = n => n < 61 ? `${n} days` : n < 548 ? `${Math.round(n / 30.4)} months` : `${Math.round(n / 365)} years`;
    if (d === 0) return 'Today';
    if (d === 1) return 'Tomorrow';
    if (d > 1) return `In ${span(d)}`;
    return d === -1 ? '1 day overdue' : `${span(-d)} overdue`;
  }
  const toneFor = iso => { const d = daysFrom(iso); return d < 0 ? 'bad' : d <= 14 ? 'warn' : 'ok'; };

  // Your own dates plus ones RentUK already knows: certificate renewals and the lease end.
  function allDates(p) {
    const own = [...reminders.map(r => ({ ...r, kind: 'std' })), ...RentUKLib.datesFor(aobReminders, p && p.id).filter(a => a.name).map(a => ({ ...a, kind: 'aob' }))];
    const auto = [];
    if (p) {
      checksFor(p).items.filter(i => i.expires)
        .forEach(i => auto.push({ id: 'c-' + i.key, kind: 'auto', go: 'checks', name: i.label + ' due', dueDate: i.expires }));
      if (p.tenant && p.tenant.leaseEnd) auto.push({ id: 'lease', kind: 'auto', go: 'tenant', name: 'Lease ends · ' + p.tenant.name, dueDate: p.tenant.leaseEnd });
    }
    const taken = new Set(own.map(d => d.dueDate));
    return [...own, ...auto.filter(d => !taken.has(d.dueDate))]
      .sort((a, b) => (a.completed - b.completed) || (!a.dueDate) - (!b.dueDate) || String(a.dueDate).localeCompare(String(b.dueDate)));
  }



  // The property's checks, using the rules for the UK nation it is in.
  const checksFor = (p, today) => RentUKLib.complianceScore(p && p.compliance, today || todayIso(), RentUKLib.nationOf(p));
  const nationName = p => RentUKLib.NATIONS[RentUKLib.nationOf(p)];
  const ledgerFor = p => RentUKLib.currentLedger(p, payments, todayIso());
  const pastArrearsFor = p => RentUKLib.pastArrears(p, payments, todayIso());
  // One line about rent for a property: paid up, overdue, in credit or not tracked.
  function rentState(p) {
    const t = p && p.tenant;
    if (!t || !(parseFloat(t.rentAmount) > 0)) return { tone: 'none', title: 'Not tracked', text: 'Add the rent to start' };
    const L = ledgerFor(p);
    if (!L.tracked) return { tone: 'none', title: 'Not tracked', text: 'Set when to track rent from' };
    if (L.overdue) return { tone: 'bad', label: 'Rent overdue', title: `${money2(L.overdue)} overdue`, amount: money2(L.overdue), text: `Unpaid since ${ukDate(L.oldestUnpaid)}${L.dueToday ? `, and ${money2(L.dueToday)} more is due today` : ''}`, L };
    if (L.dueToday) return { tone: 'warn', label: 'Rent due today', title: `${money2(L.dueToday)} due today`, amount: money2(L.dueToday), text: 'Marked as not received', L };
    if (L.credit) return { tone: 'ok', title: 'Paid up', text: `${money2(L.credit)} in credit`, L };
    return { tone: 'ok', title: 'Paid up', text: L.nextDue ? `Next ${money(L.nextAmount)} due${NB}${ukDate(L.nextDue)}` : 'Nothing due', L };
  }

  // Everything that needs the landlord for one property, most urgent first (lower rank = sooner).
  // `shared`: include the dates that belong to every property (asked for once, so they are not listed again for each one).
  function attentionFor(p, showName, shared = true) {
    const out = [], today = todayIso(), many = !!showName;
    const where = txt => many ? `${p.name}${NB}· ${txt}` : txt;
    const add = (rank, tone, title, text, nav, on) => out.push({ rank, tone, title, text: where(text), propId: p.id, on: on || '', ...nav });
    pastArrearsFor(p).forEach(({ tenant, ledger }) =>
      add(1, 'bad', `Former tenant owes ${money2(ledger.arrears)}`, tenant.name || `left ${ukDate(tenant.endedOn)}`, { act: 'past-rent' }));
    if (p.letEnded) return out; // no longer let: only unpaid rent still matters
    const rs = rentState(p);
    if (rs.tone === 'bad') add(0, 'bad', `Rent overdue · ${rs.amount}`, `unpaid since ${ukDate(rs.L.oldestUnpaid)}`, { act: 'rent' });
    else if (rs.L && rs.L.dueToday) add(3, 'warn', `Rent due today · ${rs.amount}`, 'marked as not received', { act: 'rent' }, today);
    RentUKLib.sortIssues(issues.filter(i => i.propertyId === p.id && i.status !== 'done' && i.priority === 'urgent'))
      .forEach(i => add(1, 'bad', `Urgent repair: ${i.title}`, RentUKLib.ISSUE_STATUS[i.status], { act: 'repairs' }));
    const r = checksFor(p, today);
    r.items.filter(i => i.status === 'expired').forEach(i => add(2, 'bad', `${i.label} expired`, `on ${ukDate(i.expires)}`, { tab: 'checks', key: i.key }, i.expires));
    r.items.filter(i => i.status === 'action').forEach(i => add(2, 'bad', `${i.label}: action required`, i.note, { tab: 'checks', key: i.key }));
    const unsure = r.items.filter(i => i.status === 'unverified');
    if (unsure.length) add(5, 'warn', `${unsure.length} ${unsure.length === 1 ? 'check' : 'checks'} to confirm`, unsure.map(i => i.label).slice(0, 2).join(', ') + (unsure.length > 2 ? '…' : ''), { tab: 'checks' });
    r.items.filter(i => i.status === 'soon').forEach(i => add(3, 'warn', `${i.label} due`, `by ${ukDate(i.expires)}`, { tab: 'checks', key: i.key }, i.expires));
    allDates(p).filter(d => !d.completed && d.dueDate && d.kind !== 'auto' && daysFrom(d.dueDate) <= 14)
      .forEach(d => {
        const all = d.propertyId == null || d.propertyId === '';
        if (all && !shared) return;
        add(3, daysFrom(d.dueDate) < 0 ? 'bad' : 'warn', d.name, whenText(d.dueDate), { tab: 'checks' }, d.dueDate);
        if (all && many) out[out.length - 1].text = `All properties${NB}· ${whenText(d.dueDate)}`;
      });
    const dep = RentUKLib.depositCheck(RentUKLib.nationOf(p), p.tenant, today);
    if (p.tenant && dep.overCap) add(2, 'bad', 'Deposit over the legal cap', `${money2(dep.amount)} is more than ${dep.capText}`, { act: 'tenant-dep' });
    if (p.tenant && dep.protectedOn && dep.late) add(2, 'bad', 'Deposit protected after the deadline', 'get advice on what this means', { act: 'tenant-dep' });
    if (p.tenant && dep.due) add(dep.late ? 1 : 3, dep.late ? 'bad' : 'warn', dep.late ? 'Deposit protection overdue' : 'Protect the deposit', `${dep.late ? 'deadline was' : 'by'} ${ukDate(dep.deadline)}`, { act: 'tenant-dep' }, dep.deadline);
    if (p.tenant && p.tenant.leaseEnd && daysFrom(p.tenant.leaseEnd) >= 0 && daysFrom(p.tenant.leaseEnd) <= 60)
      add(4, 'warn', 'Tenancy end date coming up', `${ukDate(p.tenant.leaseEnd)} · ${whenText(p.tenant.leaseEnd)}`, { act: 'tenant' });
    const missing = r.items.filter(i => i.status === 'missing' && i.legal);
    if (missing.length) add(5, 'warn', `${missing.length} ${missing.length === 1 ? 'check' : 'checks'} not recorded`, missing.map(i => i.label).slice(0, 2).join(', ') + (missing.length > 2 ? '…' : ''), { tab: 'checks' });
    const routine = issues.filter(i => i.propertyId === p.id && i.status !== 'done' && i.priority !== 'urgent').length;
    if (routine) add(6, 'info', `${routine} ${routine === 1 ? 'repair' : 'repairs'} in progress`, 'not urgent', { act: 'repairs' });
    return out;
  }

  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }

  // First visit: show what RentUK does before asking for anything. The main button opens the demo (nothing saved).
  function welcomeScreen() {
    return `
      <div class="landing">
        <div class="land-glow" aria-hidden="true"></div>
        <div class="land-group">
        <p class="land-kicker">For UK landlords</p>
        <h2 class="land-h">Your Rental,<br><span>Calmly Sorted.</span></h2>
        <p class="land-sub">Never miss rent, a repair or a legal check.</p>
        </div>
        <div class="land-stage" aria-hidden="true">
          <div class="land-card lc-1"><i class="lc-bar warn"></i><small>Next up</small><strong>Gas safety check due</strong><span>by 4 December</span><em>Sort it${ICON.chevron}</em></div>
          <div class="land-card lc-2"><i class="lc-bar ok"></i><small>Rent</small><strong>£950 received</strong><span>Paid up · next due 1 January</span></div>
          <div class="land-card lc-3"><span class="lc-tick">${ICON.tick}</span><strong>All clear</strong><span>Nothing needs you today</span></div>
        </div>
        <div class="land-group land-cta">
        <a class="btn btn-big land-go" href="?demo">Take a look${ICON.chevron}</a>
        <button class="link-btn land-setup" data-action="setup">or set up my property</button>
        <button class="link-btn land-restore" data-action="restore">Restore a backup</button>
        </div>
        <div class="land-group">
        <p class="privacy-line">Free for everyone · No adverts</p>
        <p class="privacy-line tagline-line land-sign">${ICON.lock}<span>Your App. Your Data. Your Choice.</span></p>
        </div>
      </div>`;
  }

  // Dates shown under the checks. Certificate renewals and the standard gas, electrical, EPC and deposit
  // reminders are left out because the check rows above already cover them.
  const CHECK_TYPES = ['gas', 'electrical', 'epc', 'deposit'];
  const checkDates = p => allDates(p).filter(d => !(d.kind === 'auto' && d.go === 'checks') && !(d.kind === 'std' && CHECK_TYPES.includes(d.type)));
  const dateRow = d => d.kind === 'auto' ? `
        <div class="row">
          <span class="auto-badge">${chip(d.go === 'tenant' ? 'user' : 'checks', d.go === 'tenant' ? 'sky' : 'indigo', 'ichip-sm')}</span>
          <button class="row-text" ${d.go === 'tenant' ? 'data-action="tenant"' : 'data-tab="checks"'}>
            <strong>${esc(d.name)}</strong>
            <small class="tone-${toneFor(d.dueDate)}">${esc(ukDate(d.dueDate))} · ${whenText(d.dueDate)}</small>
          </button>
        </div>` : `
        <div class="row ${d.completed ? 'done' : ''}">
          <button class="tick-btn ${d.completed ? 'on' : ''}" data-action="toggle-date" data-kind="${d.kind}" data-id="${esc(d.id)}" aria-pressed="${!!d.completed}" aria-label="Mark ${esc(d.name)} done">${ICON.tick}</button>
          <button class="row-text" data-action="date" data-kind="${d.kind}" data-id="${esc(d.id)}">
            <strong>${esc(d.name)}</strong>
            <small class="${d.dueDate && !d.completed ? 'tone-' + toneFor(d.dueDate) : ''}">${d.completed ? 'Done' : d.dueDate ? `${esc(ukDate(d.dueDate))} · ${whenText(d.dueDate)}` : 'Tap to set a date'}</small>
          </button>
        </div>`;;

  const SCREENS = {
    home(p) {
      // Calm by design: the single most important thing, a quiet summary, and everything else one tap away.
      const scope = activeProperties().length ? activeProperties() : [p];
      const many = scope.length > 1;
      const items = properties.flatMap(q => attentionFor(q, properties.length > 1, q === scope[0])).sort((x, y) => x.rank - y.rank || x.on.localeCompare(y.on));
      const today = todayIso(), monthStart = today.slice(0, 8) + '01';
      let due = 0, got = 0, open = 0, upToDate = 0;
      scope.forEach(q => {
        if (q.tenant) due += RentUKLib.expectedBetween(q.tenant, monthStart, today.slice(0, 8) + '31');
        got += RentUKLib.received(payments, monthStart, today, q.id);
        open += RentUKLib.issueSummary(issues, q.id, today).open;
        if (checksFor(q, today).items.every(i => i.status === 'ok' || i.status === 'na' || !i.legal)) upToDate++;
      });
      const r = checksFor(p, today);
      const legal = r.items.filter(i => i.legal && i.status !== 'na');
      const done = legal.filter(i => i.status === 'ok').length;
      const nav = it => `data-action="attn" data-prop="${esc(it.propId)}" ${it.tab ? `data-go="${it.tab}"` : ''} ${it.act ? `data-act="${it.act}"` : ''} ${it.key ? `data-key="${esc(it.key)}"` : ''}`;
      const row = it => `
        <button class="row attn-row tone-${it.tone}" ${nav(it)}>
          <span class="attn-dot" aria-hidden="true"></span>
          <span class="row-text"><strong>${esc(it.title)}</strong><small>${esc(it.text)}</small></span>${ICON.chevron}
        </button>`;
      if (homeList && items.length > 1) return `
        <div class="list-top"><button class="back-btn" data-action="home-back">${ICON.back}Home</button>
          <h2>Everything to do <span>${items.length}</span></h2></div>
        ${pager('attn', items, row)}`;
      const top = items[0];
      const n = items.length;
      return `
        <div class="hello"><h2>${greeting()}</h2>
          <p>${n === 0 ? 'Everything’s on track.' : n === 1 ? 'Just one thing needs you.' : 'Here’s the most important thing.'}</p></div>
        ${top ? `
        <button class="hero-task glass tone-${top.tone}" ${nav(top)}>
          <span class="hero-label">${top.tone === 'bad' ? 'Do this first' : 'Next up'}</span>
          <strong>${esc(top.title)}</strong>
          <small>${esc(top.text)}</small>
          <span class="hero-go">Sort it${ICON.chevron}</span>
        </button>
        ${n > 1 ? `<button class="more-btn" data-action="home-list">${n - 1} more ${n - 1 === 1 ? 'thing' : 'things'} to do${ICON.chevron}</button>` : ''}` : `
        <div class="all-clear glass">${chip('tick', 'indigo')}<div><strong>All clear</strong><p>No overdue rent, no urgent repairs and every check you’ve recorded is up to date.</p></div></div>`}
        ${!isDemo && window.RentUKPwa && window.RentUKPwa.canAdd() && !document.querySelector('.pwa-bar') ? `<button class="home-add" data-action="add-home" aria-label="Add RentUK to your home screen"><span class="pwa-add" aria-hidden="true">Add</span><span class="home-add-text"><strong>RentUK to your home screen</strong><small>To avoid losing your data</small></span></button>` : ''}
        <div class="quiet-sum" aria-label="Summary">
          <button data-tab="money"><small>Rent this month</small><strong>${money(got)}</strong><span>of ${money(due)}</span></button>
          <button ${many ? 'data-tab="property"' : 'data-action="repairs"'}><small>Repairs</small><strong>${open}</strong><span>open</span></button>
          <button data-tab="checks"><small>Checks</small><strong>${many ? `${upToDate}/${scope.length}` : `${done}/${legal.length}`}</strong><span>${many ? 'properties' : 'up to date'}</span></button>
        </div>
        <p class="privacy-line tagline-line">${ICON.lock}<span>Your app. Your data. Your choice.</span></p>`;
    },

    checks(p) {
      const r = checksFor(p);
      const legal = r.items.filter(i => i.legal && i.status !== 'na');
      const done = legal.filter(i => i.status === 'ok').length;
      const row = item => `
        <div class="row check-row status-${item.status}">
          <span class="dot dot-${item.status}" aria-hidden="true"></span>
          <button class="row-text" data-action="check-info" data-key="${esc(item.key)}">
            <strong>${esc(item.label)}${item.legal ? '' : ' <em class="gp">good practice</em>'}</strong><small class="st-${item.status}">${statusText(item)}${item.key === 'epc' && item.minimum && /^(ok|soon)$/.test(item.status) && !(p.compliance || {}).epcRating ? ' · add its rating' : ''}</small>
          </button>
          ${item.kind === 'yes' && (item.status === 'ok' || item.status === 'missing')
            ? `<button class="check-toggle ${item.status === 'ok' ? 'on' : ''}" data-check="${esc(item.key)}" aria-pressed="${item.status === 'ok'}" aria-label="${esc(item.label)} done">${item.status === 'ok' ? ICON.tick : 'No'}</button>`
            : `<button class="check-pill ${item.status === 'missing' ? 'add' : ''}" data-action="check-info" data-key="${esc(item.key)}" aria-label="${item.status === 'missing' ? 'Add' : 'Change'} ${esc(item.label)}">${item.status === 'missing' ? 'Add date' : 'Update'}</button>`}
        </div>`;
      return `
        <div class="screen-head">
          ${scoreRing(r.score, r.level, 64, nothingRecorded(r.items))}
          <div class="grow"><h2>Checks &amp; dates</h2><p>${done} of ${legal.length} legal checks up to date${NB}· ${esc(nationName(p)).replace(/ /g, NB)}</p></div>
          <button class="icon-btn" data-action="share" aria-label="Share my score (no personal details)">${ICON.megaphone}</button>
        </div>
        <button class="fab" data-action="add-date" aria-label="Add a date">${ICON.plus}</button>
        ${pager('checks', [...r.items.map(i => ({ t: 'check', i })), { t: 'head' }, ...checkDates(p).map(d => ({ t: 'date', d }))], x => x.t === 'check' ? row(x.i) : x.t === 'date' ? dateRow(x.d) : `
          <div class="list-head dates-head"><span>Your dates</span><button class="pill-btn" data-action="calendar">${ICON.dates}Add to calendar</button></div>`)}
        ${newChecksNote(p, r)}<p class="fine">${esc(nationName(p))} rules, checked against official sources on ${esc(RentUKLib.RULES_VERIFIED)}${rulesStale()}. Based on what you record: a guide, not legal advice. <button class="link-btn inline" data-action="upcoming">What’s changing</button></p>`;
    },

    money(p) {
      const seg = `
        <div class="seg" role="group" aria-label="Money view">
          ${[['rent', 'Rent'], ['expenses', 'Costs'], ['tax', 'Tax']].map(([id, label]) =>
            `<button data-money="${id}" aria-pressed="${moneyView === id}" class="${moneyView === id ? 'on' : ''}">${label}</button>`).join('')}
        </div>`;
      const start = RentUKLib.taxYearStart(todayIso());
      if (moneyView === 'tax') {
        const est = RentUKLib.rentalEstimate(properties, expenses, start);
        return `${seg}
          <h2 class="sub-h">Tax year ${esc(est.taxYear.label)} · all properties</h2>
          <p class="fine">Received so far: <strong>${money2(RentUKLib.received(payments, est.taxYear.start, todayIso()))}</strong>. Below: full-year estimate.</p>
          <div class="stats">
            <div class="stat"><small>Rent</small><strong>${money(est.income)}</strong></div>
            <div class="stat"><small>${est.useAllowance ? 'Allowance' : 'Costs'}</small><strong>−${money(est.useAllowance ? Math.min(1000, est.income) : est.costs)}</strong></div>
            <div class="stat stat-hi"><small>Profit</small><strong>${money(est.profit)}</strong></div>
          </div>
          <div class="panel">
            <p>Tax on that profit is about</p>
            <div class="bands"><span><strong>${money(est.taxAt.basic)}</strong>basic 20%</span><span><strong>${money(est.taxAt.higher)}</strong>higher 40%</span><span><strong>${money(est.taxAt.additional)}</strong>top 45%</span></div>
          </div>
          ${est.finance ? `<p class="fine">Mortgage interest ${money(est.finance)} is not taken off the rent. ${est.credit ? `It gives a 20% tax credit of about ${money(est.credit)}, already taken off the tax above.` : 'Using the £1,000 allowance instead gives less tax here, and the allowance can’t be combined with the mortgage interest credit.'}</p>` : ''}
          ${FAB_COST.replace('class="fab"', 'class="fab fab-tax"')}<div class="note tone-${est.mtd.due ? 'warn' : 'ok'}">${est.mtd.due
            ? `Making Tax Digital likely applies from ${esc(est.mtd.from)}, as this year’s rent is over ${money(est.mtd.over)}. Sooner if an earlier year was over the limit.`
            : 'Making Tax Digital is not triggered by your rent alone.'} <button class="link-btn inline" data-action="mtd-steps">How to do it yourself</button></div>
          <div class="btn-row">
            <button class="link-btn" data-action="tax-info">${ICON.info}How this is worked out</button>
            <button class="link-btn" data-action="tax-summary">${ICON.report}Tax summary</button>
            <button class="link-btn" data-action="export-csv">${ICON.down}Export for accountant</button>
          </div>`;
      }
      if (moneyView === 'expenses') {
        const list = expenses.filter(e => e.propertyId === p.id).sort((a, b) => String(b.date).localeCompare(String(a.date)));
        return `${seg}${FAB_COST}
          ${list.length ? pager('expenses', list, costRow) : '<p class="empty">No costs yet. Add repairs, insurance or fees and they count towards your tax estimate.</p>'}
          ${repeatsNote(p)}`;
      }
      return `${seg}${rentView(p)}`;
    },

    property(p) {
      if (propView === 'repairs') return repairsView(p);
      if (propView === 'docs') return docsView(p);
      const docCount = documents.filter(d => d.propertyId === p.id).length;
      const t = p.tenant;
      const iss = RentUKLib.issueSummary(issues, p.id, todayIso());
      const active = activeProperties().length;
      return `
        <div class="prop-head glass">
          ${chip('property', 'indigo')}
          <div class="grow">
            <h2>${esc(p.name)}</h2>
            <p>${p.address ? esc(p.address) : '<span class="muted">No address yet</span>'}</p>
            <span class="nation-pill">${ICON.pin}${esc(RentUKLib.NATIONS[RentUKLib.nationOf(p)])}${p.letEnded ? ` · let until ${esc(ukDate(p.letEnded))}` : ''}</span>
          </div>
          <button class="icon-btn" data-action="edit-property" aria-label="Edit property details">${ICON.pencil}</button>
        </div>
        <div class="tiles">
          <button class="tile tile-sky" data-action="${t && t.name ? 'contact' : 'tenant'}">
            ${chip('user', 'glass')}
            <span class="tile-body"><small>Tenant</small><strong>${t && t.name ? esc(t.name) : 'Add tenant'}</strong>
              <span>${t && t.rentAmount ? money(RentUKLib.rentAt(t, todayIso())) + ' a month' : 'Name, contact, rent'}</span></span>
          </button>
          <button class="tile tile-sky" data-action="repairs">
            ${chip('wrench', 'glass', iss.urgent ? 'ichip-warn' : '')}
            <span class="tile-body"><small>Repairs</small><strong class="${iss.urgent ? 't-bad' : ''}">${iss.open ? `${iss.open} open` : 'None open'}</strong>
              <span>${iss.urgent ? `${iss.urgent} urgent` : iss.open ? esc(iss.first.title) : 'Report an issue'}</span></span>
          </button>
          <button class="tile tile-sky" data-action="docs">
            ${chip('doc', 'glass')}
            <span class="tile-body"><small>Documents</small><strong>${docCount ? `${docCount} ${docCount === 1 ? 'file' : 'files'}` : 'None yet'}</strong>
              <span>${docCount ? 'Certificates, agreements' : 'Add a certificate'}</span></span>
          </button>
          <button class="tile tile-sky" data-action="report">
            ${chip('report', 'glass')}
            <span class="tile-body"><small>Report</small><strong>Property report</strong><span>Print, PDF or share</span></span>
          </button>
          <button class="tile tile-sky" data-action="move-in">
            ${chip('clipboard', 'glass')}
            <span class="tile-body"><small>Move-in pack</small><strong>Checklist</strong><span>Print or save as PDF</span></span>
          </button>
          <button class="tile tile-sky" data-action="properties">
            ${chip('house', 'glass')}
            <span class="tile-body"><small>Portfolio</small><strong>${active} ${active === 1 ? 'property' : 'properties'}</strong>
              <span>${properties.length > 1 ? 'Switch or add' : 'Add another'}</span></span>
          </button>
        </div>`;
    }
  };

  // ---- Rent: counted as received on its due date unless the landlord says it wasn't. ----
  function rentView(p) {
    const t = p.tenant;
    const list = payments.filter(x => x.propertyId === p.id).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const owed = pastArrearsFor(p).reduce((n, x) => n + x.ledger.arrears, 0);
    const owedLine = owed ? `<button class="more-btn" data-action="past-rent">Former tenants owe ${money2(owed)}${ICON.chevron}</button>` : '';
    if (p.letEnded) return `
      <div class="empty-card glass">${chip('pound', 'indigo')}<h2>No longer let</h2>
        <p>${esc(p.name)} stopped being let on ${esc(ukDate(p.letEnded))}. Its rent and costs still count in your tax figures.</p></div>
      ${owedLine}${list.length ? pager('payments', list, paymentRow) : ''}`;
    if (!t || !(parseFloat(t.rentAmount) > 0)) return `
      <div class="empty-card glass">
        ${chip('pound', 'indigo')}
        <h2>Track rent for ${esc(p.name)}</h2>
        <p>Add the monthly rent and the day it is due. RentUK then counts it as received each month. Tell it only if a payment doesn’t arrive.</p>
        <button class="btn" data-action="tenant-rent">Add rent details</button>
      </div>
      ${owedLine}${list.length ? pager('payments', list, paymentRow) : ''}`;
    const rs = rentState(p), L = rs.L;
    if (!L) return `<div class="empty-card glass">${chip('pound', 'indigo')}<h2>Choose when to track from</h2>
        <p>Set the date RentUK should start counting rent due, and it is counted as received on each due date.</p>
        <button class="btn" data-action="tenant-rent">Set tracking date</button></div>`;
    const today = todayIso(), monthStart = today.slice(0, 8) + '01';
    const next = RentUKLib.nextRent(t, today);
    const thisMonthDue = RentUKLib.expectedBetween(t, monthStart, today.slice(0, 8) + '31');
    const gotMonth = RentUKLib.received(payments, monthStart, today, p.id);
    // Nothing owed and the last rent was only presumed: the one thing the landlord may need to say is that it didn't arrive.
    const presumed = !L.arrears && L.lastPayment && L.lastPayment.auto ? L.lastPayment : null;
    return `
      <div class="rent-card glass tone-${rs.tone}">
        <div class="grow">
          <small>${rs.label || 'Rent'}</small>
          <strong>${esc(rs.amount || rs.title)}</strong>
          <span>${esc(rs.text)}</span>
        </div>
        ${presumed ? `<button class="btn btn-ghost" data-action="payment" data-id="${esc(presumed.id)}">Not received?</button>`
          : `<button class="btn" data-action="add-payment">${ICON.plus}Record payment</button>`}
      </div>
      <div class="stats stats-2">
        <div class="stat"><small>Due this month</small><strong>${money2(thisMonthDue)}</strong></div>
        <div class="stat"><small>Received</small><strong>${money2(gotMonth)}</strong></div>
      </div>
      <p class="fine">Counted as received on each due date, from ${esc(ukDate(L.from))}.${next ? ` ${money2(next.amount)} from ${esc(ukDate(next.from))}.` : ''}</p>
      <div class="more-pair">
        <button class="more-btn" data-action="tenant-rent">Edit rent amount${ICON.chevron}</button>
        ${RentUKLib.nationOf(p) === 'england' ? `<button class="more-btn" data-action="raise-rent">Raise the rent${ICON.chevron}</button>` : ''}
      </div>
      ${owedLine}
      ${list.length ? pager('payments', list, paymentRow) : '<p class="empty">No payments recorded yet.</p>'}`;
  }
  // Money from someone who has moved out says so, as it doesn't count towards the current tenant's rent.
  const formerName = x => {
    const p = x.tenancyId && properties.find(q => q.id === x.propertyId), t = p && (p.pastTenants || []).find(q => q.id === x.tenancyId);
    return t ? `from ${t.name || 'a former tenant'}` : '';
  };
  const paymentRow = x => `
    <button class="row" data-action="payment" data-id="${esc(x.id)}">
      ${chip('pound', 'sky', 'ichip-sm')}
      <span class="row-text"><strong>${esc(ukDate(x.date))}</strong><small>${esc([x.note || (x.auto ? 'Counted as received' : 'Rent payment'), formerName(x)].filter(Boolean).join(' · '))}</small></span>
      <span class="amount amount-in">+${money2(x.amount)}</span>
    </button>`;

  // ---- Repairs ----
  const ISSUE_TONE = { open: 'warn', quoted: 'warn', booked: 'info', done: 'ok' };
  function repairsView(p) {
    const list = RentUKLib.sortIssues(issues.filter(i => i.propertyId === p.id));
    const iss = RentUKLib.issueSummary(issues, p.id, todayIso());
    const row = i => `
      <button class="row issue-row ${i.status === 'done' ? 'done' : ''}" data-action="issue" data-id="${esc(i.id)}">
        <span class="prio prio-${esc(i.priority)}" aria-hidden="true"></span>
        <span class="row-text"><strong>${esc(i.title)}</strong>
          <small>${esc(RentUKLib.ISSUE_PRIORITY[i.priority])} · <span class="st st-${ISSUE_TONE[i.status]}">${esc(RentUKLib.ISSUE_STATUS[i.status])}</span>${i.reported ? ' · ' + esc(ukDate(i.reported)) : ''}</small></span>
        ${i.status === 'done' && i.cost != null ? `<span class="amount">${money2(i.cost)}</span>` : i.quote != null ? `<span class="amount muted" title="Quote">${money2(i.quote)}</span>` : ''}
      </button>`;
    return `
      <div class="screen-head">
        <button class="icon-btn" data-action="prop-back" aria-label="Back to property">${ICON.back}</button>
        <div class="grow"><h2>Repairs</h2><p>${iss.open ? `${iss.open} open${iss.urgent ? ` · ${iss.urgent} urgent` : ''}` : 'Nothing open'} · ${esc(p.name)}</p></div>
      </div>
      <button class="fab" data-action="add-issue" aria-label="Report a repair">${ICON.plus}</button>
      ${list.length ? pager('issues', list, row) : `
        <div class="empty-card glass">${chip('wrench', 'indigo')}<h2>No repairs logged</h2>
          <p>When something needs fixing, log it here. Track the quote, the contractor and the cost, and see the full history later.</p>
          <button class="btn" data-action="add-issue">Report a repair</button></div>`}`;
  }

  function issueSheet(p, existing) {
    if (!p) return;
    const i = existing || { title: '', detail: '', priority: 'soon', status: 'open', contractor: '', quote: null, cost: null, reported: todayIso(), doneOn: '' };
    let pr = i.priority, st = i.status;
    const seg = (name, map, cur) => `<div class="seg seg-${Object.keys(map).length}" role="group" aria-label="${name}">${Object.entries(map)
      .map(([k, label]) => `<button data-${name}="${k}" class="${k === cur ? 'on' : ''}" aria-pressed="${k === cur}">${label}</button>`).join('')}</div>`;
    openSheet(existing ? 'Repair' : 'Report a repair', `
      ${field('i-title', 'What needs fixing?', 'text', i.title, 'maxlength="80" placeholder="Boiler not heating water" autocomplete="off"')}
      <label class="field" for="i-detail"><span>Details (optional)</span><textarea id="i-detail" rows="2" maxlength="400" placeholder="What the tenant said, access, photos taken…">${esc(i.detail)}</textarea></label>
      <div class="field"><span>How urgent?</span>${seg('prio', RentUKLib.ISSUE_PRIORITY, pr)}</div>
      ${existing ? `
      <div class="field"><span>Status</span>${seg('stat', RentUKLib.ISSUE_STATUS, st)}</div>
      ${field('i-contractor', 'Contractor (optional)', 'text', i.contractor, 'maxlength="80" autocomplete="off"')}
      <div class="field-row">
        ${field('i-quote', 'Quote (£)', 'number', i.quote, 'inputmode="decimal" step="0.01" min="0"')}
        ${field('i-cost', 'Final cost (£)', 'number', i.cost, 'inputmode="decimal" step="0.01" min="0"')}
      </div>
      <div class="field-row">
        ${field('i-reported', 'Reported', 'date', i.reported, `max="${todayIso()}"`)}
        ${field('i-done', 'Done on', 'date', i.doneOn, `max="${todayIso()}"`)}
      </div>
      ${moveField('i-prop', existing)}
      <p class="fine">When it’s done, the final cost is added to this property’s costs for you.</p>` : ''}
      <div class="sheet-actions">
        ${existing ? '<button class="btn btn-quiet" id="i-del">Delete</button>' : ''}
        <button class="btn" id="i-save">${existing ? 'Save' : 'Log repair'}</button>
      </div>`, s => {
      const pick = (attr, set) => s.querySelectorAll(`[data-${attr}]`).forEach(b => b.onclick = () => {
        set(b.dataset[attr]);
        s.querySelectorAll(`[data-${attr}]`).forEach(o => { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', o === b); });
        if (attr === 'stat' && b.dataset.stat === 'done' && !s.querySelector('#i-done').value) s.querySelector('#i-done').value = todayIso();
      });
      pick('prio', v => { pr = v; });
      pick('stat', v => { st = v; });
      if (existing) s.querySelector('#i-del').onclick = () => {
        const linked = expenses.find(e => e.issueId === existing.id);
        confirmDelete('Delete this repair?', `${existing.title} will be removed${linked ? `, along with its cost of ${money2(linked.amount)} in your costs and tax figures` : ''}. This can’t be undone.`, () => {
          issues = issues.filter(x => x !== existing);
          expenses = expenses.filter(e => e.issueId !== existing.id);
          saveData(); render();
        }, () => issueSheet(p, existing));
      };
      s.querySelector('#i-save').onclick = () => {
        const title = s.querySelector('#i-title').value.trim();
        if (!title) return sheetError(s, 'Say what needs fixing.');
        const num = id => { const el = s.querySelector(id); const n = el && el.value !== '' ? Math.round(parseFloat(el.value) * 100) / 100 : null; return Number.isFinite(n) && n >= 0 ? n : null; };
        const next = { title, detail: s.querySelector('#i-detail').value.trim(), priority: pr };
        if (existing) Object.assign(next, { status: st, contractor: s.querySelector('#i-contractor').value.trim(), quote: num('#i-quote'), cost: num('#i-cost'),
          reported: s.querySelector('#i-reported').value || i.reported, doneOn: st === 'done' ? (s.querySelector('#i-done').value || todayIso()) : '' });
        let rec = existing;
        const was = existing && existing.title + (existing.contractor ? ' (' + existing.contractor + ')' : '');
        if (existing) { Object.assign(existing, next); moveTo(s, '#i-prop', existing); }
        else { rec = { id: 'iss_' + Date.now(), propertyId: p.id, status: 'open', contractor: '', quote: null, cost: null, reported: todayIso(), doneOn: '', ...next }; issues.push(rec); }
        syncRepairCost(p, rec, was);
        saveData(); closeSheet(); screen = 'property'; propView = 'repairs'; render();
      };
    });
  }

  // ---- Documents ----
  // Demo mode keeps files in memory only, so it never reads or changes the visitor's real files.
  const demoFiles = new Map();
  const memFiles = { put: async (id, b) => { demoFiles.set(id, b); }, get: async id => demoFiles.get(id), remove: async id => { demoFiles.delete(id); }, clear: async () => demoFiles.clear() };
  const fileStore = () => isDemo ? memFiles : (window.RentUKFiles || null);
  const sizeText = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  function docsView(p) {
    const list = documents.filter(d => d.propertyId === p.id).sort((a, b) => String(b.added).localeCompare(String(a.added)));
    const row = d => `
      <button class="row" data-action="doc" data-id="${esc(d.id)}">
        ${chip(d.mime.startsWith('image/') ? 'sparkle' : 'doc', 'sky', 'ichip-sm')}
        <span class="row-text"><strong>${esc(d.name)}</strong><small>${esc(RentUKLib.DOC_TYPES[d.type])} · ${esc(ukDate(d.added))} · ${sizeText(d.size)}</small></span>
        ${ICON.chevron}
      </button>`;
    return `
      <div class="screen-head">
        <button class="icon-btn" data-action="prop-back" aria-label="Back to property">${ICON.back}</button>
        <div class="grow"><h2>Documents</h2><p>${list.length} ${list.length === 1 ? 'file' : 'files'} · ${esc(p.name)}</p></div>
      </div>
      <button class="fab" data-action="add-doc" aria-label="Add a document">${ICON.plus}</button>
      ${list.length ? pager('docs', list, row) : `
        <div class="empty-card glass">${chip('doc', 'indigo')}<h2>Keep your paperwork here</h2>
          <p>Gas and electrical certificates, the EPC, tenancy terms, deposit certificate, inventory and receipts. RentUK reads them on this device and updates your costs, rent and checks for you.</p>
          <button class="btn" data-action="add-doc">Add a document</button></div>`}
      <p class="fine">Files stay in this browser only. Backup files list your documents but don’t contain them, so keep the originals too.</p>`;
  }

  // Where each kind of document also goes, besides Documents.
  const DOC_GOES = { invoice: 'cost', insurance: 'cost', rent: 'rent', gas: 'check', eicr: 'check', epc: 'check', deposit: 'deposit' };
  const DOC_NOTES = {
    amount: 'No clear total was found, so check the amount.',
    statement: 'This looks like an agent’s statement. It is kept here; add the full rent and the agent’s fees yourself, as two entries.',
    mortgage: 'Enter only the interest: repaying the loan itself isn’t a cost for tax.',
    refund: 'This looks like a refund or credit note, so it won’t be added as a cost. If it reduces a cost you recorded, edit that cost.',
    unsatisfactory: 'The report mentions “unsatisfactory”. Only update the check if the outcome is satisfactory or the repairs are done.'
  };
  // Add a document. RentUK reads it on this device, fills in the matching record and saves both when the landlord confirms.
  // `hint` ('invoice' or 'rent') is set when opened from the cost or payment form; `former` is a tenant who has moved out.
  function docSheet(p, hint, former) {
    if (!p) return;
    if (!fileStore()) return showCustomAlert('This browser can’t store files. Try Safari, Chrome or Edge.', 'Files unavailable');
    const reader = window.RentUKReader;
    const start = p, choices = former ? [p] : properties.filter(x => !x.letEnded || x === p);
    openSheet(hint === 'rent' ? 'Add proof of payment' : hint ? 'Add a receipt or invoice' : 'Add a document', `
      <label class="field" for="dc-file"><span>File (PDF or photo, up to 10 MB)</span><input id="dc-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"></label>
      <p class="fine" id="dc-status" role="status">Receipts, invoices, rent payments and certificates are read on this device and update your records. Nothing is sent anywhere.</p>
      <div class="stack" id="dc-form" hidden>
        <div class="field-row">
          <label class="field" for="dc-type"><span>Type</span><select id="dc-type">${Object.entries(RentUKLib.DOC_TYPES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
          ${choices.length > 1 ? `<label class="field" for="dc-prop"><span>Property</span><select id="dc-prop">${choices.map(x => `<option value="${esc(x.id)}" ${x === p ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}
        </div>
        ${field('dc-name', 'Name', 'text', '', 'maxlength="120" autocomplete="off" placeholder="Gas safety record 2026"')}
        <label class="check-line" for="dc-add" id="dc-add-line"><input id="dc-add" type="checkbox" checked><span></span></label>
        <div class="stack" id="dc-rec">
          <div class="field-row">
            <div class="field" id="dc-amount-box">${field('dc-amount', 'Amount (£)', 'number', '', 'inputmode="decimal" step="0.01" min="0" placeholder="0.00"')}</div>
            <div class="field">${field('dc-date', 'Date', 'date', '', `max="${todayIso()}"`)}</div>
          </div>
          <div class="stack" data-for="cost">
            ${field('dc-desc', 'What was it?', 'text', '', 'maxlength="120" placeholder="Boiler repair" autocomplete="off"')}
            <div class="field-row">
              <label class="field" for="dc-cat"><span>Category</span><select id="dc-cat">${Object.entries(CATEGORY).map(([k, [, label]]) => `<option value="${k}">${esc(label)}</option>`).join('')}</select></label>
              <label class="field" for="dc-issue" id="dc-issue-box"><span>For a repair?</span><select id="dc-issue"></select></label>
            </div>
          </div>
          <div class="field-row" data-for="deposit">
            <div class="field">${field('dc-scheme', 'Scheme', 'text', '', 'maxlength="60" autocomplete="off" placeholder="e.g. DPS"')}</div>
            <div class="field">${field('dc-ref', 'Scheme reference', 'text', '', 'maxlength="60" autocomplete="off"')}</div>
          </div>
          <label class="field" for="dc-epc" data-for="epc"><span>Energy rating</span><select id="dc-epc"><option value="">Not sure</option>${RentUKLib.EPC_BANDS.map(b => `<option>${b}</option>`).join('')}</select></label>
          <div class="field" data-for="eicr">${field('dc-next', 'Next test due, if the report gives a date', 'date', '')}</div>
        </div>
        <p class="fine" id="dc-note" role="status" hidden></p>
      </div>
      <div class="sheet-actions"><button class="btn btn-ghost" id="dc-skip" hidden>Fill in myself</button><button class="btn" id="dc-save" disabled>Save</button></div>`, s => {
      const $ = id => s.querySelector(id);
      const type = $('#dc-type'), file = $('#dc-file'), name = $('#dc-name'), add = $('#dc-add'), save = $('#dc-save');
      let turn = 0, notes = [], found = null;
      const goes = () => {
        const g = DOC_GOES[type.value] || '';
        if (g === 'check' && !checksFor(p).items.some(i => i.key === type.value)) return '';
        if (g === 'deposit' && !p.tenant) return '';
        return g;
      };
      const amountNow = () => Math.round(parseFloat($('#dc-amount').value) * 100) / 100;
      const olderCheck = () => { const had = (p.compliance || {})[type.value], d = $('#dc-date').value; return goes() === 'check' && d && /^\d{4}-/.test(String(had)) && had > d ? had : ''; };
      const already = () => reader && (goes() === 'cost' ? reader.alreadyRecorded(expenses, p.id, amountNow(), $('#dc-date').value)
        : goes() === 'rent' ? reader.alreadyRecorded(payments.filter(x => !x.auto), p.id, amountNow(), $('#dc-date').value) : null);
      const LINE = { cost: 'Add to Costs', rent: 'Record as rent received', deposit: 'Update the deposit details' };
      const show = () => {
        const g = goes(), repairs = issues.filter(i => i.propertyId === p.id && !(i.status === 'done' && i.cost != null));
        $('#dc-add-line').hidden = !g;
        $('#dc-add-line span').textContent = g === 'check' ? `Update the check: ${checksFor(p).items.find(i => i.key === type.value).label}` : LINE[g] || '';
        $('#dc-rec').hidden = !g || !add.checked;
        $('#dc-amount-box').hidden = g === 'check';
        $('label[for="dc-date"] span').textContent = { cost: 'Date', rent: 'Date received', check: 'Date of the check', deposit: 'Protected on' }[g] || 'Date';
        s.querySelectorAll('[data-for]').forEach(x => { x.hidden = x.dataset.for !== g && x.dataset.for !== type.value; });
        const pick = $('#dc-issue'), was = pick.value;
        pick.innerHTML = '<option value="">No</option>' + repairs.map(i => `<option value="${esc(i.id)}">${esc(i.title)}</option>`).join('');
        pick.value = repairs.some(i => String(i.id) === was) ? was : '';
        $('#dc-issue-box').hidden = !repairs.length;
        const dup = already(), older = olderCheck();
        const lines = [...(g || notes.includes('statement') ? notes.map(n => DOC_NOTES[n]) : []),
          dup ? `${money2(dup.amount)} on ${ukDate(dup.date)} is already in your ${g === 'rent' ? 'rent payments' : 'costs'}. Tick the box only if this is a different one.` : '',
          older ? `You already have a newer check, ${ukDate(older)}. It stays unless you tick the box.` : '',
          pick.value ? 'Saving also marks that repair as done, with this cost.' : '',
          type.value === 'deposit' && !p.tenant ? 'Add the tenant first to keep the deposit details with the tenancy.' : ''].filter(Boolean);
        $('#dc-note').textContent = lines.join(' '); $('#dc-note').hidden = !lines.length;
        save.textContent = g && add.checked ? 'Save and update' : 'Save document';
      };
      const ready = (text, message) => {
        const f = file.files[0]; if (!f) return;
        const ctx = { today: todayIso(), rent: p.tenant && p.tenant.rentAmount, tenant: p.tenant && p.tenant.name, properties: choices.map(x => ({ id: x.id, address: x.address })) };
        let r = reader && text ? reader.understand(text, ctx) : null;
        if (r && r.propertyId != null && $('#dc-prop') && String(r.propertyId) !== String(p.id)) {
          p = choices.find(x => String(x.id) === String(r.propertyId)); $('#dc-prop').value = String(p.id);
          r = reader.understand(text, { ...ctx, rent: p.tenant && p.tenant.rentAmount, tenant: p.tenant && p.tenant.name });
        }
        found = r;
        const read = r && r.type;
        // Opened from the cost or payment form: that choice stands unless the paper is clearly a certificate or a deposit.
        const kind = hint && !(read && ['check', 'deposit'].includes(DOC_GOES[read])) && !(r && r.keepOnly) ? hint : read || (reader ? reader.guessFromName(f.name, f.type.startsWith('image/')) : 'other');
        type.value = kind;
        notes = r ? r.notes : [];
        $('#dc-amount').value = r && r.amount ? r.amount.toFixed(2) : '';
        $('#dc-date').value = r ? r.date : '';
        $('#dc-desc').value = r ? r.supplier : '';
        $('#dc-cat').value = r && r.category || (kind === 'insurance' ? 'insurance' : 'other');
        $('#dc-scheme').value = r ? r.scheme : ''; $('#dc-ref').value = r ? r.ref : ''; $('#dc-epc').value = r ? r.rating : ''; $('#dc-next').value = r ? r.next : '';
        const g = goes(), label = RentUKLib.DOC_TYPES[kind];
        name.value = (read && g && r.date ? `${r.supplier || label} ${plainDate(r.date)}` : f.name.replace(/\.[a-z0-9]+$/i, '')).slice(0, 120);
        add.checked = !(r && r.keepOnly) && !already() && !olderCheck() && !(kind === 'insurance' && !(r && r.amount));
        $('#dc-form').hidden = false; $('#dc-skip').hidden = true; save.disabled = false;
        const missing = g ? [g !== 'check' && !$('#dc-amount').value && 'amount', !$('#dc-date').value && 'date'].filter(Boolean) : [];
        $('#dc-status').textContent = message || (!read ? 'RentUK couldn’t tell what this is. Choose the type and it will show what to fill in.'
          : !g || r.keepOnly ? 'Check the details, then save.'
          : missing.length ? `Filled in what it could. Please add the ${missing.join(' and ')}.` : 'Filled in for you. Check it’s right, then save.');
        show();
      };
      file.onchange = async () => {
        const f = file.files[0], mine = ++turn;
        const ok = RentUKLib.docFileOk(f);
        const old = $('.sheet-error'); if (old) old.remove();
        $('#dc-form').hidden = true; save.disabled = true; $('#dc-skip').hidden = true;
        if (!f) return;
        if (!ok.ok) return sheetError(s, ok.error);
        $('#dc-status').textContent = 'Reading it on this device… The first time can take up to a minute.';
        $('#dc-skip').hidden = false;
        let text = '';
        try { text = await reader.readFile(f); } catch (e) { /* no reader, offline first use, or a damaged file: fill it in by hand */ }
        if (mine !== turn || !s.isConnected) return;
        ready(text, text.trim() ? '' : 'RentUK couldn’t read this one. Fill in the details and it will still update your records.');
      };
      $('#dc-skip').onclick = () => { turn++; ready('', 'Fill in the details, then save.'); type.focus(); };
      type.onchange = () => { add.checked = !already() && !olderCheck(); if (type.value === 'insurance') $('#dc-cat').value = 'insurance'; show(); };
      add.onchange = show; $('#dc-issue').onchange = show;
      ['#dc-amount', '#dc-date'].forEach(id => { $(id).oninput = show; });
      if ($('#dc-prop')) $('#dc-prop').onchange = () => { p = choices.find(x => String(x.id) === $('#dc-prop').value) || start; show(); };
      save.onclick = async () => {
        const f = file.files[0];
        const ok = RentUKLib.docFileOk(f);
        if (!ok.ok) return sheetError(s, ok.error);
        const g = add.checked ? goes() : '', amount = amountNow(), date = $('#dc-date').value, description = $('#dc-desc').value.trim();
        const t = p.tenant;
        if (g) {
          if (!date || (g !== 'check' && !(amount > 0))) return sheetError(s, `Add the ${g === 'check' ? 'date' : 'amount and the date'}, or untick the box to keep only the file.`);
          if (date > todayIso()) return sheetError(s, 'The date can’t be in the future.');
          if (type.value === 'eicr' && $('#dc-next').value && $('#dc-next').value <= date) return sheetError(s, 'The next test must be after the date of the check.');
          if (g === 'cost' && !description) return sheetError(s, 'Say what the cost was for.');
          if (g === 'deposit' && t.depositReceived && date < t.depositReceived) return sheetError(s, `The protected date can’t be before the deposit was received (${ukDate(t.depositReceived)}).`);
        }
        const doc = RentUKLib.cleanDoc({ id: 'doc_' + Date.now(), propertyId: p.id, name: name.value.trim() || f.name, type: type.value, mime: f.type, size: f.size, added: todayIso() });
        save.disabled = true;
        try { await fileStore().put(doc.id, f); }
        catch (e) { save.disabled = false; return sheetError(s, 'Couldn’t save the file: this browser’s storage may be full or blocked.'); }
        documents.push(doc);
        const issue = g === 'cost' && issues.find(i => String(i.id) === $('#dc-issue').value);
        if (issue) {
          // The repair owns its cost record, so the two never count twice.
          Object.assign(issue, { status: 'done', cost: amount, doneOn: date, contractor: issue.contractor || description });
          syncRepairCost(p, issue);
          expenses.find(e => e.issueId === issue.id).docId = doc.id;
        } else if (g === 'cost') expenses.push({ id: Date.now(), date, description, amount, category: $('#dc-cat').value, propertyId: p.id, docId: doc.id });
        else if (g === 'rent') addPayment({ id: 'pay_' + Date.now(), propertyId: p.id, date, amount, note: '', docId: doc.id, ...(former ? { tenancyId: former.tenant.id } : {}) });
        else if (g === 'check') {
          p.compliance = { ...(p.compliance || {}), [type.value]: date, ...(type.value === 'epc' && $('#dc-epc').value ? { epcRating: $('#dc-epc').value } : {}) };
          if (type.value === 'eicr') { if ($('#dc-next').value) p.compliance.eicrNext = $('#dc-next').value; else delete p.compliance.eicrNext; }
        } else if (g === 'deposit') {
          Object.assign(t, { depositAmount: String(amount), depositProtected: date, depositScheme: $('#dc-scheme').value.trim() || t.depositScheme, depositRef: $('#dc-ref').value.trim() || t.depositRef });
          if (!RentUKLib.depositCheck(RentUKLib.nationOf(p), t, todayIso()).late) p.compliance = { ...(p.compliance || {}), deposit: true };
        }
        if (p !== start) { currentPropertyId = p.id; writeAll(store, { currentPropertyId: String(p.id) }); }
        saveData(); closeSheet();
        // Finish where the record landed, so the landlord sees it.
        if (g === 'cost' || g === 'rent') { screen = 'money'; moneyView = g === 'cost' ? 'expenses' : 'rent'; }
        else if (g === 'check' || g === 'deposit') screen = 'checks';
        else { screen = 'property'; propView = 'docs'; }
        render(true);
      };
    });
  }
  // The stored paper behind a cost or payment, if it was filled in from one.
  const docFor = rec => rec && rec.docId && documents.find(d => d.id === rec.docId);
  const docLink = rec => docFor(rec) ? `<button class="link-btn" id="rec-doc">${ICON.doc}See the document</button>` : '';
  const wireDocLink = (s, p, rec) => { const b = s.querySelector('#rec-doc'); if (b) b.onclick = () => docOpenSheet(p, docFor(rec)); };

  // Save a copy of a stored document. Phones (iPhone especially) ignore download links, so they get the share sheet
  // ("Save to Files"); computers get a normal download.
  async function saveDocCopy(d, url) {
    const name = d.name.replace(/[^\w .-]+/g, '_') + (d.mime === 'application/pdf' ? '.pdf' : '.' + d.mime.split('/')[1]);
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], name, { type: d.mime });
      if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: d.name }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  // In-app document viewer: opens the saved PDF or photo on top of RentUK with a Back button (a new browser tab is blocked or lost on phones).
  function showDocViewer(d, url) {
    const old = document.getElementById('doc-view'); if (old) old.remove();
    const isPdf = d.mime === 'application/pdf';
    const v = document.createElement('div');
    v.id = 'doc-view';
    v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', d.name);
    v.innerHTML = `<div class="pv-bar">
        <button class="pill-btn pv-back" id="dv-back">${ICON.back}Back to RentUK</button>
        <span class="grow"></span>
        <button class="btn" id="dv-save">${ICON.down}Save a copy</button>
      </div>
      <div class="dv-body">${isPdf ? '<iframe class="dv-frame" title="Document"></iframe>' : '<img class="dv-img" alt="">'}</div>`;
    document.body.appendChild(v);
    const el = v.querySelector(isPdf ? '.dv-frame' : '.dv-img');
    if (!isPdf) el.alt = d.name;
    el.src = url;
    const close = () => { v.remove(); URL.revokeObjectURL(url); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    v.querySelector('#dv-back').onclick = close;
    v.querySelector('#dv-save').onclick = () => saveDocCopy(d, url);
    v.querySelector('#dv-back').focus();
  }

  function docOpenSheet(p, d) {
    if (!d) return;
    openSheet(esc(d.name), `
      <p class="sheet-lead"><span>${esc(RentUKLib.DOC_TYPES[d.type])} · added ${esc(ukDate(d.added))} · ${sizeText(d.size)}</span></p>
      <div class="stack">
        <button class="btn" id="do-open">${ICON.doc}Open</button>
        <button class="btn btn-ghost" id="do-save">${ICON.down}Save a copy</button>
        <button class="btn btn-quiet" id="do-del">Delete</button>
      </div>`, s => {
      const withFile = async fn => {
        try {
          const blob = fileStore() && await fileStore().get(d.id);
          if (!blob) return showCustomAlert('This file isn’t in this browser. It may have been added on another device or before a restore.', 'File not found');
          // Re-type the blob so it can only open as the PDF or image it was saved as.
          fn(URL.createObjectURL(new Blob([blob], { type: RentUKLib.DOC_MIME.includes(d.mime) ? d.mime : 'application/octet-stream' })));
        } catch (e) { showCustomAlert('Couldn’t open the file storage in this browser.', 'File not available'); }
      };
      s.querySelector('#do-open').onclick = () => withFile(url => { closeSheet(); showDocViewer(d, url); });
      s.querySelector('#do-save').onclick = () => withFile(async url => { await saveDocCopy(d, url); setTimeout(() => URL.revokeObjectURL(url), 60000); });
      s.querySelector('#do-del').onclick = () => {
        openSheet('Delete this document?', `<p class="story">${esc(d.name)} will be removed from this device. This can’t be undone. Any cost, payment or check it filled in stays.</p>
          <div class="sheet-actions"><button class="btn btn-quiet btn-cancel" id="dd-no">Cancel</button><button class="btn btn-danger" id="dd-yes">Delete</button></div>`, s2 => {
          s2.querySelector('#dd-no').onclick = () => docOpenSheet(p, d);
          s2.querySelector('#dd-yes').onclick = async () => {
            try { await fileStore().remove(d.id); } catch (e) { /* the list entry still goes */ }
            documents = documents.filter(x => x !== d); saveData(); closeSheet(); render();
          };
        });
      };
    });
  }

  // A finished repair with a cost becomes one linked cost record (kept in step if edited, removed if reopened).
  // `was`: the wording RentUK gave the cost before this edit.
  function syncRepairCost(p, rec, was) {
    const linked = expenses.find(e => e.issueId === rec.id);
    if (rec.status === 'done' && rec.cost != null && rec.cost > 0) {
      const description = rec.title + (rec.contractor ? ' (' + rec.contractor + ')' : ''), data = { amount: rec.cost, date: rec.doneOn || todayIso(), propertyId: rec.propertyId };
      // The landlord's own wording and category, if changed in Costs, are kept.
      if (linked) Object.assign(linked, data, was === undefined || linked.description === was ? { description } : {});
      else expenses.push({ id: Date.now(), issueId: rec.id, description, category: 'repairs', ...data });
    } else if (linked) expenses = expenses.filter(e => e !== linked);
  }

  // Rent still owed by people who have moved out: record what they pay, or stop chasing it.
  function pastRentSheet(p) {
    const owing = p ? pastArrearsFor(p) : [];
    if (!owing.length) return;
    openSheet('Former tenants', `
      ${owing.map(({ tenant, ledger }, i) => `
      <p class="story"><strong>${esc(tenant.name || 'Former tenant')}</strong> left on ${esc(ukDate(tenant.endedOn))} owing <strong>${money2(ledger.arrears)}</strong>, unpaid since ${esc(ukDate(ledger.oldestUnpaid))}.</p>
      <div class="sheet-actions"><button class="btn btn-quiet" data-settle="${i}">Stop chasing</button><button class="btn" data-paid="${i}">Record payment</button></div>`).join('')}
      <p class="fine">Worked out from the rent due up to the day they left and the payments you recorded. Stop chasing hides the reminder; every payment stays in your records.</p>`, s => {
      s.querySelectorAll('[data-paid]').forEach(b => b.onclick = () => { const o = owing[b.dataset.paid]; paymentSheet(p, null, { tenant: o.tenant, amount: o.ledger.arrears }); });
      s.querySelectorAll('[data-settle]').forEach(b => b.onclick = () => { owing[b.dataset.settle].tenant.settled = true; saveData(); closeSheet(); render(); });
    });
  }

  // England only: the earliest date a new rent can start, and what to write on the official form.
  // RentUK never sends a notice and never changes the recorded rent from here.
  function raiseRentSheet(p) {
    const t = p && p.tenant;
    if (!t || RentUKLib.nationOf(p) !== 'england') return;
    const R = RentUKLib.RENT_INCREASE;
    const rentNow = RentUKLib.rentAt(t, todayIso());
    const startDay = t.leaseStart ? Number(t.leaseStart.slice(8)) : RentUKLib.dueDayOf(t);
    const WHY = {
      notice: `Your tenant must have at least ${R.noticeMonths} months’ notice.`,
      'first-year': 'The rent can’t go up in the first year of a tenancy.',
      'last-rise': 'The rent can go up only once a year.'
    };
    openSheet('Raise the rent', `
      <p class="fine">Rent now: ${money2(rentNow)} a month. For private tenancies in England. Leave the last increase blank if there hasn’t been one.</p>
      <div class="field-row">
        ${field('rr-new', 'New rent (£)', 'number', '', 'inputmode="decimal" step="0.01" min="0"')}
        ${field('rr-notice', 'Notice day', 'date', todayIso())}
      </div>
      <div class="field-row">
        ${field('rr-start', 'Tenancy started', 'date', t.leaseStart)}
        ${field('rr-last', 'Last increase', 'date', RentUKLib.rentRises(t).pop())}
      </div>
      ${field('rr-day', 'Rental month starts on day', 'number', startDay, 'inputmode="numeric" min="1" max="31"')}
      <div class="note" id="rr-out" aria-live="polite"></div>
      <p class="fine">Use ${R.form} every time, even if your tenant agrees, and keep proof that you gave it. They can ask a tribunal to decide if they think the new rent is too high. A guide, not legal advice: <a href="${esc(R.url)}" target="_blank" rel="noopener noreferrer">GOV.UK rules</a>, checked on ${esc(R.verified)}.</p>
      <div class="sheet-actions">
        <a class="btn btn-ghost" href="${esc(R.formPage.url)}" target="_blank" rel="noopener noreferrer">Get ${R.form}</a>
        <button class="btn" id="rr-save">Add to my dates</button>
      </div>`, s => {
      const val = id => s.querySelector(id).value;
      const work = () => {
        const day = Number(val('#rr-day'));
        if (!val('#rr-start')) return { msg: 'Add the date the tenancy started.' };
        if (!val('#rr-notice')) return { msg: 'Add the day you will give notice.' };
        if (val('#rr-start') > val('#rr-notice')) return { msg: 'The notice can’t be given before the tenancy started.' };
        if (val('#rr-last') && val('#rr-last') < val('#rr-start')) return { msg: 'The last increase can’t be before the tenancy started.' };
        if (!Number.isInteger(day) || day < 1 || day > 31) return { msg: 'The start day must be between 1 and 31.' };
        return RentUKLib.earliestRentRise({ noticeOn: val('#rr-notice'), leaseStart: val('#rr-start'), lastRise: val('#rr-last'), periodDay: day })
          || { msg: 'Check the dates above.' };
      };
      const live = () => {
        const r = work(), rent = Math.round(parseFloat(val('#rr-new')) * 100) / 100, out = s.querySelector('#rr-out');
        const err = s.querySelector('.sheet-error'); if (err) err.remove();
        if (r.msg) { out.textContent = r.msg; return; }
        const change = rent > rentNow && rentNow > 0 ? ` ${money2(rent)} is ${money2(rent - rentNow)} a month more (${((rent - rentNow) / rentNow * 100).toFixed(1)}%).`
          : rent > 0 ? ' That is not more than the rent now, so this form is not needed.' : '';
        out.innerHTML = `<strong>Earliest start: ${esc(ukDate(r.from))}</strong><br>${WHY[r.why]} It must also start on the first day of a rental month. Give the notice by ${esc(ukDate(r.noticeBy))}.${esc(change)}`;
      };
      // The rental month normally starts on the day of the month the tenancy began.
      s.querySelector('#rr-start').addEventListener('input', () => { if (val('#rr-start')) s.querySelector('#rr-day').value = Number(val('#rr-start').slice(8)); });
      s.querySelectorAll('input').forEach(i => i.addEventListener('input', live));
      live();
      s.querySelector('#rr-save').onclick = () => {
        const r = work(), rent = Math.round(parseFloat(val('#rr-new')) * 100) / 100;
        if (r.msg) return sheetError(s, r.msg);
        if (!(rent > rentNow)) return sheetError(s, 'Add a new rent that is higher than the rent now.');
        const add = (name, dueDate) => {
          // Trying again with other figures replaces the open reminder instead of adding a second one.
          const open = aobReminders.find(x => !x.completed && x.propertyId === p.id && x.name.startsWith(name.split(':')[0]));
          if (open) Object.assign(open, { name, dueDate });
          else aobReminders.push({ id: `aob_${Date.now()}_${aobReminders.length}`, name, dueDate, completed: false, propertyId: p.id });
        };
        add(`Rent notice: last day to give ${R.form}`, r.noticeBy);
        add(`New rent starts: ${money2(rent)} a month`, r.from);
        saveData(); closeSheet(); render();
        openSheet('Dates added', `
          <p class="story">Give your tenant ${R.form} by <strong>${esc(ukDate(r.noticeBy))}</strong>. The new rent of <strong>${money2(rent)}</strong> can start on <strong>${esc(ukDate(r.from))}</strong>.</p>
          <p class="story">Both dates are on the Checks tab, under your checks. When the new rent starts, change it under Money, Edit rent amount.</p>
          <div class="sheet-actions"><a class="btn btn-ghost" href="${esc(R.formPage.url)}" target="_blank" rel="noopener noreferrer">Get ${R.form}</a><button class="btn" id="rr-done">Done</button></div>`,
          d => { d.querySelector('#rr-done').onclick = closeSheet; });
      };
    });
  }

  // Presumed rent: one tap says it didn't arrive. Nothing is lost, as "Record payment" puts it back.
  function presumedSheet(p, x) {
    openSheet('Rent received?', `
      <p class="story"><strong>${money2(x.amount)}</strong> due on <strong>${esc(ukDate(x.date))}</strong> is counted as received. If it arrived, there is nothing to do.</p>
      <button class="btn" id="pr-no">It didn’t arrive</button>
      <button class="btn btn-ghost" id="pr-edit">A different amount or date</button>`, s => {
      s.querySelector('#pr-no').onclick = () => { payments = payments.filter(y => y !== x); saveData(); closeSheet(); screen = 'money'; moneyView = 'rent'; render(); };
      s.querySelector('#pr-edit').onclick = () => paymentSheet(p, x);
    });
  }
  // Add rent the landlord recorded. It replaces the presumed payment for that month, so nothing counts twice.
  function addPayment(x) {
    const p = properties.find(y => y && y.id === x.propertyId);
    // With rent still owed, new money is catching up on it, so this month's rent stays counted.
    const guess = x.tenancyId || (p && p.tenant && RentUKLib.currentLedger(p, payments, todayIso()).arrears) ? null
      : RentUKLib.presumedFor(payments, x.propertyId, x.date);
    payments = [...payments.filter(y => y !== guess), x];
  }

  // `former` records money from someone who has moved out, so it never counts as the current tenant's rent.
  function paymentSheet(p, existing, former) {
    if (!p) return;
    const L = !former && p.tenant ? ledgerFor(p) : null, month = L ? RentUKLib.rentAt(p.tenant, todayIso()) : 0;
    // After a part payment, offer what is left rather than a whole month.
    const rent = former ? former.amount : (L && L.arrears && L.arrears < month ? L.arrears : month) || '';
    openSheet(existing ? 'Rent payment' : former ? `Payment from ${esc(former.tenant.name || 'former tenant')}` : 'Record a payment', `
      <div class="field-row">
        ${field('pay-amount', 'Amount (£)', 'number', existing ? existing.amount : rent, 'inputmode="decimal" step="0.01" min="0"')}
        ${field('pay-date', 'Date received', 'date', existing ? existing.date : todayIso(), `max="${todayIso()}"`)}
      </div>
      ${field('pay-note', 'Note (optional)', 'text', existing ? existing.note : '', 'maxlength="80" placeholder="Bank transfer" autocomplete="off"')}
      ${existing ? moveField('pay-prop', existing) : ''}
      ${existing ? docLink(existing) : `<button class="link-btn" id="pay-doc">${ICON.doc}Fill in from a photo or PDF</button>`}
      <p class="fine">Record money that has actually arrived. Partial payments are fine.</p>
      <div class="sheet-actions">
        ${existing ? '<button class="btn btn-quiet" id="pay-del">Delete</button>' : ''}
        <button class="btn" id="pay-save">${existing ? 'Save changes' : 'Record payment'}</button>
      </div>`, s => {
      if (!existing) s.querySelector('#pay-doc').onclick = () => docSheet(p, 'rent', former);
      wireDocLink(s, p, existing);
      if (existing) s.querySelector('#pay-del').onclick = () => confirmDelete('Delete this payment?', `${money2(existing.amount)} received on ${ukDate(existing.date)} will be removed, and the rent owed is worked out again. This can’t be undone.`,
        () => { payments = payments.filter(x => x !== existing); saveData(); render(); }, () => paymentSheet(p, existing));
      s.querySelector('#pay-save').onclick = () => {
        const amount = Math.round(parseFloat(s.querySelector('#pay-amount').value) * 100) / 100;
        const date = s.querySelector('#pay-date').value;
        const note = s.querySelector('#pay-note').value.trim();
        if (!(amount > 0) || !date) return sheetError(s, 'Add the amount and the date it arrived.');
        if (date > todayIso()) return sheetError(s, 'The date can’t be in the future.');
        if (existing) { Object.assign(existing, { amount, date, note }); delete existing.auto; moveTo(s, '#pay-prop', existing); }
        else addPayment({ id: 'pay_' + Date.now(), propertyId: p.id, date, amount, note, ...(former ? { tenancyId: former.tenant.id } : {}) });
        saveData(); closeSheet(); screen = 'money'; moneyView = 'rent'; render();
      };
    });
  }

  const costRow = e => `
    <button class="row" data-action="expense" data-id="${esc(e.id)}">
      ${chip(Object.hasOwn(CATEGORY, e.category) ? CATEGORY[e.category][0] : 'sparkle', 'sky', 'ichip-sm')}
      <span class="row-text"><strong>${esc(e.description)}</strong><small>${esc(ukDate(e.date))}${e.repeat ? `${NB}· repeats${NB}${e.repeat}` : ''}</small></span>
      <span class="amount">${money2(e.amount)}</span>
    </button>`;
  const REPEAT_WORD = { monthly: 'every month', quarterly: 'every 3 months', yearly: 'every year' };

  const FAB_COST = `<button class="fab" data-action="add-expense" aria-label="Add a cost">${ICON.plus}</button>`;
  // Each category falls in one HMRC SA105 box (RentUKLib.sa105Box). Keys are saved with each cost: never rename one.
  const CATEGORY = {
    repairs: ['hammer', 'Repairs'], maintenance: ['wrench', 'Maintenance'], insurance: ['checks', 'Insurance'],
    rates: ['pound', 'Council tax & rates'], utilities: ['bolt', 'Utilities & services'],
    fees: ['doc', 'Agent & legal fees'], replacement: ['clipboard', 'Replacing furnishings'],
    mortgage: ['house', 'Mortgage interest'], other: ['sparkle', 'Other']
  };
  const money2 = n => (Number(n) < 0 ? '−' : '') + '£' + Math.abs(Number(n || 0)).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function onAppClick(e) {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.tab) return go(t.dataset.tab);
    if (t.dataset.page) {
      pageAt[t.dataset.page] = (pageAt[t.dataset.page] || 0) + Number(t.dataset.dir);
      render();
      const again = document.querySelector(`[data-page="${t.dataset.page}"][data-dir="${t.dataset.dir}"]:not([disabled])`)
        || document.querySelector(`[data-page="${t.dataset.page}"]:not([disabled])`);
      if (again) again.focus();
      return;
    }
    if (t.dataset.money) { moneyView = t.dataset.money; render(); document.querySelector(`[data-money="${moneyView}"]`).focus(); return; }
    const a = t.dataset.action;
    if (!a) return;
    const p = getCurrentProperty();
    const actions = {
      setup: showSetupWizard,
      'add-property': () => showSetupWizard(),
      'edit-property': () => propertySheet(p),
      menu: menuSheet,
      properties: propertiesSheet,
      tenant: () => tenantSheet(p),
      contact: () => contactSheet(p),
      share: shareScore,
      calendar: exportCalendar,
      'move-in': openMoveInPack,
      data: dataSheet,
      feedback: feedbackSheet,
      about: aboutSheet,
      resources: resourcesSheet,
      ask: () => openChat(p),
      'tax-info': taxInfoSheet,
      'mtd-steps': mtdSheet,
      'tax-summary': () => pickTaxYear('Tax summary', y => showPrintView(`RentUK tax summary ${RentUKLib.taxYear(y).label.replace('/', '-')}`, taxSummaryBody(y))),
      upcoming: upcomingSheet,
      'export-csv': () => pickTaxYear('Export for accountant', exportLedgerCsv),
      'check-info': () => checkInfoSheet(t.dataset.key),
      'add-expense': () => expenseSheet(p),
      'home-list': () => { homeList = true; delete pageAt.attn; render(true); },
      'home-back': () => { homeList = false; render(true); },
      'add-home': () => window.RentUKPwa && window.RentUKPwa.add(),
      attn: () => {
        homeList = false;
        if (t.dataset.prop && t.dataset.prop !== String(p.id)) { currentPropertyId = t.dataset.prop; writeAll(store, { currentPropertyId: String(currentPropertyId) }); }
        // Overdue rent: open the Rent view (not whichever Money view was open last) with the payment form ready.
        if (t.dataset.act === 'rent') { screen = 'money'; moneyView = 'rent'; render(true); paymentSheet(getCurrentProperty()); }
        else if (t.dataset.act === 'past-rent') { screen = 'money'; moneyView = 'rent'; render(true); pastRentSheet(getCurrentProperty()); }
        else if (t.dataset.act === 'repairs') { screen = 'property'; propView = 'repairs'; render(true); }
        // One check that needs doing: open that check's form straight away, with the Checks tab behind it.
        else if (t.dataset.key && t.dataset.go === 'checks') { go('checks'); checkInfoSheet(t.dataset.key); }
        else if (t.dataset.act === 'tenant') { render(); tenantSheet(getCurrentProperty()); }
        else if (t.dataset.act === 'tenant-dep') { render(); tenantSheet(getCurrentProperty(), 'dep'); }
        else go(t.dataset.go || 'home');
      },
      'add-payment': () => paymentSheet(p),
      'past-rent': () => pastRentSheet(p),
      'raise-rent': () => raiseRentSheet(p),
      restore: pickBackup,
      'tenant-rent': () => tenantSheet(p, 'rent'),
      repairs: () => { screen = 'property'; propView = 'repairs'; render(true); },
      'prop-back': () => { propView = 'main'; render(true); },
      'add-issue': () => issueSheet(p),
      docs: () => { screen = 'property'; propView = 'docs'; render(true); },
      'add-doc': () => docSheet(p),
      report: reportSheet,
      doc: () => docOpenSheet(p, documents.find(x => String(x.id) === t.dataset.id)),
      issue: () => issueSheet(p, issues.find(x => String(x.id) === t.dataset.id)),
      payment: () => { const x = payments.find(y => String(y.id) === t.dataset.id); return x && x.auto ? presumedSheet(p, x) : paymentSheet(p, x); },
      expense: () => expenseSheet(p, expenses.find(x => String(x.id) === t.dataset.id)),
      'add-date': () => dateSheet(),
      idea: () => dateSheet(null, null, t.dataset.name),
      date: () => dateSheet(t.dataset.kind, t.dataset.id),
      'toggle-date': () => t.dataset.kind === 'aob' ? toggleAOBStatus(t.dataset.id) : toggleReminderStatus(t.dataset.id)
    };
    if (actions[a]) actions[a]();
  }

  // ---- The phone's Back button closes what is open, then goes to Home, and only then leaves RentUK ----
  // One history entry is kept while there is somewhere to go back to, so Back never drops a half-filled form by leaving the page.
  const LAYERS = [['#delete-all-dialog', '#delete-cancel'], ['#doc-view', '#dv-back'], ['#print-view', '#pv-back'], ['#sheet', '.sheet-close'], ['#chat-screen', '#c-back'], ['#setup-wizard', '.wizard-back'], ['#setup-wizard', '.wizard-close']];
  const openLayer = () => LAYERS.map(([box, btn]) => { const el = document.querySelector(box); return el && el.querySelector(btn); }).find(Boolean);
  const canGoBack = () => !!openLayer() || (properties.length > 0 && (screen !== 'home' || homeList));
  function holdBack() {
    if (canGoBack() && !(history.state && history.state.rentuk)) history.pushState({ rentuk: true }, '');
  }
  document.addEventListener('click', () => setTimeout(holdBack)); // after the tap has opened or changed something
  window.addEventListener('popstate', e => {
    if (e.state && e.state.rentuk) return; // the browser's Forward button
    const btn = openLayer();
    if (btn) btn.click();
    else if (screen === 'property' && propView !== 'main') { propView = 'main'; render(true); }
    else if (canGoBack()) go('home');
    else return history.back(); // nothing left to close: really leave
    holdBack();
  });

  // ---- Sheets: every form opens here, sized to fit the screen ----
  function openSheet(title, body, onMount) {
    closeSheet();
    const overlay = document.createElement('div');
    overlay.className = 'sheet-overlay';
    overlay.id = 'sheet';
    overlay.innerHTML = `<div class="sheet"><div class="sheet-head"><h3>${title}</h3>
      <button class="icon-btn sheet-close" aria-label="Close">${ICON.close}</button></div>${body}</div>`;
    document.body.appendChild(overlay);
    makeDialog(overlay, closeSheet);
    overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('.sheet-close')) closeSheet(); });
    if (onMount) onMount(overlay);
    pinEnds(overlay.querySelector('.sheet'));
    const input = overlay.querySelector('.sheet input');
    const first = (input && input.offsetParent && input) || overlay.querySelector('.sheet input, .sheet select, .sheet button:not(.sheet-close)') || overlay.querySelector('.sheet-close');
    focusAtTop(overlay, first);
    return overlay;
  }
  // A form taller than the screen keeps its title and buttons in view while the middle scrolls (see .scrolls in style.css).
  function pinEnds(box) {
    const check = () => box.classList.toggle('scrolls', box.scrollHeight > box.clientHeight + 1);
    check();
    if (window.ResizeObserver) new ResizeObserver(check).observe(box);
  }
  function closeSheet() { const s = document.getElementById('sheet'); if (s) s.remove(); }

  // Nothing is deleted on one tap: say what goes, and let the landlord go back to the form.
  function confirmDelete(title, text, onYes, onNo) {
    openSheet(esc(title), `<p class="story">${esc(text)}</p>
      <div class="sheet-actions"><button class="btn btn-quiet btn-cancel" id="cd-no">Cancel</button><button class="btn btn-danger" id="cd-yes">Delete</button></div>`, s => {
      s.querySelector('#cd-no').onclick = onNo;
      s.querySelector('#cd-yes').onclick = () => { onYes(); closeSheet(); };
    });
  }
  // Lets a cost, payment or repair recorded against the wrong property be moved. Only shown with more than one property.
  const moveField = (id, rec) => properties.length > 1 ? `<label class="field" for="${id}"><span>Property</span><select id="${id}">${properties
    .map(x => `<option value="${esc(x.id)}" ${x.id === rec.propertyId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : '';
  function moveTo(s, id, rec) {
    const el = s.querySelector(id), to = el && properties.find(x => String(x.id) === el.value);
    if (!to || to.id === rec.propertyId) return;
    rec.propertyId = to.id;
    delete rec.tenancyId; // the former tenant it was from belongs to the old property
    if (docFor(rec)) docFor(rec).propertyId = to.id;
    currentPropertyId = to.id; // show it where it went (saved by saveData)
  }

  const field = (id, label, type, value, extra = '') =>
    `<label class="field" for="${id}"><span>${label}</span><input id="${id}" type="${type}" value="${esc(value == null ? '' : value)}" ${extra}></label>`;

  // Add the repeating costs that have fallen due since RentUK was last open. The landlord is told on the Costs screen.
  let repeatsAdded = [];
  function addRepeats() {
    const r = RentUKLib.addDueRepeats(expenses, todayIso(), new Set(properties.filter(p => p.letEnded).map(p => p.id)));
    expenses = r.list;
    return r.added;
  }
  function repeatsNote(p) {
    const n = repeatsAdded.filter(id => expenses.some(e => e.id === id && e.propertyId === p.id)).length;
    return n ? `<p class="fine keep">Added for you: ${n} repeating ${n === 1 ? 'cost' : 'costs'}. If the amount changed, edit the newest one.</p>` : '';
  }

  function expenseSheet(p, existing) {
    let cat = existing ? existing.category : 'repairs';
    const series = existing ? RentUKLib.seriesOf(expenses, existing) : [], others = series.length - 1;
    const newest = RentUKLib.newestOf(series), carrier = series.find(e => e.repeat);
    // Only the newest of a series sets what happens next. One-off repair costs belong to the repair and never repeat.
    const canRepeat = !p.letEnded && (!existing || (!existing.issueId && (carrier ? carrier === existing : newest === existing)));
    // A finished repair's cost: the two are one record to the landlord, so a change here changes the repair as well.
    const repair = existing && existing.issueId ? issues.find(i => i.id === existing.issueId) : null;
    openSheet(existing ? 'Cost' : 'Add a cost', `
      ${field('x-desc', 'What was it?', 'text', existing && existing.description, 'placeholder="Boiler repair" autocomplete="off"')}
      <div class="field-row">
        ${field('x-amount', 'Amount (£)', 'number', existing && existing.amount, 'inputmode="decimal" step="0.01" min="0" placeholder="0.00"')}
        ${field('x-date', 'Date', 'date', existing ? existing.date : todayIso(), `max="${todayIso()}"`)}
      </div>
      <div class="chips" role="group" aria-label="Category">
        ${Object.entries(CATEGORY).map(([k, [ic, label]]) => `<button class="chip ${k === cat ? 'on' : ''}" data-cat="${k}" aria-pressed="${k === cat}">${ICON[ic]}${label}</button>`).join('')}
      </div>
      ${canRepeat ? `<label class="field field-inline" for="x-repeat"><span>Repeats</span><select id="x-repeat"><option value="">Never</option>${Object.entries(REPEAT_WORD)
        .map(([k, w]) => `<option value="${k}" ${existing && existing.repeat === k ? 'selected' : ''}>${w[0].toUpperCase() + w.slice(1)}</option>`).join('')}</select></label>
      <p class="fine" id="x-next" hidden></p>` : carrier ? '<p class="fine">An earlier one of a repeating cost. Open the newest one to change or stop the repeat.</p>' : ''}
      ${others > 0 ? `<label class="check-line" for="x-all"><input id="x-all" type="checkbox"><span>Do this to all ${series.length} of these costs</span></label>` : ''}
      ${existing && !repair ? moveField('x-prop', existing) : ''}
      ${repair ? `<p class="fine">This is the cost of the repair “${esc(repair.title)}”. Changes here update the repair too.</p>` : ''}
      ${existing ? docLink(existing) : `<button class="link-btn" id="x-doc">${ICON.doc}Fill in from a receipt or invoice</button>`}
      <div class="sheet-actions">
        ${existing ? '<button class="btn btn-quiet" id="x-del">Delete</button>' : ''}
        <button class="btn" id="x-save">${existing ? 'Save changes' : 'Add cost'}</button>
      </div>`, s => {
      s.querySelectorAll('.chip').forEach(c => c.onclick = () => {
        cat = c.dataset.cat;
        s.querySelectorAll('.chip').forEach(o => { o.classList.toggle('on', o === c); o.setAttribute('aria-pressed', o === c); });
      });
      if (!existing) s.querySelector('#x-doc').onclick = () => docSheet(p, 'invoice');
      wireDocLink(s, p, existing);
      const forAll = () => others > 0 && s.querySelector('#x-all').checked;
      const repeatEl = s.querySelector('#x-repeat'), dateEl = s.querySelector('#x-date');
      // What saving will do: the dates already due are added straight away, so say how many before the landlord saves.
      const plan = () => {
        const repeat = repeatEl ? repeatEl.value : '', date = dateEl.value;
        if (!repeat || !date) return null;
        // A payment that went out a day or two off its usual date must not move the whole plan.
        const keep = existing && existing.repeat === repeat && (others > 0 || existing.date === date);
        const day = keep ? existing.repeatDay : Number(date.slice(8));
        return { repeat, keep, ...RentUKLib.repeatDates(keep ? existing.nextOn : RentUKLib.nextRepeat(date, repeat, day), repeat, day, todayIso()) };
      };
      const showPlan = () => {
        const el = s.querySelector('#x-next'), r = plan();
        if (!el) return;
        el.hidden = !r || dateEl.value > todayIso();
        if (r) el.textContent = r.due.length > RentUKLib.REPEAT_MAX ? 'That start date is too long ago to repeat from.'
          : `${r.due.length ? `Adds ${r.due.length} more up to today. ` : ''}Next one: ${ukDate(r.next)}.`;
      };
      if (repeatEl) { repeatEl.onchange = showPlan; dateEl.addEventListener('change', showPlan); showPlan(); }
      if (existing) s.querySelector('#x-del').onclick = () => {
        const all = forAll(), gone = all ? series : [existing];
        const after = !carrier ? '' : all ? ' It stops repeating.' : others > 0 ? ` The repeat carries on from ${ukDate(carrier.nextOn)}.` : ' It stops repeating.';
        confirmDelete(all ? `Delete all ${gone.length} costs?` : 'Delete this cost?', `${existing.description}, ${all ? `${gone.length} costs adding up to ${money2(gone.reduce((a, e) => a + e.amount, 0))}` : money2(existing.amount)}, will be removed from your costs and tax figures.${repair ? ' The repair itself stays, with no cost.' : ''}${after} This can’t be undone.`, () => {
          expenses = RentUKLib.removeCosts(expenses, gone);
          if (repair) repair.cost = null;
          saveData(); render();
        }, () => expenseSheet(p, existing));
      };
      s.querySelector('#x-save').onclick = () => {
        const description = s.querySelector('#x-desc').value.trim();
        const amount = Math.round(parseFloat(s.querySelector('#x-amount').value) * 100) / 100;
        const date = s.querySelector('#x-date').value;
        if (!description || Number.isNaN(amount) || !date) return sheetError(s, 'Add what it was, the amount and the date.');
        if (!(amount > 0)) return sheetError(s, 'The amount must be more than £0. For a refund, lower the cost it belongs to.');
        if (date > todayIso()) return sheetError(s, 'The date can’t be in the future. Add the cost once you have paid it.');
        const r = plan();
        if (r && r.due.length > RentUKLib.REPEAT_MAX) return sheetError(s, 'That start date is too long ago to repeat from. Choose a later one.');
        const cost = existing || { id: Date.now(), propertyId: p.id };
        Object.assign(cost, { description, amount, date, category: cat });
        if (!existing) expenses.push(cost);
        else {
          if (repair) Object.assign(repair, { cost: amount, doneOn: date });
          if (forAll()) series.forEach(e => { if (e !== existing) { Object.assign(e, { description, amount, category: cat }); moveTo(s, '#x-prop', e); } });
          moveTo(s, '#x-prop', existing);
        }
        if (repeatEl && !r) RentUKLib.stopRepeat(cost);
        else if (r && !r.keep) RentUKLib.setRepeat(cost, r.repeat);
        addRepeats();
        saveData(); closeSheet(); moneyView = 'expenses'; screen = 'money'; render();
      };
    });
  }

  function dateSheet(kind, id, preset) {
    const list = kind === 'aob' ? aobReminders : reminders;
    const existing = kind ? list.find(r => String(r.id) === String(id)) : null;
    const p = getCurrentProperty();
    let scope = existing ? (existing.propertyId ? 'one' : 'all') : 'one';
    const canScope = kind !== 'std' && properties.length > 1;
    openSheet(existing ? 'Key date' : 'Add a date', `
      ${field('d-name', 'What is it?', 'text', existing ? existing.name : preset, 'placeholder="Check smoke alarms" autocomplete="off"')}
      ${field('d-date', 'When', 'date', existing && existing.dueDate)}
      ${canScope ? `<div class="seg seg-2" role="group" aria-label="Which properties">
        <button data-scope="one" class="${scope === 'one' ? 'on' : ''}" aria-pressed="${scope === 'one'}">This property</button>
        <button data-scope="all" class="${scope === 'all' ? 'on' : ''}" aria-pressed="${scope === 'all'}">All properties</button>
      </div>` : ''}
      <div class="sheet-actions">
        ${existing ? '<button class="btn btn-quiet" id="d-del">Delete</button>' : ''}
        <button class="btn" id="d-save">${existing ? 'Save' : 'Add date'}</button>
      </div>`, s => {
      if (preset) s.querySelector('#d-date').focus();
      s.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => {
        scope = b.dataset.scope;
        s.querySelectorAll('[data-scope]').forEach(o => { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', o === b); });
      });
      if (existing) s.querySelector('#d-del').onclick = () => confirmDelete('Delete this date?', `${existing.name} will be removed${properties.length > 1 && !existing.propertyId ? ' for all your properties' : ''}. This can’t be undone.`,
        () => { if (kind === 'aob') deleteAOBReminder(existing.id); else deleteReminder(existing.id); }, () => dateSheet(kind, id));
      s.querySelector('#d-save').onclick = () => {
        const name = s.querySelector('#d-name').value.trim();
        const dueDate = s.querySelector('#d-date').value;
        if (!name) return sheetError(s, 'Give it a name.');
        const propertyId = kind === 'std' ? null : (scope === 'all' && canScope) ? null : (p ? p.id : null);
        if (existing) Object.assign(existing, kind === 'std' ? { name, dueDate } : { name, dueDate, propertyId });
        else aobReminders.push({ id: 'aob_' + Date.now(), name, dueDate, completed: false, propertyId });
        saveData(); closeSheet(); render();
      };
    });
  }

  // Tenant, rent and deposit in one sheet with three tabs, so it never needs scrolling.
  function tenantSheet(p, startTab) {
    if (!p) return;
    const t = p.tenant || {};
    const nation = RentUKLib.nationOf(p);
    let tab = startTab || 'who';
    const past = (p.pastTenants || []).length, undo = RentUKLib.lastEnded(p);
    const hasRent = parseFloat(t.rentAmount) > 0, rentNow = RentUKLib.rentAt(t, todayIso()), next = RentUKLib.nextRent(t, todayIso());
    openSheet(`Tenancy · ${esc(p.name)}`, `
      <div class="seg seg-3" role="tablist" aria-label="Tenancy details">
        <button data-ttab="who" role="tab">Tenant</button><button data-ttab="rent" role="tab">Rent</button><button data-ttab="dep" role="tab">Deposit</button>
      </div>
      <div class="tpanel" data-panel="who">
        ${field('t-name', 'Name', 'text', t.name, 'autocomplete="off" maxlength="80"')}
        ${field('t-contact', 'Phone or email', 'text', t.contact, 'autocomplete="off" maxlength="120"')}
        <div class="field-row">
          ${field('t-start', 'Tenancy start', 'date', t.leaseStart)}
          ${field('t-end', nation === 'england' ? 'Fixed term end (if any)' : 'Tenancy end (if any)', 'date', t.leaseEnd)}
        </div>
        ${nation === 'england' ? '<p class="fine">Since 1 May 2026, private tenancies in England are periodic (rolling). Section 21 is abolished; ending one needs a legal ground.</p>' : ''}
        ${past ? `<p class="fine">${past} past ${past === 1 ? 'tenancy' : 'tenancies'} kept in your records.</p>` : ''}
        ${undo ? `<button class="link-btn" id="t-undo">Ended by mistake? Bring back ${esc(undo.name || 'the last tenancy')}</button>` : ''}
      </div>
      <div class="tpanel" data-panel="rent" hidden>
        <div class="field-row">
          ${field('t-rent', 'Monthly rent (£)', 'number', t.rentAmount, 'inputmode="decimal" min="0" step="0.01"')}
          ${field('t-due', 'Due on day', 'number', t.rentDueDay || (t.leaseStart ? Number(t.leaseStart.slice(8)) : ''), 'inputmode="numeric" min="1" max="31" placeholder="1"')}
        </div>
        ${field('t-from', 'Track rent from', 'date', t.rentFrom || t.leaseStart || todayIso())}
        ${hasRent ? `<label class="check-line" for="t-fix"><input id="t-fix" type="checkbox"><span>I’m fixing a wrong amount</span></label>
        ${field('t-change', 'New amount applies from', 'date', next ? next.from : todayIso())}` : ''}
        <p class="fine" id="t-rent-note">${hasRent ? (next ? `The rent is ${money2(rentNow)} now. ` : '') + 'A new amount counts only from its date. Tick the box if the old amount was never right.' : 'RentUK counts the rent as received on each due date from the tracking date.'}</p>
      </div>
      <div class="tpanel" data-panel="dep" hidden>
        <div class="field-row">
          ${field('t-dep', 'Deposit (£)', 'number', t.depositAmount, 'inputmode="decimal" min="0" step="0.01" placeholder="0 if none"')}
          ${field('t-scheme', 'Scheme', 'text', t.depositScheme, 'maxlength="60" autocomplete="off" placeholder="e.g. DPS"')}
        </div>
        ${field('t-ref', 'Scheme reference', 'text', t.depositRef, 'maxlength="60" autocomplete="off"')}
        <div class="field-row">
          ${field('t-dreceived', 'Received on', 'date', t.depositReceived, `max="${todayIso()}"`)}
          ${field('t-dprotected', 'Protected on', 'date', t.depositProtected, `max="${todayIso()}"`)}
        </div>
        <p class="fine dep-live" aria-live="polite"></p>
      </div>
      <div class="sheet-actions">
        ${p.tenant ? '<button class="btn btn-quiet" id="t-end-tenancy">End tenancy</button>' : ''}
        <button class="btn" id="t-save">Save</button>
      </div>`, s => {
      const show = name => {
        tab = name;
        s.querySelectorAll('[data-ttab]').forEach(b => { const on = b.dataset.ttab === name; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
        s.querySelectorAll('.tpanel').forEach(x => { x.hidden = x.dataset.panel !== name; });
      };
      s.querySelectorAll('[data-ttab]').forEach(b => b.onclick = () => show(b.dataset.ttab));
      show(tab);
      const read = () => ({
        rentAmount: s.querySelector('#t-rent').value, depositAmount: s.querySelector('#t-dep').value,
        depositReceived: s.querySelector('#t-dreceived').value, depositProtected: s.querySelector('#t-dprotected').value
      });
      const live = () => {
        const d = RentUKLib.depositCheck(nation, read(), todayIso());
        const bits = [];
        if (d.cap != null) bits.push(d.overCap ? `Over the legal cap of ${money2(d.cap)} (${d.capText}).` : `Legal cap: ${money2(d.cap)} (${d.capText}).`);
        else if (nation === 'wales') bits.push('No cap on security deposits was found for Wales (a holding deposit is capped at 1 week’s rent).');
        if (d.deadline) bits.push(d.protectedOn ? (d.late ? `Protected after the deadline (${ukDate(d.deadline)}, ${d.deadlineText}). Get advice.` : 'Protection date is within the deadline. The required information must also be given to the tenant.') : `Protect it by ${ukDate(d.deadline)} (${d.deadlineText}).`);
        const el = s.querySelector('.dep-live'); el.textContent = bits.join(' '); el.classList.toggle('t-bad', d.overCap || d.late);
      };
      ['#t-rent', '#t-dep', '#t-dreceived', '#t-dprotected'].forEach(id => s.querySelector(id).addEventListener('input', live));
      live();
      const change = s.querySelector('#t-change');
      if (change) change.addEventListener('input', () => { change.dataset.touched = '1'; });
      // Fixing a wrong amount replaces it for its whole time, so there is no start date to pick.
      const fix = s.querySelector('#t-fix');
      if (fix) fix.onchange = () => {
        s.querySelector('[for="t-change"]').hidden = fix.checked;
        s.querySelector('#t-rent-note').textContent = fix.checked ? `Replaces ${money2(rentNow)} for as long as it was recorded, so past months and tax are worked out again.${next ? ` The change on ${ukDate(next.from)} stays.` : ''}`
          : 'A new amount counts only from its date. Tick the box if the old amount was never right.';
        if (next) s.querySelector('#t-rent').value = fix.checked ? rentNow : t.rentAmount;
        live();
      };
      // A new tenancy that starts soon, or began in the last month, is tracked from its first day.
      // An older start is left alone: counting from it would show every past month as unpaid.
      // Correcting the start later moves both the tracking date and the due day, if they came from it.
      const start = s.querySelector('#t-start'), from = s.querySelector('#t-from'), dueEl = s.querySelector('#t-due');
      [from, dueEl].forEach(el => el.addEventListener('input', () => { el.dataset.touched = '1'; }));
      const startDay = t.leaseStart ? Number(t.leaseStart.slice(8)) : 0;
      start.addEventListener('input', () => {
        if (!start.value) return;
        if (!from.dataset.touched && t.leaseStart && t.rentFrom === t.leaseStart) from.value = start.value;
        else if (!from.dataset.touched && !t.leaseStart) from.value = daysFrom(start.value) >= -31 ? start.value : t.rentFrom || todayIso();
        if (!dueEl.dataset.touched && (!t.rentDueDay || t.rentDueDay === startDay)) dueEl.value = Number(start.value.slice(8));
      });
      if (undo) s.querySelector('#t-undo').onclick = () => { Object.assign(p, RentUKLib.reopenTenancy(p)); saveData(); closeSheet(); render(); };
      const end = s.querySelector('#t-end-tenancy');
      if (end) end.onclick = () => endTenancySheet(p);
      s.querySelector('#t-save').onclick = () => {
        const name = s.querySelector('#t-name').value.trim();
        // The rent can be saved or changed before the tenant has a name (setup asks only for the rent).
        if (!name && (t.name || !(parseFloat(s.querySelector('#t-rent').value) > 0))) { show('who'); return sheetError(s, 'Add the tenant’s name.'); }
        const due = parseInt(s.querySelector('#t-due').value, 10);
        if (s.querySelector('#t-due').value && !(due >= 1 && due <= 31)) { show('rent'); return sheetError(s, 'The due day must be between 1 and 31.'); }
        const r = read();
        if (r.depositProtected && r.depositReceived && r.depositProtected < r.depositReceived) { show('dep'); return sheetError(s, 'The protected date can’t be before the date it was received.'); }
        const oldRent = parseFloat(t.rentAmount) || 0, newRent = parseFloat(r.rentAmount) || 0;
        const changeEl = s.querySelector('#t-change');
        if (hasRent && !(newRent > 0)) { show('rent'); return sheetError(s, 'Add the monthly rent. If the tenant has left, use End tenancy.'); }
        const fixed = fix && fix.checked && newRent > 0 ? RentUKLib.correctRent(t, newRent, todayIso()) : null;
        const rentHistory = fixed ? fixed.rentHistory : oldRent > 0 && changeEl
          ? RentUKLib.changeRent(t, newRent, changeEl.value || todayIso(), changeEl.dataset.touched === '1') : t.rentHistory;
        const raised = newRent > rentNow && !fixed;
        p.tenant = { ...t, name, contact: s.querySelector('#t-contact').value.trim(), leaseStart: s.querySelector('#t-start').value,
          leaseEnd: s.querySelector('#t-end').value, rentAmount: fixed ? fixed.rentAmount : newRent, rentHistory,
          rentDueDay: due || undefined, rentFrom: s.querySelector('#t-from').value || undefined,
          depositAmount: r.depositAmount === '' ? undefined : String(Math.max(0, parseFloat(r.depositAmount) || 0)),
          depositScheme: s.querySelector('#t-scheme').value.trim() || undefined, depositRef: s.querySelector('#t-ref').value.trim() || undefined,
          depositReceived: r.depositReceived || undefined, depositProtected: r.depositProtected || undefined };
        payments = RentUKLib.rentEdited(p, t, payments, todayIso());
        // Fewer taps: a protected deposit ticks the deposit check; recording a deposit of £0 marks it not applicable.
        const comp = { ...(p.compliance || {}) };
        const depNow = RentUKLib.depositCheck(nation, r, todayIso());
        if (r.depositProtected && !depNow.late) comp.deposit = true;
        else if (r.depositAmount !== '' && parseFloat(r.depositAmount) === 0) comp.deposit = 'na';
        // A deposit added later, or a protected date taken back out, means the check is no longer answered.
        else if ((parseFloat(r.depositAmount) > 0 && comp.deposit === 'na') || (t.depositProtected && !r.depositProtected && comp.deposit === true)) delete comp.deposit;
        // The new rent is recorded, so the two dates "Raise the rent" added are done.
        if (raised) aobReminders.filter(a => a.propertyId === p.id && !a.completed && /^(Rent notice: last day|New rent starts:)/.test(a.name)).forEach(a => { a.completed = true; });
        p.compliance = comp;
        saveData(); closeSheet(); render();
      };
    });
  }

  const perTenancyLabels = p => RentUKLib.NATION_ITEMS(RentUKLib.nationOf(p)).filter(i => i.perTenancy).map(i => esc(i.label.replace(/^(?!CO |Right to Rent)[A-Z](?=[a-z])/, c => c.toLowerCase()))).join(', ');
  // Ending a tenancy keeps it in the property's history; it never deletes payments or records.
  function endTenancySheet(p) {
    const t = p.tenant;
    if (!t) return;
    openSheet('End this tenancy?', `
      <p class="story">${esc(t.name || 'This tenant')} moves to the property’s past tenancies. Their rent payments and records stay, and any rent they still owe stays on Home. Use this after the tenant has left; RentUK never sends notices.</p>
      <p class="story">Checks done for each tenant (${perTenancyLabels(p)}) go back to not recorded, ready for the next one.</p>
      ${field('e-date', 'Tenancy ended on', 'date', todayIso(), `max="${todayIso()}"`)}
      ${RentUKLib.nationOf(p) === 'england' ? '<p class="fine">In England, a landlord can only end a tenancy using a legal ground and the correct notice. Get advice before serving any notice.</p>' : '<p class="fine">Ending a tenancy has legal rules on notice. Get advice before serving any notice.</p>'}
      <div class="sheet-actions"><button class="btn btn-quiet btn-cancel" id="e-no">Cancel</button><button class="btn" id="e-yes">End tenancy</button></div>`, s => {
      s.querySelector('#e-no').onclick = () => tenantSheet(p);
      s.querySelector('#e-yes').onclick = () => {
        const endedOn = s.querySelector('#e-date').value || todayIso();
        if (endedOn > todayIso()) return sheetError(s, 'The date can’t be in the future. End the tenancy once the tenant has left.');
        if (t.leaseStart && endedOn < t.leaseStart) return sheetError(s, `The end can’t be before the tenancy started (${ukDate(t.leaseStart)}).`);
        Object.assign(p, RentUKLib.endTenancy(p, endedOn, 'ten_' + Date.now()));
        payments = payments.filter(x => !(x.auto && x.propertyId === p.id && x.date > endedOn)); // they had already left
        saveData(); closeSheet(); render();
      };
    });
  }

  const contactWays = RentUKLib.contactWays;

  function contactSheet(p) {
    const t = p && p.tenant;
    if (!t) return tenantSheet(p);
    const { email, phone } = contactWays(t.contact), phones = RentUKLib.phonesIn(t.contact);
    // Joint tenants: a Call and Text button for each number, told apart by its last three digits.
    const which = n => phones.length > 1 ? ` …${n.slice(-3)}` : '';
    const way = (href, icon, tone, label) => `<a class="way" href="${esc(href)}">${chip(icon, tone)}${label}</a>`;
    openSheet(esc(t.name), `
      <p class="sheet-lead"><span>${esc(p.name)}${t.leaseEnd ? ` · lease ends ${esc(ukDate(t.leaseEnd))}` : ''}${t.rentAmount ? ` · ${money(RentUKLib.rentAt(t, todayIso()))} a month` : ''}</span></p>
      ${phone || email ? `<div class="ways">
        ${phones.map(n => way('tel:' + n, 'phone', 'sky', 'Call' + which(n)) + way('sms:' + n, 'chat', 'indigo', 'Text' + which(n))).join('')}
        ${email ? way('mailto:' + email + '?subject=' + encodeURIComponent(p.name), 'mail', 'sky', 'Email') : ''}
      </div>` : '<p class="story">No phone number or email saved yet.</p>'}
      <button class="btn btn-ghost" id="t-edit">Edit tenant and rent</button>`, s => {
      s.querySelector('#t-edit').onclick = () => tenantSheet(p);
    });
  }

  function propertiesSheet() {
    const cur = getCurrentProperty();
    const ended = properties.filter(p => p.letEnded);
    const pick = p => `
        <button class="pick ${cur && p.id === cur.id ? 'on' : ''}" data-id="${esc(p.id)}" aria-pressed="${!!(cur && p.id === cur.id)}">
          ${chip('house', 'indigo', 'ichip-sm')}<strong>${esc(p.name)}</strong>${cur && p.id === cur.id ? ICON.tick : ''}</button>`;
    openSheet('Your properties', `
      <div class="pick-list">${activeProperties().map(pick).join('')}</div>
      ${ended.length ? `<div class="list-head"><span>No longer let</span></div><div class="pick-list">${ended.map(pick).join('')}</div>` : ''}
      <button class="btn btn-add" id="p-add">${ICON.plus}Add a property</button>`, s => {
      s.querySelectorAll('.pick').forEach(b => b.onclick = () => { closeSheet(); Object.keys(pageAt).forEach(k => delete pageAt[k]); setCurrentProperty(b.dataset.id); });
      s.querySelector('#p-add').onclick = () => { closeSheet(); showSetupWizard(); };
    });
  }

  function menuSheet() {
    const item = (action, icon, title, text) =>
      `<button class="pick menu-item" data-go="${action}"><span class="menu-ico mi-${action}">${ICON[icon]}</span><span class="grow"><strong>${title}</strong><small>${text}</small></span>${ICON.chevron}</button>`;
    openSheet('Menu', `
      <div class="pick-list">
        ${item('data', 'lock', 'Your data', 'Backup, restore, delete')}
        ${item('resources', 'doc', 'Helpful resources', 'Checklists and official GOV.UK pages')}
        ${item('feedback', 'chat', 'Feedback', 'Tell us what to fix')}
        ${item('about', 'info', 'Why RentUK?', 'Your App. Your Data. Your Choice.')}
        ${item('support', 'heart', 'Support RentUK', 'Share it or chip in')}
      </div>`, s => {
      const go = { data: dataSheet, resources: resourcesSheet, feedback: feedbackSheet, about: aboutSheet, support: supportSheet };
      s.classList.add('sheet-from-top');
      s.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go[b.dataset.go]());
    });
  }

  function nationSelect(id, value) {
    return `<label class="field" for="${id}"><span>Where is it?</span><select id="${id}">${Object.entries(RentUKLib.NATIONS)
      .map(([k, label]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`;
  }

  function propertySheet(p) {
    if (!p) return;
    openSheet('Property details', `
      ${field('p-name', 'Name', 'text', p.name, 'maxlength="60" autocomplete="off"')}
      ${field('p-address', 'Address', 'text', p.address, 'maxlength="200" autocomplete="off" placeholder="Street, town, postcode"')}
      ${nationSelect('p-nation', RentUKLib.nationOf(p))}
      <p class="fine">Letting rules differ in England, Wales, Scotland and Northern Ireland. Your checks follow this choice.</p>
      <button class="link-btn" id="p-ended">${p.letEnded ? 'Let this property again' : 'Sold or no longer let?'}</button>
      <div class="sheet-actions">
        <button class="btn btn-quiet" id="p-del">Delete property</button>
        <button class="btn" id="p-save">Save</button>
      </div>`, s => {
      s.querySelector('#p-save').onclick = () => {
        const name = s.querySelector('#p-name').value.trim();
        if (!name) return sheetError(s, 'Give the property a name.');
        Object.assign(p, { name, address: s.querySelector('#p-address').value.trim(), nation: s.querySelector('#p-nation').value });
        saveData(); closeSheet(); render();
      };
      s.querySelector('#p-del').onclick = () => confirmDeleteProperty(p);
      s.querySelector('#p-ended').onclick = () => {
        if (!p.letEnded) return stopLettingSheet(p);
        delete p.letEnded;
        saveData(); closeSheet(); render();
      };
    });
  }

  // Sold or no longer let: nothing is deleted, so the year's rent and costs stay in the tax figures.
  function stopLettingSheet(p) {
    openSheet('Sold or no longer let?', `
      <p class="story"><strong>${esc(p.name)}</strong> moves to “No longer let” in your property list and stops asking for checks. Its rent, costs, repairs and documents stay, so your tax figures are still right.</p>
      ${p.tenant ? '<p class="story">The tenancy in RentUK ends on the same day. If the tenant left earlier, end the tenancy first.</p>' : ''}
      ${expenses.some(e => e.propertyId === p.id && e.repeat) ? '<p class="story">Its repeating costs stop. You can still add costs by hand.</p>' : ''}
      ${field('le-date', 'Last day it was let', 'date', todayIso(), `max="${todayIso()}"`)}
      <div class="sheet-actions"><button class="btn btn-quiet btn-cancel" id="le-no">Cancel</button><button class="btn" id="le-yes">Keep records and stop</button></div>`, s => {
      s.querySelector('#le-no').onclick = () => propertySheet(p);
      s.querySelector('#le-yes').onclick = () => {
        const on = s.querySelector('#le-date').value || todayIso();
        if (on > todayIso()) return sheetError(s, 'The date can’t be in the future.');
        if (p.tenant && p.tenant.leaseStart && on < p.tenant.leaseStart) return sheetError(s, `That is before the tenancy started (${ukDate(p.tenant.leaseStart)}).`);
        Object.assign(p, RentUKLib.endTenancy(p, on, 'ten_' + Date.now()), { letEnded: on });
        expenses.filter(e => e.propertyId === p.id).forEach(RentUKLib.stopRepeat);
        currentPropertyId = (activeProperties()[0] || p).id;
        Object.keys(pageAt).forEach(k => delete pageAt[k]);
        saveData(); closeSheet(); screen = 'home'; render(true);
      };
    });
  }

  // Deleting a property also removes its own costs and dates. Typed name confirmation, as it cannot be undone.
  function confirmDeleteProperty(p) {
    const costs = expenses.filter(e => e.propertyId === p.id).length;
    openSheet('Delete this property?', `
      <p class="story">This removes <strong>${esc(p.name)}</strong>, its tenant details, checks${costs ? `, ${costs} ${costs === 1 ? 'cost' : 'costs'}` : ''} and its own dates from this device. It cannot be undone.</p>
      <p class="story"><strong>Sold it, or stopped letting it?</strong> Cancel and choose “Sold or no longer let?” instead. HMRC expects you to keep rental records, and deleting removes this property from your tax figures.</p>
      <label class="field" for="pd-confirm"><span>Type <strong>DELETE</strong> to confirm</span><input id="pd-confirm" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
      <div class="sheet-actions"><button class="btn btn-quiet btn-cancel" id="pd-no">Cancel</button><button class="btn btn-danger" id="pd-yes" disabled>Delete property</button></div>`, s => {
      const input = s.querySelector('#pd-confirm'), yes = s.querySelector('#pd-yes');
      input.addEventListener('input', () => { yes.disabled = input.value.trim().toUpperCase() !== 'DELETE'; });
      s.querySelector('#pd-no').onclick = () => propertySheet(p);
      yes.onclick = () => {
        properties = properties.filter(x => x !== p);
        expenses = expenses.filter(e => e.propertyId !== p.id);
        aobReminders = aobReminders.filter(a => a.propertyId !== p.id);
        payments = payments.filter(x => x.propertyId !== p.id);
        issues = issues.filter(x => x.propertyId !== p.id);
        documents.filter(d => d.propertyId === p.id).forEach(d => fileStore() && fileStore().remove(d.id).catch(() => {}));
        documents = documents.filter(d => d.propertyId !== p.id);
        currentPropertyId = properties.length ? (activeProperties()[0] || properties[0]).id : null;
        Object.keys(pageAt).forEach(k => delete pageAt[k]);
        saveData(); closeSheet(); screen = 'home'; render(true);
      };
    });
  }

  // Picture guide: how to get a saved backup back into RentUK.
  function restoreGuide() {
    openSheet('How to restore', `
      <ol class="restore-guide">
        <li><span class="pwa-step-icon">${ICON.menu}</span><span>Open <b>Menu</b>, then <b>Your data</b>.</span></li>
        <li><span class="pwa-step-icon">${ICON.up}</span><span>Tap <b>Restore from a backup</b> and pick your file.<small>Look in Files, iCloud Drive or Google Drive for “RentUK backup”.</small></span></li>
        <li><span class="pwa-step-icon">${ICON.tick}</span><span>Check the numbers, then confirm.<small>New phone? Tap <b>Restore a backup</b> on the first screen.</small></span></li>
      </ol>
      <button class="btn" id="rg-ok">Got it</button>`, s => { s.querySelector('#rg-ok').onclick = closeSheet; });
  }

  function dataSheet() {
    openSheet('Your data', `
      <p class="sheet-lead">${ICON.lock}<span>Everything is stored only in this browser on this device. There’s no account and no copy anywhere else, so we can’t recover it. <strong>If you delete the app, clear your browser data or lose your phone, your data is gone</strong> unless you’ve saved a backup. Keep one somewhere safe, such as iCloud or Google Drive.</span></p>
      ${isDemo ? '' : `<p class="fine">${metaGet(BACKUP_AT) ? 'Last backup: ' + new Date(metaGet(BACKUP_AT)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No backup saved yet.'}</p>`}
      <div class="stack">
        <button class="btn" id="g-export">${ICON.down}Save backup to phone or cloud</button>
        <button class="link-btn" id="g-lock">${ICON.lock}Save it with a password (optional)</button>
        ${autoBackupHtml()}
        ${!isDemo && documents.length ? `<button class="link-btn" id="g-docs">${ICON.doc}Save all documents too (${documents.length}), as the backup leaves them out</button>` : ''}
        ${isDemo ? `<a class="btn btn-ghost" href="${esc(location.pathname)}">${ICON.up}Leave the demo to restore a backup</a>`
          : `<label class="btn btn-ghost">${ICON.up}Restore from a backup<input type="file" id="g-import" accept="application/json,.json" hidden></label>`}
        <button class="link-btn" id="g-how">How do I restore?</button>
        <button class="btn btn-danger" id="delete-all-btn">${ICON.trash}Delete all my data</button>
      </div>`, s => {
      s.querySelector('#g-export').onclick = () => exportData();
      s.querySelector('#g-lock').onclick = lockedBackupSheet;
      const on = (id, fn) => { const b = s.querySelector(id); if (b) b.onclick = fn; };
      on('#g-auto', turnOnAutoBackup);
      on('#g-auto-off', turnOffAutoBackup);
      on('#g-auto-resume', () => { closeSheet(); resumeAutoBackup(); });
      const docsBtn = s.querySelector('#g-docs');
      if (docsBtn) docsBtn.onclick = () => saveAllDocuments(docsBtn);
      const imp = s.querySelector('#g-import');
      if (imp) imp.onchange = ev => { closeSheet(); importData(ev); };
      s.querySelector('#g-how').onclick = restoreGuide;
      s.querySelector('#delete-all-btn').onclick = () => { closeSheet(); confirmDeleteAll(); };
    });
  }

  // Documents live in this browser's file storage and are not inside the backup file (it would be too big for phones).
  // This hands every stored document to the share sheet in one go ("Save to Files", a cloud drive), or downloads them on a computer.
  async function saveAllDocuments(btn) {
    if (!fileStore()) return showCustomAlert('This browser can’t store files, so there are none to save.', 'Files unavailable');
    if (btn) btn.disabled = true;
    const files = [];
    const propName = id => { const p = properties.find(x => String(x.id) === String(id)); return p ? p.name : ''; };
    for (const d of documents) {
      try {
        const blob = await fileStore().get(d.id);
        if (!blob) continue;
        const ext = d.mime === 'application/pdf' ? '.pdf' : '.' + String(d.mime).split('/')[1];
        const name = `${propName(d.propertyId) ? propName(d.propertyId) + ' - ' : ''}${d.name}`.replace(/[^\w .-]+/g, '_').slice(0, 120) + ext;
        files.push(new File([blob], name, { type: RentUKLib.DOC_MIME.includes(d.mime) ? d.mime : 'application/octet-stream' }));
      } catch (e) { /* skip a file this browser can't read */ }
    }
    if (btn) btn.disabled = false;
    const missing = documents.length - files.length;
    const note = missing ? ` ${missing} ${missing === 1 ? 'document was' : 'documents were'} not found in this browser (added on another device or before a restore).` : '';
    if (!files.length) return showCustomAlert('No document files are stored in this browser.' + note, 'Nothing to save');
    const phone = window.matchMedia('(pointer: coarse)').matches;
    if (phone && navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files, title: 'RentUK documents' }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    files.forEach((f, i) => setTimeout(() => {
      const url = URL.createObjectURL(f);
      const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }, i * 400));
    if (note) showCustomAlert(`Saving ${files.length} ${files.length === 1 ? 'document' : 'documents'}.` + note, 'Documents');
  }

  // Optional: protect the backup file with a password. Off unless the landlord chooses it here.
  function lockedBackupSheet() {
    openSheet('Backup with a password', `
      <p class="story">The backup file holds your tenants’ details. A password scrambles the file so only someone with the password can open it.</p>
      <p class="story"><strong>If you forget the password, the backup is lost.</strong> We never see it and can’t reset it.</p>
      ${field('bk-p1', 'Password (8 characters or more)', 'password', '', 'autocomplete="new-password" minlength="8" maxlength="200"')}
      ${field('bk-p2', 'Type it again', 'password', '', 'autocomplete="new-password" maxlength="200"')}
      <div class="sheet-actions"><button class="btn btn-quiet btn-cancel" id="bk-no">Cancel</button><button class="btn" id="bk-yes">Save protected backup</button></div>`, s => {
      s.querySelector('#bk-no').onclick = dataSheet;
      s.querySelector('#bk-yes').onclick = () => {
        const a = s.querySelector('#bk-p1').value, b = s.querySelector('#bk-p2').value;
        if (a.length < 8) return sheetError(s, 'Use at least 8 characters.');
        if (a !== b) return sheetError(s, 'The two passwords don’t match.');
        closeSheet(); exportData(a);
      };
    });
  }

  // A protected backup: ask for its password, then carry on with the normal restore checks.
  function unlockBackupSheet(locked, onText) {
    openSheet('Backup password', `
      <p class="story">This backup is protected. Type the password you chose when you saved it.</p>
      ${field('ub-p', 'Password', 'password', '', 'autocomplete="off" maxlength="200"')}
      <div class="sheet-actions"><button class="btn btn-quiet btn-cancel" id="ub-no">Cancel</button><button class="btn" id="ub-yes">Open backup</button></div>`, s => {
      s.querySelector('#ub-no').onclick = closeSheet;
      s.querySelector('#ub-yes').onclick = async () => {
        const btn = s.querySelector('#ub-yes');
        btn.disabled = true;
        try { const text = await RentUKLib.unlockBackup(locked, s.querySelector('#ub-p').value); closeSheet(); onText(text); }
        catch (e) { btn.disabled = false; sheetError(s, 'That password didn’t open the backup. Check it and try again.'); }
      };
    });
  }

  // Public feedback address: forwarded by Cloudflare Email Routing, so no personal email appears in the app or code.
  const FEEDBACK_EMAIL = 'drasta@bimuti.com';
  // "Support privately": the owner's personal Ko-fi page (supporter chooses the amount).
  // Leave empty and the button stays hidden, so it never leads nowhere.
  const SUPPORT_URL = 'https://ko-fi.com/drasta_uk';
  // One short question, answered in the user's own mail app. Nothing is sent unless they send it.
  const ONE_THING_MAIL = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('RentUK')}&body=${encodeURIComponent('What nearly stopped you using RentUK, or what would you add?\n\n')}`;

  // Tax-year summary page: recorded figures only, no personal details.
  // Which tax year? Only asks when an earlier year has recorded rent or costs; otherwise uses this one.
  function pickTaxYear(title, onPick) {
    const today = todayIso();
    const years = RentUKLib.taxYearsWithData(payments, expenses, today);
    if (years.length < 2) return onPick(years[0]);
    const now = RentUKLib.taxYearStart(today);
    openSheet(title, `
      <p class="story">Which tax year? Each runs 6 April to 5 April.</p>
      <div class="pick-list">${years.map(y => `
        <button class="pick" data-year="${y}">${chip('report', 'indigo', 'ichip-sm')}<strong>${esc(RentUKLib.taxYear(y).label)}</strong><small>${y === now ? 'This tax year, so far' : y === now - 1 ? 'Last tax year' : ''}</small></button>`).join('')}
      </div>`, s => {
      s.querySelectorAll('[data-year]').forEach(b => b.onclick = () => { closeSheet(); onPick(Number(b.dataset.year)); });
    });
  }

  function taxSummaryBody(startYear) {
    const today = todayIso();
    const ty = RentUKLib.taxYear(startYear);
    // A property no longer let is listed only for years it was let in, or has money recorded in.
    const inYear = x => x.date >= ty.start && x.date <= ty.end;
    const listed = properties.filter(p => !p.letEnded || p.letEnded >= ty.start || [...payments, ...expenses].some(x => x.propertyId === p.id && inYear(x)));
    const sum = RentUKLib.taxSummary(listed, expenses, payments, startYear, today);
    // The estimate projects rent from today's tenancies, so it is shown for the current tax year only.
    const est = startYear === RentUKLib.taxYearStart(today) ? RentUKLib.rentalEstimate(properties, expenses, startYear) : null;
    const catName = k => Object.hasOwn(CATEGORY, k) ? CATEGORY[k][1] : 'Other';
    const n = v => `<td class="n">${money2(v)}</td>`;
    const boxes = Object.keys(sum.byBox).map(Number).sort((a, b) => a - b);
    return `
      <h1>Rental income summary · tax year ${esc(sum.taxYear.label)}</h1>
      <p class="meta">${esc(ukDate(sum.taxYear.start))} to ${esc(ukDate(sum.to))} · made ${esc(ukDate(today))}${NB}· ${listed.length}${NB}${listed.length === 1 ? 'property' : 'properties'}</p>
      <h2>For your tax return: UK property pages (SA105)</h2>
      <table>
        ${boxes.map(b => `<tr${b === 44 ? ' class="sub"' : ''}><th>Box ${b}: ${esc(RentUKLib.SA105_BOXES[b])}</th>${n(sum.byBox[b])}</tr>`).join('')}
      </table>
      <p class="meta">All properties together${sum.complete ? '' : ', recorded so far'}. Box 20 is rent you recorded as received. Costs are grouped by their category: utilities and services you pay for tenants in box 28, mortgage interest in box 44 (it gives a tax credit, not a deduction). Box numbers checked against HMRC’s SA105 form and notes on ${esc(RentUKLib.SA105_VERIFIED)}. If you claim the £1,000 property allowance (box 20.1) you leave boxes 24 to 29 and 36 empty. Our grouping, not HMRC’s: check with HMRC or an accountant.</p>
      <h2>Totals recorded${sum.complete ? '' : ' so far'}</h2>
      <table><tr><th>Rent received</th>${n(sum.rent)}</tr><tr><th>Costs</th>${n(sum.costs)}</tr><tr class="tot"><th>Rent less costs</th>${n(sum.net)}</tr></table>
      <p class="meta">${sum.allowanceBetter ? 'Your costs are below the £1,000 property allowance, so claiming the allowance instead of costs may leave you better off.' : 'Your costs are above the £1,000 property allowance.'}</p>
      ${sum.rows.map(r => `
        <section>
          <h2>${esc(r.name)}</h2>
          <table>
            <tr><th>Rent received</th>${n(r.rent)}</tr>
            ${Object.entries(r.byCategory).map(([k, v]) => `<tr class="sub"><td>Costs: ${esc(catName(k))}</td>${n(v)}</tr>`).join('')}
            <tr><th>Total costs${r.finance ? ' (not mortgage interest)' : ''}</th>${n(r.costs)}</tr>
            <tr class="tot"><th>Rent less costs</th>${n(r.net)}</tr>
          </table>
        </section>`).join('')}
      ${est ? `<h2>Full-year estimate</h2>
      <table>
        <tr><th>Rent expected for the full year</th>${n(est.income)}</tr>
        <tr><th>${est.useAllowance ? 'Property allowance' : 'Costs recorded (not mortgage interest)'}</th>${n(est.useAllowance ? Math.min(1000, est.income) : est.costs)}</tr>
        <tr class="tot"><th>Estimated profit</th>${n(est.profit)}</tr>
        ${est.credit ? `<tr class="sub"><td>Mortgage interest credit (20% of ${money2(est.finance)}, simplified)</td>${n(est.credit)}</tr>` : ''}
        <tr class="sub"><td>Tax on that at 20% / 40% / 45%${est.credit ? ', after the credit' : ''}</td><td class="n">${money(est.taxAt.basic)} / ${money(est.taxAt.higher)} / ${money(est.taxAt.additional)}</td></tr>
      </table>
      <p class="meta">${est.mtd.due ? `Making Tax Digital likely applies from ${esc(est.mtd.from)}, as this year’s rent is over ${money(est.mtd.over)}. It applies sooner if an earlier year was over the limit.` : 'Making Tax Digital is not triggered by this rent alone.'}</p>` : ''}
      <p class="note">Made with RentUK from the payments and costs recorded in the app; these are not audited accounts. Rent is counted as received on its due date unless the landlord changed it. Mortgage interest is listed but not counted in costs: it gives a 20% tax credit instead.${est ? ' The estimate leaves out other income, joint ownership, the personal allowance and HMRC’s other limits on that credit.' : ''} A guide, not tax advice: check with HMRC or an accountant.</p>`;
  }

  // Ways to support RentUK: fund it, share it, follow along. Never nagging, never guilt.
  function supportSheet() {
    openSheet('Support RentUK', `
      <p class="sheet-lead">${ICON.heart}<span>Built by one. Funded by many. RentUK is free for everyone. It has no adverts and never sells your data. If it helps you, here’s how you can help it.</span></p>
      <div class="stack">
        ${SUPPORT_URL ? `<a class="btn" href="${esc(SUPPORT_URL)}" target="_blank" rel="noopener noreferrer">${ICON.heart}Support privately</a>` : ''}
        <button class="btn ${SUPPORT_URL ? 'btn-ghost' : ''}" id="sup-share">${ICON.share}<span>Share RentUK with a landlord</span></button>
      </div>
      ${SUPPORT_URL ? '<p class="fine">Payments are handled securely by Ko-fi; we never see your card details. Ko-fi shares the name and email you choose with the maker, and you can pay as a guest or keep your message private.</p>' : ''}`, s => {
      const btn = s.querySelector('#sup-share'), label = btn.querySelector('span');
      btn.onclick = async () => {
        const text = 'RentUK: free for every UK landlord, private by design. Never miss rent, a repair or a legal check.';
        try {
          if (navigator.share) { await navigator.share({ title: 'RentUK', text, url: APP_LINK }); label.textContent = 'Thank you for sharing'; return; }
          await navigator.clipboard.writeText(`${text} ${APP_LINK}`); label.textContent = 'Copied, ready to paste';
        } catch (e) { /* share sheet closed */ }
      };
    });
  }

  function feedbackSheet() {
    openSheet('How is RentUK for you?', `
      <div class="stack">
        <button class="btn" id="f-up">${ICON.thumb}It’s helping</button>
        <button class="btn btn-ghost thumb-down" id="f-down">${ICON.thumb}Something’s not right</button>
        <a class="btn btn-ghost" href="${ONE_THING_MAIL}">${ICON.mail}Email us</a>
      </div>
      <p class="story">One question helps most: what nearly stopped you using RentUK?</p>
      <p class="fine">Nothing is sent unless you choose to email us. Emails open in your own mail app, and your property data is never included.</p>`, s => {
      s.querySelector('#f-up').onclick = () => showCustomAlert('Thank you. That means a lot.', 'Thanks');
      s.querySelector('#f-down').onclick = () => showCustomAlert('Sorry about that. Please tap “Email us” and tell us what went wrong. Your data is never included.', 'Help us fix it');
    });
  }

  // ---- Helpful resources: official pages only (each link checked on 17 Nov 2026; the register link on 18 Dec 2026) ----
  const RESOURCES = [
    ['Renting', [
      ['house', 'Renting out your property', 'https://www.gov.uk/renting-out-a-property'],
      ['house', 'Private renting', 'https://www.gov.uk/private-renting'],
      ['clipboard', "Renters' Rights Act information sheet", 'https://www.gov.uk/government/publications/the-renters-rights-act-information-sheet-2026'],
      ['clipboard', 'Register your rental property (England)', 'https://www.gov.uk/guidance/register-your-rental-property-service-guidance-for-landlords'],
      ['lock', 'Tenancy deposit protection', 'https://www.gov.uk/tenancy-deposit-protection'],
      ['user', 'Right to Rent document checks', 'https://www.gov.uk/check-tenant-right-to-rent-documents'],
      ['checks', 'Gas safety for landlords (HSE)', 'https://www.hse.gov.uk/gas/domestic/faqlandlord.htm'],
      ['bolt', 'Electrical safety standards', 'https://www.gov.uk/government/publications/electrical-safety-standards-in-the-private-and-social-rented-sectors-guidance'],
      ['sparkle', 'Find an energy certificate (EPC)', 'https://www.gov.uk/find-energy-certificate']
    ]],
    ['Tax (HMRC)', [
      ['pound', 'Paying tax on rental income', 'https://www.gov.uk/renting-out-a-property/paying-tax'],
      ['pound', 'Work out your rental income', 'https://www.gov.uk/guidance/income-tax-when-you-rent-out-a-property-working-out-your-rental-income'],
      ['dates', 'Making Tax Digital: do you need it, and when', 'https://www.gov.uk/guidance/find-out-if-and-when-you-need-to-use-making-tax-digital-for-income-tax'],
      ['dates', 'Use Making Tax Digital for Income Tax', 'https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax']
    ]]
  ];
  // RentUK's own plain-English checklists per nation (same rules as the app; guides/ is built from rules.js).
  const GUIDES = [['England', 'england.html'], ['Wales', 'wales.html'], ['Scotland', 'scotland.html'], ['Northern Ireland', 'northern-ireland.html']];
  function resourcesSheet() {
    openSheet('Helpful resources', `
      <div class="list-head"><span>Landlord checklists (RentUK)</span></div>
      <div class="pick-list">${GUIDES.map(([name, file]) => `
        <a class="pick res-link" href="guides/${file}" target="_blank" rel="noopener">${chip('checks', 'sky', 'ichip-sm')}<strong>Legal checklist for ${esc(name)}</strong>${ICON.chevron}</a>`).join('')}
      </div>` + RESOURCES.map(([group, links]) => `
      <div class="list-head"><span>${esc(group)}</span></div>
      <div class="pick-list">${links.map(([icon, label, url]) => `
        <a class="pick res-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${chip(icon, 'sky', 'ichip-sm')}<strong>${esc(label)}</strong>${ICON.chevron}</a>`).join('')}
      </div>`).join('') + `<p class="fine">RentUK's own checklists, then official GOV.UK, HMRC and HSE pages. They open in your browser; RentUK sends nothing to them.</p>`);
  }

  // ---- Ask RentUK: chat with Claude through the RentUK relay (relay/worker.mjs, a Cloudflare Worker) ----
  // The relay holds the owner's Anthropic key as a secret and sets the prompt, so users never need a key or any setup.
  // It never logs or stores questions.
  const CHAT_RELAY = 'https://rentuk-chat.bimuti.com/';
  const chat = { turns: [], busy: false };

  // Plain messages only: never anything about accounts, keys or billing, which are the owner's business, not the visitor's.
  function chatErrorText(status) {
    if (status === 429) return 'Too many questions at once. Wait a moment and try again.';
    return 'Chat is paused for now. Everything else in RentUK still works. Please try again later.';
  }

  const chatNation = p => (p && properties.length ? nationName(p) : '');

  async function askClaude(p) {
    // Send only the latest question and the five exchanges before it, which keeps each request small.
    const recent = chat.turns.slice(-11);
    while (recent.length && recent[0].role !== 'user') recent.shift();
    const messages = recent.map(t => ({ role: t.role, content: t.content }));
    // The only thing added to the typed questions: which UK nation the open property is in, so answers use the right rules.
    const nation = chatNation(p);
    if (nation && messages.length) messages[0] = { role: 'user', content: `(My rental property is in ${nation}.)\n\n${messages[0].content}` };
    let res;
    try {
      res = await fetch(CHAT_RELAY, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages })
      });
    } catch (e) {
      return { error: 'Could not reach Claude. Check your internet connection.' };
    }
    const raw = await res.text();
    if (!res.ok) return { error: chatErrorText(res.status) };
    let data;
    try { data = JSON.parse(raw); } catch (e) { return { error: 'Claude sent a reply RentUK could not read. Try again.' }; }
    if (data.stop_reason === 'refusal') return { error: 'Claude declined to answer that one. Try asking it another way.' };
    const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    // Keep only the visible answer for later turns; earlier reasoning is not needed and keeps requests small.
    const kept = (data.content || []).filter(b => b.type === 'text').map(b => ({ type: 'text', text: String(b.text).slice(0, 6000) }));
    return { content: kept.length ? kept : [{ type: 'text', text: '(no answer)' }], text: text + (data.stop_reason === 'max_tokens' ? '\n\n(Answer cut short.)' : '') };
  }

  function openChat(p) {
    closeSheet();
    const old = document.getElementById('chat-screen');
    if (old) old.remove();
    const el = document.createElement('div');
    el.id = 'chat-screen';
    el.className = 'chat-screen';
    el.innerHTML = `
      <header class="chat-top">
        <button class="icon-btn" id="c-back" aria-label="Close chat">${ICON.back}</button>
        <img src="icons/assistant.svg" alt="" width="40" height="40" class="chat-avatar">
        <div class="grow"><h3>RentUK Assistant</h3><p>AI assistant · powered by Claude</p></div>
      </header>
      <div class="chat-body" id="c-body"></div>`;
    document.body.appendChild(el);
    const close = () => el.remove();
    makeDialog(el, close);
    el.querySelector('#c-back').onclick = close;
    const body = el.querySelector('#c-body');
    body.innerHTML = `
      <div class="chat-log" id="c-log" aria-live="polite"></div>
      <div class="chat-dock">
        <div class="chat-input">
          <textarea id="c-q" rows="1" maxlength="2000" placeholder="Ask a landlord question" aria-label="Your question"></textarea>
          <button class="btn chat-send" id="c-send" aria-label="Send">${ICON.send}</button>
        </div>
        <div class="chat-foot"><span class="fine">${chatNation(p) ? `Answers use ${esc(chatNation(p))} rules (the nation is sent with your question). ` : ''}AI can make mistakes. Not legal or tax advice.</span></div>
      </div>`;
    const log = body.querySelector('#c-log'), q = body.querySelector('#c-q'), send = body.querySelector('#c-send');
    const bubble = (role, text) => {
      const b = document.createElement('div');
      b.className = 'bubble bubble-' + role;
      b.textContent = text;
      log.appendChild(b);
      log.scrollTop = log.scrollHeight;
      return b;
    };
    if (!chat.turns.length) bubble('assistant', 'Hello. I’m an AI assistant for UK landlords. What would you like to know?');
    chat.turns.forEach(t => bubble(t.role, t.text));
    const ask = async () => {
      const text = q.value.trim();
      if (!text || chat.busy) return;
      chat.busy = true; send.disabled = true; q.value = '';
      chat.turns.push({ role: 'user', content: text, text });
      bubble('user', text);
      const wait = bubble('assistant', 'Thinking…');
      wait.classList.add('bubble-wait');
      const out = await askClaude(p);
      wait.remove();
      if (out.error) {
        chat.turns.pop();
        bubble('error', out.error);
      } else {
        chat.turns.push({ role: 'assistant', content: out.content, text: out.text });
        bubble('assistant', out.text);
      }
      chat.busy = false; send.disabled = false; q.focus();
    };
    send.onclick = ask;
    q.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } });
    q.focus();
  }

  function aboutSheet() {
    const pwa = window.RentUKPwa || {};
    openSheet('Why RentUK?', `
      <p class="story">Most landlords in the UK own one or two homes. The rules keep changing, the paperwork piles up, and the apps that help usually want your data and a monthly fee.</p>
      <p class="story">RentUK does the opposite. It keeps your checks, dates and money in one calm place, on your phone, and nowhere else.</p>
      <ul class="usp">
        <li><strong>We never see your data.</strong> No accounts, no tracking, nothing to breach.</li>
        <li><strong>You own everything.</strong> Back up, restore or delete it any time. Open-source code.</li>
        <li><strong>Fair by design.</strong> Free for everyone. If it helps you, you can support it on <span class="nowrap">Ko-fi</span>.</li>
      </ul>
      <p class="tagline">Your app. Your data. Your choice.</p>
      <div class="about-links">
        <button class="link-btn" id="a-priv">Read our privacy notice</button>
        ${pwa.checkForUpdate ? '<button class="link-btn" id="a-update">Check for updates</button>' : ''}
        ${pwa.version ? `<p class="fine" id="a-ver" role="status">Version ${esc(pwa.version)}</p>` : ''}
      </div>`, s => {
      s.querySelector('#a-priv').onclick = privacySheet;
      const btn = s.querySelector('#a-update'), note = s.querySelector('#a-ver');
      if (btn) btn.onclick = async () => {
        btn.disabled = true; btn.textContent = 'Checking…';
        const found = await pwa.checkForUpdate();
        btn.disabled = false; btn.textContent = found === 'ready' ? 'Update now' : 'Check for updates';
        note.textContent = { ready: 'A new version is ready.', latest: `Version ${pwa.version}. You have the latest version.`, failed: 'Could not check. Try again when you are online.' }[found];
        if (found === 'ready') btn.onclick = pwa.update;
      };
    });
  }

  // Plain-English privacy notice (updated 22 Dec 2026). Keep in step with PRIVACY.md.
  function privacySheet() {
    openSheet('Privacy notice', `
      <p class="story"><strong>Your property data stays on your device.</strong> Properties, tenants, rent payments, deposit details, repairs, checks, dates and costs are saved only in this browser. Documents you add are stored in this browser’s file storage on the same device, and are read there too, to fill in your records: they are never sent anywhere to be read. We never receive any of it, and there’s no account, so there is no copy anywhere else: if you delete the app, clear your browser data or lose the device, the data is gone unless you saved a backup. Backups, reports and exports are made only when you choose. On a computer with Chrome or Edge you can turn on automatic backup: it writes the same backup file after each change, only to a file you pick, on your device (if that file is in a cloud-drive folder, your cloud service copies it as usual; RentUK sends nothing). You can protect a backup file with a password that never leaves your device. Backups list your documents but not the files themselves: use “Save all documents” for those. Reports leave out tenant details unless you tick the box. “Delete all my data” removes everything from this device, including documents.</p>
      <p class="story"><strong>No tracking.</strong> No accounts, cookies, adverts or trackers, and no analytics code in the app. The browser’s own storage is used only to make the app work. The app’s pages are delivered by GitHub and Cloudflare. Like any website host, they handle your internet (IP) address to send you the pages. Cloudflare counts visits on its own servers. We use the totals only and never try to find out who visited. Nothing you enter in the app is sent.</p>
      <p class="story"><strong>If you use the chat.</strong> Your question, the earlier questions and answers in that chat, and which UK nation the open property is in (for example “Scotland”) go through our small relay on Cloudflare to Anthropic, the maker of Claude, to get an answer. The relay does not log or store them. Cloudflare handles your internet (IP) address to deliver the message and limit misuse; we do not keep it. Anthropic handles your question under its own privacy policy and may keep it for a limited time. Please don’t type names, addresses or other personal details into the chat.</p>
      <p class="story"><strong>If you support RentUK.</strong> Payments go through Ko-fi, which handles your card details; we never see them. Ko-fi shares the name and email you give it with us, and we use them only to say thank you and to reply.</p>
      <p class="story"><strong>If you email us.</strong> Your message goes to drasta@bimuti.com and is forwarded by Cloudflare Email Routing, so no personal inbox is shown. We use your email address and message only to reply, and delete them if you ask.</p>
      <p class="story"><strong>Questions or requests.</strong> Use “Email us” under Menu → Feedback.</p>
      <p class="fine">Last updated 21 December 2026.</p>`);
  }

  function taxInfoSheet() {
    openSheet('How the tax estimate works', `
      <p class="story">Rent is worked out from each tenant’s monthly rent, any rent changes and lease dates inside this tax year (6 April to 5 April). Costs are the ones you’ve added.</p>
      <p class="story">If your costs are under £1,000, the £1,000 property allowance gives a lower profit, so we use it. You can claim one or the other, not both.</p>
      <p class="story">Mortgage interest (add it as a cost with the Mortgage interest category) is not taken off the rent. It gives a tax credit of 20% of the interest instead, worked out here on the lower of the interest and your profit. The credit can’t be combined with the £1,000 allowance.</p>
      <p class="story">The 20%, 40% and 45% rates are for England, Wales and Northern Ireland. If you live in Scotland, your rates are different: <a href="https://www.gov.uk/scottish-income-tax" target="_blank" rel="noopener noreferrer">see Scottish Income Tax</a>. Higher rates on rental income are planned from April 2027 and are not used here.</p>
      <p class="story">Rent counts until a tenancy is ended in RentUK; a fixed-term end date doesn’t stop it, because tenancies carry on until they end.</p>
      <p class="story">It leaves out other income, joint ownership, your personal allowance and the other limits HMRC puts on the mortgage interest credit. It’s a rough guide, not tax advice. Check with HMRC or an accountant.</p>`);
  }

  // Making Tax Digital for Income Tax: RentUK can't send anything to HMRC, but its export can feed software that can.
  // Checked against GOV.UK on 21 Dec 2026 (thresholds, quarterly deadlines, CSV import as a digital link,
  // no copy-paste or retyping, HMRC provides no software). Re-check before each April.
  function mtdSheet() {
    const gov = (path, text) => `<a href="https://www.gov.uk/guidance/${path}" target="_blank" rel="noopener noreferrer">${text} ↗</a>`;
    openSheet('Making Tax Digital yourself', `
      <p class="story">RentUK can’t send anything to HMRC. You can still do it yourself with RentUK’s export and HMRC-recognised software.</p>
      <ol class="restore-guide">
        <li><span class="pwa-step-icon">${ICON.checks}</span><span><b>Check if you need it.</b> It applies if your rent plus any self-employment income, before costs, was over £50,000 in 2024/25 (use it from April 2026), £30,000 in 2025/26 (from April 2027) or £20,000 in 2026/27 (from April 2028). Jointly owned: count your share.<small>${gov('find-out-if-and-when-you-need-to-use-making-tax-digital-for-income-tax', 'Check on GOV.UK')}</small></span></li>
        <li><span class="pwa-step-icon">${ICON.down}</span><span><b>Pick software that can import a spreadsheet.</b> HMRC doesn’t provide any. Some products are free with limits; HMRC recommends none.<small>${gov('find-software-that-works-with-making-tax-digital-for-income-tax', 'HMRC’s software finder')}</small></span></li>
        <li><span class="pwa-step-icon">${ICON.user}</span><span><b>Sign up on GOV.UK</b> and connect that software to your HMRC account.<small>${gov('sign-up-for-making-tax-digital-for-income-tax', 'Sign up')}</small></span></li>
        <li><span class="pwa-step-icon">${ICON.dates}</span><span><b>Each quarter, save and upload your totals.</b> Tap Save MTD totals below, upload the file to your software and send the update by 7 August, 7 November, 7 February and 7 May. Then file your tax return there by 31 January.<small>Upload the file; don’t retype or copy and paste the figures. HMRC doesn’t allow that.</small></span></li>
      </ol>
      <button class="btn" id="mtd-save">${ICON.down}Save MTD totals (Excel file)</button>
      <p class="fine">Totals from 6 April to today in HMRC’s own category names, one row each, for all your properties. Replacing furnishings is left out: it goes on your tax return, not in quarterly updates. Not yet tested with any of those products, so check the figures your software shows before you send.</p>
      <p class="fine">Checked against GOV.UK on 21 December 2026. A guide, not tax advice: check with HMRC or an accountant.</p>
      <button class="btn btn-ghost" id="mtd-ok">Got it</button>`, s => {
      s.querySelector('#mtd-ok').onclick = closeSheet;
      s.querySelector('#mtd-save').onclick = () => { closeSheet(); pickTaxYear('MTD totals', exportMtdTotals); };
    });
  }

  // MTD totals as a small Excel file: sheet 1 holds only category and amount rows (easy for bridging software to map),
  // sheet 2 the notes. Made on the device; nothing is sent anywhere.
  function exportMtdTotals(startYear) {
    const t = RentUKLib.mtdTotals(expenses, payments, startYear, todayIso());
    const notes = [
      ['RentUK: Making Tax Digital totals for UK property (all properties together)'],
      ['Tax year', t.taxYear.label],
      ['From', plainDate(t.from)],
      ['To', plainDate(t.to)],
      ['Made on', plainDate(todayIso())],
      [],
      ['Totals run from the start of the tax year, as HMRC quarterly updates do. Rent is what you recorded as received.'],
      ['Category names are HMRC’s, checked on GOV.UK on 21 December 2026. Check the mapping your software shows before you send.'],
      ['Replacing furnishings (not in quarterly updates; claim it on your tax return)', t.replacement],
      ['All expenses except residential finance costs, as one figure (only for software that asks for a single expenses total)', t.rows.slice(1, -1).reduce((a, r) => Math.round((a + r[1]) * 100) / 100, 0)],
      ['Jointly owned property: these are the full amounts you recorded. Send only your share.'],
      ['A guide, not tax advice. Check with HMRC or an accountant.']
    ];
    const bytes = RentUKLib.buildXlsx([{ name: 'MTD totals', rows: [['Category', 'Amount (GBP)'], ...t.rows] }, { name: 'Notes', rows: notes }]);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `rentuk-mtd-totals-${t.taxYear.label.replace('/', '-')}-to-${t.to}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showCustomAlert(`Saved totals for ${ukDate(t.from)} to ${ukDate(t.to)}. Upload the file to your Making Tax Digital software and check its figures before you send.${t.replacement ? ` Replacing furnishings (${money2(t.replacement)}) is left out: claim it on your tax return.` : ''}`, 'MTD totals ready');
  }

  function checkInfoSheet(key) {
    const p = getCurrentProperty();
    const item = checksFor(p).items.find(i => i.key === key);
    if (!item) return;
    const comp = p.compliance || {};
    const cur = comp[key];
    const isDate = typeof cur === 'string' && /^\d{4}-/.test(cur) ? cur : '';
    const answer = (id, label, on) => `<button class="chip ${on ? 'on' : ''}" data-answer="${id}" aria-pressed="${!!on}">${label}</button>`;
    openSheet(esc(item.label), `
      <p class="kind-badge ${item.legal ? 'legal' : 'good'}">${item.legal ? 'Legal duty' : 'Good practice'} · ${esc(nationName(p))}</p>
      <p class="story">${esc(item.detail)}</p>
      <p class="status-line st-${item.status}"><strong>${/^(expired|soon|ok)$/.test(item.status) ? statusText(item) : esc(item.statusLabel)}</strong>${item.status === 'action' || (item.status === 'unverified' && item.note) ? ' · ' + statusText(item) : ''}</p>
      ${item.kind === 'date' ? `<div class="field-row">
        ${field('c-date', 'Date of the last one', 'date', isDate, `max="${todayIso()}"`)}
        ${item.key === 'epc' ? `<label class="field" for="c-epc"><span>Rating</span><select id="c-epc"><option value="">Not set</option>${RentUKLib.EPC_BANDS.map(b => `<option ${comp.epcRating === b ? 'selected' : ''}>${b}</option>`).join('')}</select></label>` : ''}
        ${item.key === 'eicr' ? field('c-next', 'Next one due, if sooner', 'date', comp.eicrNext) : ''}
      </div>` : ''}
      <div class="chips" role="group" aria-label="Your answer">
        ${item.kind === 'yes' ? answer('yes', 'Done', cur === true) + answer('no', 'Not done', cur === undefined) : ''}
        ${item.canNA ? answer('na', 'Not applicable', cur === 'na') : ''}
        ${answer('unsure', 'Not sure', cur === 'unsure')}
      </div>
      <div class="sheet-actions">${item.kind === 'date' && cur ? '<button class="btn btn-quiet" id="c-clear">Clear</button>' : ''}${item.kind === 'date' ? '<button class="btn" id="c-save">Save date</button>' : ''}</div>
      <a class="btn btn-ghost" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Read the official source ↗</a>
      <p class="fine">Checked against official sources on ${esc(RentUKLib.RULES_VERIFIED)}. Simplified: a guide, not legal advice.</p>`, s => {
      s.querySelectorAll('[data-answer]').forEach(b => b.onclick = () => {
        const a = b.dataset.answer;
        closeSheet();
        updateCompliance(key, a === 'yes' ? true : a === 'no' ? '' : a);
      });
      const save = s.querySelector('#c-save');
      if (save) save.onclick = () => {
        const v = s.querySelector('#c-date').value;
        const epc = s.querySelector('#c-epc');
        if (v && v > todayIso()) return sheetError(s, 'The date can’t be in the future.');
        const next = s.querySelector('#c-next');
        if (next && next.value && v && next.value <= v) return sheetError(s, 'The next one must be after the last one.');
        closeSheet();
        if (epc) updateCompliance('epcRating', epc.value);
        if (next) updateCompliance('eicrNext', v ? next.value : '');
        updateCompliance(key, v);
      };
      // A new check starts afresh: the old report's next test date doesn't carry over.
      const when = s.querySelector('#c-date'), sooner = s.querySelector('#c-next');
      if (sooner) when.onchange = () => { if (sooner.value === (comp.eicrNext || '')) sooner.value = ''; };
      const clear = s.querySelector('#c-clear');
      if (clear) clear.onclick = () => { closeSheet(); if (key === 'eicr') updateCompliance('eicrNext', ''); updateCompliance(key, ''); };
    });
  }

  // Checks added to the rules after this property was set up explain the dip in its score, until they are answered.
  function newChecksNote(p, r) {
    const fresh = r.items.filter(i => i.added && i.status === 'missing' && String(p.createdAt || '').slice(0, 10) < i.added);
    if (!fresh.length) return '';
    return `<p class="fine new-checks">New ${fresh.length === 1 ? 'check' : 'checks'} added on ${esc(ukDate(fresh[0].added))}: ${fresh.map(i => esc(i.label)).join(', ')}. Your score dips until you answer ${fresh.length === 1 ? 'it' : 'them'}.</p>`;
  }

  // Honest about age: rules are re-checked by hand, so say so when the last check is more than 30 days old.
  function rulesStale() {
    const days = RentUKLib.rulesAgeDays(todayIso());
    return days > 30 ? ` (${days} days ago, so check the official pages for anything newer)` : '';
  }

  function upcomingSheet() {
    const p = getCurrentProperty();
    openSheet('What’s changing', `
      <p class="sheet-lead"><span>${esc(nationName(p))}: announced changes that are not in force yet, as checked on ${esc(RentUKLib.RULES_VERIFIED)}. Your checklist only includes rules already in force.</span></p>
      <ul class="usp">${RentUKLib.UPCOMING(RentUKLib.nationOf(p)).map(u => `<li>${esc(u)}</li>`).join('')}</ul>
      <p class="fine">Dates can move. Check GOV.UK or your nation’s official site before acting.</p>`);
  }

  function sheetError(s, msg) {
    let el = s.querySelector('.sheet-error');
    if (!el) { el = document.createElement('p'); el.className = 'sheet-error'; el.setAttribute('role', 'alert'); s.querySelector('.sheet-actions').before(el); }
    el.textContent = msg;
  }

  // Load local data
  function loadLocalData() {
    expenses = asList(readJson(store, 'expenses', []), []);
    properties = asList(readJson(store, 'properties', []), []);
    currentPropertyId = store.getItem('currentPropertyId') || (properties.length > 0 ? properties[0].id : null);
    reminders = asList(readJson(store, 'reminders', null), null) || [
      { id: 1, name: 'Gas Safety Check', dueDate: '', type: 'gas', completed: false, propertyId: null },
      { id: 2, name: 'Boiler Service', dueDate: '', type: 'maintenance', completed: false, propertyId: null },
      { id: 3, name: 'Electrical Safety Check', dueDate: '', type: 'electrical', completed: false, propertyId: null },
      { id: 4, name: 'Insurance Renewal', dueDate: '', type: 'insurance', completed: false, propertyId: null },
      { id: 5, name: 'EPC Renewal', dueDate: '', type: 'epc', completed: false, propertyId: null },
      { id: 6, name: 'Deposit Protection', dueDate: '', type: 'deposit', completed: false, propertyId: null }
    ];
    aobReminders = asList(readJson(store, 'aobReminders', []), []);
    payments = asList(readJson(store, 'payments', []), []);
    issues = asList(readJson(store, 'issues', []), []);
    documents = asList(readJson(store, 'documents', []), []);
    catchUp(); // last, because it may save every list
  }

  // A phone keeps the app open in the background for days. Coming back on a new day reads the saved data again,
  // which also adds any repeating cost that has fallen due. Never while a form, setup or the chat is open.
  let dayLoaded = '';
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || isDemo || storageMissing || storageWarned || dayLoaded === todayIso() || openLayer()) return;
    loadLocalData(); render(true);
  });

  // Run after loading or restoring: add repeating costs that are due, then tidy older records.
  // Tenancies saved before rent tracking existed have no start date. Start tracking today (saved, so it never
  // moves) rather than from an old lease start, which would show years of false arrears.
  function catchUp() {
    dayLoaded = todayIso();
    const due = addRepeats();
    repeatsAdded = [...repeatsAdded, ...due.map(e => e.id)];
    let changed = due.length > 0;
    properties.forEach(p => {
      const t = p && p.tenant;
      if (t && parseFloat(t.rentAmount) > 0 && !t.rentFrom) { t.rentFrom = todayIso(); changed = true; }
      // Tenancies ended before payments could name a former tenant need an id for that.
      ((p && p.pastTenants) || []).forEach((x, i) => { if (x && !x.id) { x.id = `ten_${Date.now()}_${i}`; changed = true; } });
    });
    if (collectRents()) changed = true;
    if (changed && !isDemo) saveLocalData();
  }
  // Rent that has fallen due is counted as received. Also runs on every save, so a new or changed tenancy is up to date.
  function collectRents() {
    let changed = false;
    properties.forEach(p => {
      const was = p && p.tenant && p.tenant.rentCollectedTo, got = RentUKLib.collectRent(p, payments, todayIso());
      payments.push(...got);
      if (got.length || (p && p.tenant && p.tenant.rentCollectedTo !== was)) changed = true;
    });
    return changed;
  }

  // Save local data
  function saveLocalData() {
    const result = writeAll(store, {
      expenses, properties, reminders, aobReminders, payments, issues, documents,
      currentPropertyId: currentPropertyId === null ? '' : String(currentPropertyId)
    });
    if (!result.ok && !storageWarned) {
      storageWarned = true;
      showCustomAlert(result.reason === 'full'
        ? 'Browser storage is full, so your latest change was not saved. Export a backup now, then delete old expenses or receipts.'
        : 'This browser is blocking storage, so changes will be lost when you close the page. Export a backup before leaving.',
        'Not saved');
    }
    if (result.ok) keepStorage();
    return result.ok;
  }

  // Ask the browser, once, to keep RentUK's data and not clear it when the device runs low on space.
  let keepAsked = false;
  function keepStorage() {
    if (keepAsked || isDemo || storageMissing || !properties.length) return;
    keepAsked = true;
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* not supported */ }
  }

  // Save data (this device only)
  function saveData() {
    collectRents();
    saveLocalData();
    scheduleAutoBackup();
    setTimeout(maybeRemindBackup, 600);
  }

  // Export data functionality
  // Save a backup file. Phones (iPhone especially) ignore download links, so they get the share sheet
  // ("Save to Files", email, AirDrop); computers get a normal download.
  // The backup file's contents. Automatic backup writes exactly the same JSON.
  const backupJson = () => JSON.stringify({ expenses, properties, currentPropertyId, reminders, aobReminders, payments, issues, documents }, null, 2);
  async function exportData(password) {
    let dataStr = backupJson();
    if (typeof password === 'string' && password) {
      try { dataStr = await RentUKLib.lockBackup(dataStr, password); }
      catch (e) { showCustomAlert('This browser could not protect the backup with a password, so nothing was saved. Save a normal backup instead.', 'Backup not saved'); return; }
    }
    const name = `RentUK backup ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.json`;
    const file = new File([dataStr], name, { type: 'application/json' });
    const phone = window.matchMedia('(pointer: coarse)').matches;
    if (phone && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'RentUK backup' });
        rememberBackup();
        showCustomAlert('Backup saved. Keep the file somewhere safe, such as Files, iCloud Drive or Google Drive. Restore it any time from Your data.', 'Backup saved');
      } catch (e) {
        if (e && e.name !== 'AbortError') showCustomAlert('The backup could not be shared. Please try again.', 'Backup not saved');
      }
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    rememberBackup();
    showCustomAlert(`Backup saved as ${name} in your Downloads. Keep it somewhere safe. Restore it any time from Your data.`, 'Backup saved');
  }

  // Gentle backup reminder. We never hold anyone's data, so a backup file is the only way back
  // if the app or browser data is deleted. Shown after the first property, then weekly
  // (not while automatic backup to a file is on and working).
  const BACKUP_AT = 'rentukLastBackup', BACKUP_SNOOZE = 'rentukBackupSnooze';
  const metaGet = k => { try { return Number(localStorage.getItem(k)) || 0; } catch (e) { return 0; } };
  const metaSet = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { /* not essential */ } };
  function rememberBackup() {
    if (isDemo) return;
    metaSet(BACKUP_AT, Date.now());
    const bar = document.getElementById('backup-nudge');
    if (bar) bar.remove();
  }
  // Don't ask for a backup the moment setup ends: wait for a real record (a payment, cost, repair, document or tenant)
  // or for a day to pass since the first property was added.
  function worthBackingUp() {
    if (!properties.length) return false;
    if (payments.length || expenses.length || issues.length || documents.length || properties.length > 1) return true;
    if (properties.some(p => p.tenant && p.tenant.name)) return true;
    const made = Date.parse(properties[0].createdAt || '');
    return !Number.isFinite(made) || Date.now() - made >= 24 * 60 * 60 * 1000;
  }

  function maybeRemindBackup() {
    if (isDemo || !window.RentUKPwa || document.getElementById('backup-nudge') || document.getElementById('pwa-install') || document.getElementById('pwa-update')) return;
    if (!window.RentUKLib.backupDue(Date.now(), worthBackingUp(), metaGet(BACKUP_AT), metaGet(BACKUP_SNOOZE), auto.state === 'on' && auto.ok)) return;
    const ever = metaGet(BACKUP_AT) > 0;
    window.RentUKPwa.showBar('backup-nudge',
      ever ? 'Time for a fresh backup. Deleting the app deletes your data.' : 'Save a backup. Deleting the app deletes your data.',
      'Back up', bar => { bar.remove(); render(); exportData(); });
    const close = document.querySelector('#backup-nudge .pwa-close');
    if (close) { close.setAttribute('aria-label', 'Remind me later'); close.addEventListener('click', () => { metaSet(BACKUP_SNOOZE, Date.now()); render(); }); }
    // One prompt at a time: Home's "Add to your home screen" card waits while this bar is showing.
    render();
  }

  // ---- Automatic backup to a file (computers with Chrome or Edge only) ----
  // The landlord picks a file once (ideally in an iCloud Drive, OneDrive, Dropbox or Google Drive folder, so it also
  // gets a cloud copy). After each save, the same JSON as "Save backup" is written to that file, on this device.
  // Nothing is sent anywhere by RentUK. The file handle is kept in this browser's file storage (IndexedDB).
  // Documents are not included, the same as normal backups.
  const AUTO_KEY = 'setting:auto-backup', AUTO_AT = 'rentukAutoBackupAt';
  const auto = { state: 'unsupported', handle: null, ok: true, timer: 0, asked: false, writing: null };
  const autoSupported = () => !isDemo && !storageMissing && typeof window.showSaveFilePicker === 'function' && !!window.RentUKFiles;
  async function autoPermission(handle, ask) {
    try {
      const opts = { mode: 'readwrite' };
      const now = await handle.queryPermission(opts);
      if (now === 'granted' || !ask) return now;
      return await handle.requestPermission(opts);
    } catch (e) { return 'denied'; }
  }
  async function autoInit() {
    if (!autoSupported()) return;
    let handle = null;
    try { handle = await window.RentUKFiles.get(AUTO_KEY); } catch (e) { /* no file storage */ }
    if (!handle || typeof handle.createWritable !== 'function') handle = null;
    auto.handle = handle;
    auto.state = RentUKLib.autoBackupState(true, !!handle, handle ? await autoPermission(handle, false) : '');
    if (auto.state === 'paused') showAutoResume();
  }
  // One small bar per session at most, and only after a tap does the browser ask again.
  function showAutoResume() {
    if (auto.asked || !window.RentUKPwa || document.getElementById('auto-resume')) return;
    auto.asked = true;
    const nudge = document.getElementById('backup-nudge');
    if (nudge) nudge.remove();
    window.RentUKPwa.showBar('auto-resume', 'Auto-backup is paused.', 'Resume automatic backup', bar => { bar.remove(); resumeAutoBackup(); });
    render();
  }
  async function resumeAutoBackup() {
    if (!auto.handle) return;
    const p = await autoPermission(auto.handle, true);
    auto.state = RentUKLib.autoBackupState(true, true, p);
    render();
    if (auto.state === 'on') await writeAutoBackup();
    else showCustomAlert('Automatic backup is still paused. You can resume it or turn it off in Menu → Your data.', 'Not resumed');
  }
  function scheduleAutoBackup() {
    if (auto.state !== 'on') return;
    clearTimeout(auto.timer);
    auto.timer = setTimeout(writeAutoBackup, 2000);
  }
  async function writeAutoBackup() {
    clearTimeout(auto.timer);
    if (!RentUKLib.autoBackupShouldWrite(auto.state, properties.length > 0) || !auto.handle) return false;
    if (auto.writing) await auto.writing.catch(() => {});
    const job = (async () => {
      const w = await auto.handle.createWritable();
      await w.write(backupJson());
      await w.close();
    })();
    auto.writing = job;
    try {
      await job;
      auto.ok = true;
      metaSet(AUTO_AT, Date.now());
      rememberBackup();
      return true;
    } catch (e) {
      auto.ok = false;
      // Permission can lapse (browser restarted, file moved). Offer one tap to resume; never nag twice.
      const p = await autoPermission(auto.handle, false);
      if (p !== 'granted') { auto.state = 'paused'; showAutoResume(); }
      return false;
    } finally { if (auto.writing === job) auto.writing = null; }
  }
  async function turnOnAutoBackup() {
    let handle;
    try {
      handle = await window.showSaveFilePicker({ suggestedName: 'RentUK auto-backup.json', types: [{ description: 'RentUK backup', accept: { 'application/json': ['.json'] } }] });
    } catch (e) { if (e && e.name !== 'AbortError') showCustomAlert('This browser could not set up automatic backup. Use “Save backup” instead.', 'Not set up'); return; }
    try { await window.RentUKFiles.put(AUTO_KEY, handle); }
    catch (e) { showCustomAlert('This browser could not remember the backup file, so automatic backup is off. Use “Save backup” instead.', 'Not set up'); return; }
    auto.handle = handle; auto.state = 'on'; auto.ok = true;
    const resume = document.getElementById('auto-resume');
    if (resume) resume.remove();
    const saved = await writeAutoBackup();
    dataSheet();
    if (!saved && properties.length) showCustomAlert('RentUK could not write to that file. Pick another file or use “Save backup” instead.', 'Backup not saved');
  }
  async function turnOffAutoBackup() {
    clearTimeout(auto.timer);
    auto.handle = null; auto.state = 'off'; auto.ok = true;
    try { await window.RentUKFiles.remove(AUTO_KEY); } catch (e) { /* forgotten on next start anyway if storage fails */ }
    const resume = document.getElementById('auto-resume');
    if (resume) resume.remove();
    dataSheet();
  }
  // The Your data lines for automatic backup ('' where the browser can't do it).
  function autoBackupHtml() {
    if (auto.state === 'unsupported') return '';
    const name = auto.handle ? esc(auto.handle.name) : '';
    const at = metaGet(AUTO_AT);
    const when = at ? new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not yet';
    if (auto.state === 'off') return `<button class="btn btn-ghost" id="g-auto">${ICON.down}Back up automatically to a file</button>
        <p class="fine">Pick a file, ideally in your iCloud Drive, OneDrive, Dropbox or Google Drive folder, so it also gets a cloud copy. RentUK updates it on this computer after each change. Documents aren’t included.</p>`;
    const status = auto.state === 'on' && auto.ok
      ? `Auto-backup on: ${name}, last saved ${when}.`
      : `Auto-backup paused: ${name}. Last saved ${when}.`;
    return `<p class="fine" id="g-auto-status">${status} Documents aren’t included.</p>
        ${auto.state === 'on' && auto.ok ? '' : `<button class="btn btn-ghost" id="g-auto-resume">Resume automatic backup</button>`}
        <button class="link-btn" id="g-auto-off">Turn off automatic backup</button>`;
  }

  function applyImport(result) {
    const d = result.data;
    const before = documents;
    // Restoring replaces everything: anything not in the backup is cleared, not kept from before.
    expenses = d.expenses || [];
    properties = d.properties || [];
    currentPropertyId = d.currentPropertyId || (properties[0] && properties[0].id) || null;
    reminders = d.reminders || reminders;
    aobReminders = d.aobReminders || [];
    payments = d.payments || [];
    issues = d.issues || [];
    documents = d.documents || [];
    const keep = new Set(documents.map(x => String(x.id)));
    before.filter(x => !keep.has(String(x.id))).forEach(x => fileStore() && fileStore().remove(x.id).catch(() => {}));
    catchUp();
    // Say "restored" only once it is really saved; saveLocalData() explains if it could not be.
    storageWarned = false;
    const saved = saveLocalData();
    saveData();
    render(true);
    if (!saved) return;
    showCustomAlert(result.skipped > 0
      ? `Data restored. ${result.skipped} invalid record(s) were skipped.`
      : 'Data restored.' + (documents.length ? ' Document files are not inside backups, so any not on this device will show as not found.' : ''), 'RentUK says');
  }

  // "Restore a backup" on the first screen, for a new phone where there is no menu yet.
  function pickBackup() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json,.json'; input.hidden = true;
    input.onchange = ev => { importData(ev); input.remove(); };
    document.body.appendChild(input);
    input.click();
  }

  // Import data functionality
  function importData(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > window.RentUKLib.MAX_BACKUP_BYTES) {
      showCustomAlert('Backup file is too large (over 5 MB).', 'RentUK says');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = e => {
      let parsed;
      try { parsed = JSON.parse(e.target.result); } catch (error) { return showCustomAlert('Error importing data. Please check the file format.', 'RentUK says'); }
      if (RentUKLib.isLockedBackup(parsed)) unlockBackupSheet(parsed, text => offerRestore(text));
      else offerRestore(e.target.result);
    };
    reader.readAsText(file);
  }

  function offerRestore(text) {
    {
      try {
        const result = window.RentUKLib.validateBackup(JSON.parse(text));
        if (!result.ok) {
          showCustomAlert(result.error, 'RentUK says');
          return;
        }
        const d = result.data;
        const count = (list, one, many) => list ? `${list.length} ${list.length === 1 ? one : many}` : null;
        const incoming = [count(d.properties, 'property', 'properties'), count(d.expenses, 'cost', 'costs'),
          count(d.reminders, 'date', 'dates'), count(d.aobReminders, 'extra date', 'extra dates'), count(d.payments, 'rent payment', 'rent payments'), count(d.issues, 'repair', 'repairs'), count(d.documents, 'document listed', 'documents listed')].filter(Boolean).join(', ');
        const fresh = !properties.length;
        openSheet(fresh ? 'Restore this backup?' : 'Replace your data?', `
          <p class="story">This file holds ${esc(incoming)}.${fresh ? '' : ` Restoring replaces what you have now (${properties.length} ${properties.length === 1 ? 'property' : 'properties'}, ${expenses.length} costs). Save a backup first if you may want it back.`}</p>
          <div class="sheet-actions"><button class="btn btn-quiet btn-cancel" id="imp-no">Cancel</button><button class="btn" id="imp-yes">${fresh ? 'Restore' : 'Replace my data'}</button></div>`, s => {
          s.querySelector('#imp-no').onclick = closeSheet;
          s.querySelector('#imp-yes').onclick = () => { closeSheet(); applyImport(result); };
        });
      } catch (error) {
        showCustomAlert('Error importing data. Please check the file format.', 'RentUK says');
      }
    }
  }


  // Function to toggle reminder status
  function toggleReminderStatus(id) {
    const reminder = reminders.find(r => r.id == id);
    if (reminder) {
      reminder.completed = !reminder.completed;
      saveData();
      loadReminders(); // Refresh UI
      loadDashboard(); // Update dashboard too
    }
  }

  // Function to toggle AOB status
  function toggleAOBStatus(id) {
    const aob = aobReminders.find(a => String(a.id) === String(id));
    if (aob) {
      aob.completed = !aob.completed;
      saveData();
      loadReminders(); // Refresh UI
      loadDashboard(); // Update dashboard too
    }
  }

  // Delete reminder function
  function deleteReminder(id) {
    reminders = reminders.filter(r => r.id != id);
    saveData();
    loadReminders();
    loadDashboard();
  }

  // Delete AOB reminder function
  function deleteAOBReminder(id) {
    aobReminders = aobReminders.filter(a => a.id !== id);
    saveData();
    loadReminders();
    loadDashboard();
  }

  // ---- Compliance Score ----
  const todayIso = localIso;
  const STATUS_ICON = { ok: ICON.tick, soon: ICON.dates, expired: ICON.alert, missing: ICON.info };

  const plainDate = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  // On screen the day, month and year stay on one line. Use plainDate for anything saved to a record or a file.
  const ukDate = iso => plainDate(iso).replace(/ /g, NB);

  function statusText(item) {
    if (item.status === 'na') return 'Not applicable';
    if (item.status === 'unverified') return item.note ? esc(item.note) : 'Unable to verify: you marked it not sure';
    if (item.status === 'action') return esc(item.note);
    if (item.kind === 'yes') return item.status === 'ok' ? 'Done' : 'Action required';
    if (item.status === 'missing') return 'Action required: add the date of the last one';
    if (item.status === 'expired') return `Expired ${esc(ukDate(item.expires))}`;
    return item.status === 'soon' ? `Expiring soon: renew by ${esc(ukDate(item.expires))}${NB}· ${item.daysLeft === 1 ? '1 day' : item.daysLeft + NB + 'days'}${NB}left` : `Up to date until ${esc(ukDate(item.expires))}`;
  }

  // Nothing recorded yet: show a dash, not a score of 0, so a new landlord is not told they scored nothing.
  const nothingRecorded = items => { const legal = items.filter(i => i.legal && i.status !== 'na'); return legal.length > 0 && legal.every(i => i.status === 'missing'); };
  function scoreRing(score, level, size, empty) {
    if (empty) return `<div class="score-ring level-low" style="--p:0; --size:${size}px" role="img" aria-label="Checks score: nothing recorded yet">
      <span class="score-num" aria-hidden="true">–</span></div>`;
    return `<div class="score-ring level-${level}" style="--p:${score}; --size:${size}px" role="img" aria-label="Checks score ${score} out of 100">
      <span class="score-num" data-target="${score}" aria-hidden="true">${score}</span></div>`;
  }

  function animateScores(root) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.querySelectorAll('.score-num[data-target]').forEach(el => {
      const target = Number(el.dataset.target);
      const ring = el.parentElement;
      const start = performance.now();
      const step = now => {
        const t = Math.min(1, (now - start) / 900);
        const v = Math.round(target * (1 - Math.pow(1 - t, 3)));
        el.textContent = v;
        ring.style.setProperty('--p', v);
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  function updateCompliance(key, value) {
    const property = getCurrentProperty();
    if (!property) return;
    property.compliance = { ...(property.compliance || {}) };
    if (value === '' || value === false) delete property.compliance[key];
    else property.compliance[key] = value;
    // Remember when "not applicable" was chosen, so rules that change by region (England register) can ask again later.
    const since = { ...(property.compliance.naSince || {}) };
    if (value === 'na') since[key] = todayIso(); else delete since[key];
    if (Object.keys(since).length) property.compliance.naSince = since; else delete property.compliance.naSince;
    saveData();
    loadDashboard();
  }

  function bindCompliance(root) {
    root.querySelectorAll('.check-toggle').forEach(btn =>
      btn.addEventListener('click', () => updateCompliance(btn.dataset.check, !btn.classList.contains('on'))));
    root.querySelectorAll('.check-date').forEach(input =>
      input.addEventListener('change', () => updateCompliance(input.dataset.check, input.value)));
    const share = root.querySelector('#share-score-btn');
    if (share) share.addEventListener('click', shareScore);
    const cal = root.querySelector('#calendar-btn');
    if (cal) cal.addEventListener('click', exportCalendar);
    const pack = root.querySelector('#move-in-btn');
    if (pack) pack.addEventListener('click', openMoveInPack);
  }


  const money = n => (Number(n) < 0 ? '−' : '') + '£' + Math.abs(Math.round(Number(n) || 0)).toLocaleString('en-GB');

  // ---- Accountant export: every rent payment and cost in the chosen tax year, all properties ----
  function exportLedgerCsv(startYear) {
    const ty = RentUKLib.taxYear(startYear);
    const rows = RentUKLib.ledgerRows(properties, payments, expenses, ty.start, ty.end);
    if (rows.length < 2) { showCustomAlert(`Nothing recorded for tax year ${ty.label}. Add the rent or some costs first.`, 'Nothing yet'); return; }
    const blob = new Blob([RentUKLib.buildCsv(rows)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `rentuk-${ty.label.replace('/', '-')}-income-and-costs.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showCustomAlert(`Saved ${rows.length - 1} lines for tax year ${ty.label} (rent you recorded as received, and costs, each with its SA105 tax return box). Open it in Excel, Numbers or Google Sheets, or send it to your accountant.`, 'Export ready');
  }

  // ---- Calendar export ----
  function exportCalendar() {
    const events = [];
    const today = todayIso();
    activeProperties().forEach(p => {
      checksFor(p, today).items
        .filter(i => i.expires)
        .forEach(i => events.push({
          uid: `${p.id}-${i.key}-${i.expires}`, date: i.expires,
          title: `Renew ${i.label} – ${p.name}`,
          description: `${i.hint}. Guidance: ${i.url}`
        }));
    });
    [...reminders, ...aobReminders].filter(r => r.dueDate && !r.completed && r.dueDate >= today)
      .forEach(r => {
        if (r.propertyId && (properties.find(x => x.id === r.propertyId) || {}).letEnded) return;
        const prop = r.propertyId ? properties.find(x => x.id === r.propertyId) : null;
        events.push({ uid: `reminder-${r.id}-${r.dueDate}`, date: r.dueDate, title: prop ? `${r.name} – ${prop.name}` : r.name });
      });
    // Rent due every month, and any deposit protection deadline.
    activeProperties().forEach(p => {
      const L = ledgerFor(p);
      if (L.tracked && L.nextDue) events.push({ uid: `rent-${p.id}`, date: L.nextDue, title: `Rent due ${money2(L.nextAmount)} – ${p.name}`,
        description: 'Record the payment in RentUK when it arrives.', rrule: RentUKLib.monthlyRule(L.day), alarmDays: 1 });
      const dep = RentUKLib.depositCheck(RentUKLib.nationOf(p), p.tenant, today);
      if (p.tenant && dep.due && dep.deadline >= today) events.push({ uid: `deposit-${p.id}-${dep.deadline}`, date: dep.deadline, title: `Protect the deposit – ${p.name}`, alarmDays: 7 });
    });
    if (!events.length) {
      showCustomAlert('Nothing to add yet. Add certificate dates in the Compliance Score, or reminder due dates, then try again.', 'No dates yet');
      return;
    }
    const blob = new Blob([RentUKLib.buildIcs(events, new Date().toISOString())], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'rentuk-reminders.ics';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showCustomAlert(`Saved ${events.length} date${events.length === 1 ? '' : 's'} as rentuk-reminders.ics. Open it to add them to Apple, Google or Outlook calendar. Renewals alert you 14 days before; rent reminders repeat monthly and alert the day before.`, 'Calendar file ready');
  }

  // ---- Property report (printable). Tenant details are left out unless the landlord chooses to include them. ----
  function reportSheet() {
    const active = activeProperties(), many = active.length > 1;
    openSheet('Property report', `
      <p class="story">A one-page summary to print, save as PDF or share with an accountant, lender or agent.</p>
      ${many ? `<div class="seg seg-2" role="group" aria-label="Which properties">
        <button data-rscope="one" class="on" aria-pressed="true">This property</button><button data-rscope="all" aria-pressed="false">All ${active.length}</button></div>` : ''}
      <label class="check-line" for="r-tenant"><input type="checkbox" id="r-tenant"><span>Include tenant names and contact details</span></label>
      <p class="fine">Left unticked, the report shows no personal details, so it is safer to share.</p>
      <div class="sheet-actions"><button class="btn" id="r-open">${ICON.report}Open report</button></div>`, s => {
      let scope = 'one';
      s.querySelectorAll('[data-rscope]').forEach(b => b.onclick = () => {
        scope = b.dataset.rscope;
        s.querySelectorAll('[data-rscope]').forEach(o => { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', o === b); });
      });
      s.querySelector('#r-open').onclick = () => {
        const list = scope === 'all' ? active : [getCurrentProperty()];
        closeSheet();
        closeSheet();
        showPrintView(`RentUK report – ${scope === 'all' ? 'all properties' : list[0].name}`, reportBody(list, s.querySelector('#r-tenant').checked));
      };
    });
  }

  function reportBody(list, withTenant) {
    const today = todayIso();
    const ty = RentUKLib.taxYear(RentUKLib.taxYearStart(today));
    const until = today < ty.end ? today : ty.end;
    const cell = v => `<td>${v}</td>`;
    const sections = list.map(p => {
      const r = checksFor(p);
      const L = ledgerFor(p);
      const t = p.tenant;
      const got = RentUKLib.received(payments, ty.start, until, p.id);
      const costs = expenses.filter(e => e.propertyId === p.id && e.date >= ty.start && e.date <= until);
      const byCat = {};
      costs.forEach(e => { byCat[e.category || 'other'] = (byCat[e.category || 'other'] || 0) + (Number(e.amount) || 0); });
      // Mortgage interest is listed but not taken off, the same as in the tax summary.
      const interest = byCat.mortgage || 0;
      const costTotal = costs.reduce((n, e) => n + (Number(e.amount) || 0), 0) - interest;
      const iss = issues.filter(i => i.propertyId === p.id);
      const open = iss.filter(i => i.status !== 'done');
      const doneYear = iss.filter(i => i.status === 'done' && i.doneOn >= ty.start);
      const dep = RentUKLib.depositCheck(RentUKLib.nationOf(p), t, today);
      const legal = r.items.filter(i => i.legal && i.status !== 'na');
      return `
        <section>
          <h2>${esc(p.name)}</h2>
          <p class="meta">${p.address && withTenant ? esc(p.address) + ' · ' : ''}${esc(nationName(p))}${t && withTenant && t.name ? ' · Tenant: ' + esc(t.name) + (t.contact ? ' (' + esc(t.contact) + ')' : '') : t ? ' · Let' : p.letEnded ? ' · No longer let' : ' · Vacant'}</p>
          <h3>Compliance: ${legal.filter(i => i.status === 'ok').length} of ${legal.length} legal checks up to date (score ${r.score}/100)</h3>
          <table><tr><th>Check</th><th>Status</th><th>Valid until</th><th>Type</th></tr>
            ${r.items.map(i => `<tr class="s-${i.status}">${cell(esc(i.label))}${cell(esc(i.statusLabel) + (i.note ? ': ' + esc(i.note) : ''))}${cell(i.expires ? esc(ukDate(i.expires)) : '—')}${cell(i.legal ? 'Legal duty' : 'Good practice')}</tr>`).join('')}
          </table>
          <h3>Money, tax year ${esc(ty.label)} to ${esc(ukDate(until))} (actual, as recorded)</h3>
          <table>
            <tr><td>Rent received</td><td class="n">${money2(got)}</td></tr>
            <tr><td>Costs${interest ? ' (not mortgage interest)' : ''}</td><td class="n">−${money2(costTotal)}</td></tr>
            ${Object.entries(byCat).map(([k, v]) => `<tr class="sub"><td>${esc(Object.hasOwn(CATEGORY, k) ? CATEGORY[k][1] : 'Other')}</td><td class="n">${money2(v)}</td></tr>`).join('')}
            <tr class="tot"><td>Rent less costs</td><td class="n">${money2(got - costTotal)}</td></tr>
            ${L.rent ? `<tr><td>Rent arrears now</td><td class="n">${L.overdue ? money2(L.overdue) + ' (since ' + esc(ukDate(L.oldestUnpaid)) + ')' : 'None'}</td></tr>` : ''}
            ${pastArrearsFor(p).map(x => `<tr><td>Owed by former tenant${withTenant && x.tenant.name ? ' ' + esc(x.tenant.name) : ''}</td><td class="n">${money2(x.ledger.arrears)}</td></tr>`).join('')}
          </table>
          ${t ? `<h3>Deposit</h3><p>${dep.amount ? `${money2(dep.amount)}${t.depositScheme ? ' · ' + esc(t.depositScheme) : ''}${dep.protectedOn ? ' · protected ' + esc(ukDate(dep.protectedOn)) + (dep.late ? ' (after the deadline)' : '') : ' · not recorded as protected'}${dep.overCap ? ' · over the legal cap' : ''}` : 'No deposit recorded.'}</p>` : ''}
          <h3>Repairs</h3>
          <p>${open.length ? `${open.length} open: ${open.map(i => esc(i.title) + ' (' + esc(RentUKLib.ISSUE_PRIORITY[i.priority]) + ', ' + esc(RentUKLib.ISSUE_STATUS[i.status]) + ')').join('; ')}` : 'None open.'}
            ${doneYear.length ? `<br>${doneYear.length} completed this tax year.` : ''}</p>
        </section>`;
    }).join('');
    return `<h1>${list.length > 1 ? 'Portfolio report' : 'Property report'}</h1>
      <p class="meta">Prepared ${esc(ukDate(today))} with RentUK from the owner’s own records.</p>
      ${sections}
      <p class="note">Figures are the payments and costs recorded in RentUK, not audited accounts. Rent is counted as received on its due date unless the landlord changed it. Compliance statuses reflect what the owner recorded against official guidance checked on ${esc(RentUKLib.RULES_VERIFIED)}; they are not legal advice or a guarantee of compliance.</p>`;
  }

  // Shows a print-ready document inside the app (report and move-in pack), with Back, Print and Share.
  // A separate window had no way back in the home-screen app and could not print there.
  const PRINT_CSS = `
    .pv-doc { font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111; background: #fff; max-width: 820px; margin: 0 auto; padding: 16px; }
    .pv-doc h1 { font-size: 22px; margin: 0; } .pv-doc h2 { font-size: 17px; border-bottom: 2px solid #6366f1; padding-bottom: 4px; margin-top: 24px; }
    .pv-doc h3 { font-size: 14px; margin: 16px 0 6px; } .pv-doc section { break-inside: avoid-page; }
    .pv-doc ul { list-style: none; padding: 0; } .pv-doc li { padding: 3px 0 3px 22px; text-indent: -22px; } .pv-doc table + p { margin-top: 10px; }
    .pv-doc table { width: 100%; border-collapse: collapse; } .pv-doc td, .pv-doc th { border: 1px solid #bbb; padding: 5px 7px; text-align: left; vertical-align: top; }
    .pv-doc th { background: #f3f4ff; } .pv-doc td.n { text-align: right; white-space: nowrap; } .pv-doc tr.sub td { color: #555; padding-left: 20px; } .pv-doc tr.tot td { font-weight: 700; }
    .pv-doc tr.s-expired td:nth-child(2), .pv-doc tr.s-action td:nth-child(2), .pv-doc tr.s-missing td:nth-child(2) { color: #b91c1c; font-weight: 600; }
    .pv-doc tr.s-soon td:nth-child(2), .pv-doc tr.s-unverified td:nth-child(2) { color: #b45309; font-weight: 600; } .pv-doc tr.s-ok td:nth-child(2) { color: #047857; }
    .pv-doc .meta { color: #555; margin-top: 2px; } .pv-doc .note { color: #555; font-size: 12px; margin-top: 24px; }`;
  // A quiet thank-you under a finished document: the moment someone has just been helped.
  // Never in the demo, never more than once a week, never a pop-up. Screen only (hidden when printing).
  const THANKS_AT = 'rentukThanksAt';
  function thanksCard() {
    if (isDemo || !SUPPORT_URL || !RentUKLib.thanksDue(Date.now(), metaGet(THANKS_AT))) return '';
    metaSet(THANKS_AT, Date.now());
    return `<div class="pv-thanks">
      <p class="sheet-lead">${ICON.heart}<span><strong>Done.</strong> RentUK is free and built by one person. If it saved you time, you can support it on <span class="nowrap">Ko-fi</span>.</span></p>
      <div class="pv-thanks-row">
        <a class="btn" href="${esc(SUPPORT_URL)}" target="_blank" rel="noopener noreferrer">${ICON.heart}Support RentUK</a>
        <a class="btn btn-ghost" href="${ONE_THING_MAIL}">${ICON.mail}Tell me one thing</a>
      </div>
      <p class="fine">Optional. RentUK stays free either way.</p>
    </div>`;
  }

  function showPrintView(title, body) {
    const old = document.getElementById('print-view'); if (old) old.remove();
    const v = document.createElement('div');
    v.id = 'print-view';
    v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', title);
    v.innerHTML = `<style>${PRINT_CSS}</style>
      <div class="pv-bar">
        <button class="pill-btn pv-back" id="pv-back">${ICON.back}Back to RentUK</button>
        <span class="grow"></span>
        <button class="pill-btn pv-icon" id="pv-share" aria-label="Share">${ICON.share}</button>
        <button class="btn" id="pv-print">${ICON.down}Print</button>
      </div>
      <div class="pv-scroll"><div class="pv-doc">${body}</div>
        ${thanksCard()}
        <div class="pv-end"><button class="btn btn-big" id="pv-back2">${ICON.back}Back to RentUK</button></div></div>`;
    document.body.appendChild(v);
    document.body.classList.add('printing-view');
    const close = () => { v.remove(); document.body.classList.remove('printing-view'); };
    v.querySelector('#pv-back').onclick = close;
    v.querySelector('#pv-back2').onclick = close;
    v.querySelector('#pv-print').onclick = () => window.print();
    const file = new File([`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body><div class="pv-doc">${body}</div></body></html>`],
      title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '.html', { type: 'text/html' });
    const shareBtn = v.querySelector('#pv-share');
    if (!(navigator.canShare && navigator.canShare({ files: [file] }))) shareBtn.hidden = true;
    shareBtn.onclick = async () => { try { await navigator.share({ files: [file], title }); } catch (e) { /* closed */ } };
    const onKey = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
    document.addEventListener('keydown', onKey);
    v.querySelector('#pv-back').focus();
  }

  // ---- Tenant move-in pack (printable) ----
  function openMoveInPack() {
    const p = getCurrentProperty();
    if (!p) return;
    const r = checksFor(p);
    const box = ok => ok ? '☑' : '☐';
    const line = i => `<li>${box(i.status === 'ok' || i.status === 'na')} ${esc(i.label)}${i.status === 'na' ? ' (not applicable)' : i.expires ? ` (${i.status === 'expired' ? 'expired' : 'valid until'} ${esc(ukDate(i.expires))})` : ''}: ${esc(i.hint)}</li>`;
    const before = r.items.filter(i => i.key !== 'deposit' && i.key !== 'alarms' && i.legal);
    const dep = r.items.find(i => i.key === 'deposit');
    const alarms = r.items.find(i => i.key === 'alarms');
    const rooms = ['Entrance / hall', 'Living room', 'Kitchen', 'Bathroom', `Bedroom${NB}1`, `Bedroom${NB}2`, 'Garden / outside'];
    const t = p.tenant || {};
    const body = `
      <h1>Tenant move-in pack</h1>
      <p class="meta">${esc(p.name)}${p.address ? NB + '· ' + esc(p.address) : ''}${NB}· ${esc(nationName(p))}<br>
        Tenant: ${esc(t.name || '____________________')} · Move-in date: ${esc(t.leaseStart ? ukDate(t.leaseStart) : '____________')}</p>

      <h2>1. Before the tenant moves in</h2>
      <ul>
        ${before.map(line).join('')}
        <li>☐ Copies of the certificates above given to the tenant</li>
      </ul>

      <h2>2. On move-in day</h2>
      <ul>
        ${alarms ? `<li>☐ ${esc(alarms.label)} tested and working: ${esc(alarms.hint)} (tenant initials: ______)</li>` : ''}
        <li>☐ Inventory below completed and signed by both</li>
        <li>☐ Meter readings taken (below)</li>
        <li>☐ Keys handed over (below)</li>
        <li>☐ Stopcock, boiler, fuse box and alarm locations shown to tenant</li>
      </ul>

      ${dep ? `<h2>3. Deposit</h2>
      <ul>
        <li>${box(dep.status === 'ok' || dep.status === 'na')} ${esc(dep.label)}${dep.status === 'na' ? ' — no deposit taken' : ''}: ${esc(dep.hint)}</li>
      </ul>` : ''}

      <h2>Meter readings</h2>
      <table><tr><th>Meter</th><th>Reading</th><th>Serial / location</th></tr>
        <tr><td>Electricity</td><td></td><td></td></tr><tr><td>Gas</td><td></td><td></td></tr><tr><td>Water</td><td></td><td></td></tr></table>

      <h2>Keys</h2>
      <table><tr><th>Key / fob</th><th>How many</th></tr>
        <tr><td>Front door</td><td></td></tr><tr><td>Back door</td><td></td></tr><tr><td>Windows</td><td></td></tr><tr><td>Other</td><td></td></tr></table>

      <h2>Inventory and condition</h2>
      <table><tr><th style="width:22%">Room</th><th>Items and condition (note marks, damage, cleanliness)</th><th style="width:12%">Photos taken</th></tr>
        ${rooms.map(room => `<tr><td>${room}</td><td style="height:48px"></td><td>☐</td></tr>`).join('')}</table>

      <h2>Signatures</h2>
      <table><tr><th>Landlord</th><th>Tenant</th></tr><tr><td style="height:56px">Signed:<br>Date:</td><td>Signed:<br>Date:</td></tr></table>

      <p class="note">Made with RentUK (free at rentuk.bimuti.com). Checklist for ${esc(nationName(p))}, based on official guidance checked on ${esc(RentUKLib.RULES_VERIFIED)}. Informational only, not legal advice.</p>
      `;
    showPrintView(`Move-in pack – ${p.name}`, body);
  }

  // ---- Demo mode ----
  function showDemoBanner() {
    const bar = document.createElement('div');
    bar.className = 'demo-banner';
    const exit = location.pathname + (hasRealData ? '' : '?setup');
    bar.innerHTML = `<span>Demo · nothing is saved</span>
      <a href="${esc(exit)}" class="demo-exit">${hasRealData ? 'Use my own' : 'Set up mine'} →</a>`;
    document.querySelector('.topbar').before(bar);
  }

  // Storage blocked (for example some private windows): a banner that stays, so nobody enters records that will vanish.
  function showStorageBanner() {
    if (document.getElementById('storage-banner')) return;
    const bar = document.createElement('div');
    bar.id = 'storage-banner';
    bar.className = 'demo-banner';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>Storage is blocked · nothing you enter will be saved</span>';
    document.querySelector('.topbar').before(bar);
  }

  // ---- 60-second setup ----
  // Closing setup part-way keeps the answers (in memory only) until it is opened again or finished.
  let setupDraft = null;
  function showSetupWizard() {
    if (document.getElementById('setup-wizard')) return;
    const answers = setupDraft || (setupDraft = { name: '', rent: '', nation: 'england', compliance: {} });
    const overlay = document.createElement('div');
    overlay.id = 'setup-wizard';
    overlay.className = 'wizard-overlay';
    overlay.setAttribute('aria-label', 'Property setup');
    document.body.appendChild(overlay);
    makeDialog(overlay, () => close());
    const items = () => RentUKLib.NATION_ITEMS(answers.nation).filter(i => i.legal);
    // The chosen nation's legal checks (the nation is picked on step 1, before these are shown).
    const dates = () => items().filter(i => i.kind === 'date');
    const yeses = () => items().filter(i => i.kind === 'yes');
    const ynText = v => v === true ? 'Yes' : v === 'na' ? 'N/A' : 'No';
    let step = 0;
    function keepAnswers() {
      const val = id => { const el = overlay.querySelector(id); return el ? el.value : ''; };
      if (step === 0) Object.assign(answers, { name: val('#wz-name').trim(), rent: val('#wz-rent'), nation: val('#wz-nation') });
      if (step === 1) dates().forEach(i => {
        const v = val('#wz-' + i.key), na = overlay.querySelector('#wz-na-' + i.key);
        if (na && na.checked) answers.compliance[i.key] = 'na';
        else if (v && v <= todayIso()) answers.compliance[i.key] = v; else delete answers.compliance[i.key];
      });
    }
    function close() { keepAnswers(); overlay.remove(); if (step === 3) { loadDashboard(); } }

    function frame(body, nextLabel) {
      overlay.innerHTML = `
        <div class="wizard">
          <div class="wizard-progress"><span style="width:${(step + 1) * 25}%"></span></div>
          <button class="wizard-close" aria-label="Close setup">×</button>
          ${body}
          <div class="wizard-actions">
            ${step > 0 && step < 3 ? '<button class="wizard-back">Back</button>' : '<span></span>'}
            <button class="btn wizard-next">${nextLabel}</button>
          </div>
        </div>`;
      overlay.querySelector('.wizard-close').onclick = close;
      const back = overlay.querySelector('.wizard-back');
      if (back) back.onclick = () => { keepAnswers(); step--; render(); };
      overlay.querySelector('.wizard-next').onclick = next;
      const addHome = overlay.querySelector('[data-action="wz-add-home"]');
      if (addHome) addHome.onclick = () => window.RentUKPwa.add();
      pinEnds(overlay.querySelector('.wizard'));
      const first = overlay.querySelector('input, .yn');
      if (first) first.focus();
    }

    function render() {
      if (step === 0) {
        frame(`
          <p class="wizard-kicker">Step 1 of 3 · about 60 seconds</p>
          <h3>What do you call this property?</h3>
          <input id="wz-name" type="text" aria-label="Property name" maxlength="60" placeholder="e.g. Flat 2, Oak Street house" value="${esc(answers.name)}">
          <label class="wizard-label" for="wz-nation">Where is it?</label>
          <select id="wz-nation">${Object.entries(RentUKLib.NATIONS).map(([k, label]) => `<option value="${k}" ${k === answers.nation ? 'selected' : ''}>${label}</option>`).join('')}</select>
          <label class="wizard-label" for="wz-rent">Monthly rent (optional)</label>
          <input id="wz-rent" type="number" min="0" step="1" placeholder="£" value="${esc(answers.rent)}">
          <p class="wizard-hint wizard-lock">${ICON.lock}No account: delete the app and your data goes too. Back up.</p>
          ${window.RentUKPwa && window.RentUKPwa.iosInBrowser && window.RentUKPwa.iosInBrowser() ? `<p class="wizard-hint">On iPhone, <button class="link-btn inline" data-action="wz-add-home">add RentUK to your home screen</button> first and set up there: what you enter in Safari stays in Safari and doesn’t move into the home-screen app.</p>` : ''}
          <p class="wizard-hint"><a href="?demo" class="demo-link">Just looking? Try the demo first →</a></p>`, 'Next →');
      } else if (step === 1) {
        frame(`
          <p class="wizard-kicker">Step 2 of 3</p>
          <h3>When were these last done?</h3>
          <p class="wizard-hint">Not sure? Leave it blank and add it later.</p>
          ${dates().map(i => `
            <label class="wizard-label" for="wz-${i.key}">${esc(i.label)} <small>${esc(i.hint)}</small></label>
            <input id="wz-${i.key}" type="date" max="${todayIso()}" value="${esc(answers.compliance[i.key] === 'na' ? '' : answers.compliance[i.key] || '')}">${i.canNA ? `
            <label class="wizard-na"><input type="checkbox" id="wz-na-${i.key}" ${answers.compliance[i.key] === 'na' ? 'checked' : ''}> Not applicable</label>` : ''}`).join('')}`, 'Next →');
      } else if (step === 2) {
        frame(`
          <p class="wizard-kicker">Step 3 of 3</p>
          <h3>Quick yes or no</h3>
          ${yeses().map(i => `
            <div class="yn-row">
              <span>${esc(i.label)}<small>${esc(i.hint)}</small></span>
              <button class="yn ${answers.compliance[i.key] === true ? 'on' : answers.compliance[i.key] === 'na' ? 'na' : ''}" data-key="${esc(i.key)}" aria-label="${esc(i.label)}: ${ynText(answers.compliance[i.key])}. Tap to change.">${ynText(answers.compliance[i.key])}</button>
            </div>`).join('')}`, 'See my score →');
        overlay.querySelectorAll('.yn').forEach(b => b.onclick = () => {
          // No, then Yes, then Not applicable (only where the rule allows it), then back to No.
          const key = b.dataset.key, cur = answers.compliance[key], item = yeses().find(i => i.key === key);
          if (cur === true && item && item.canNA) answers.compliance[key] = 'na';
          else if (cur === true || cur === 'na') delete answers.compliance[key];
          else answers.compliance[key] = true;
          render();
          const again = overlay.querySelector(`.yn[data-key="${key}"]`);
          if (again) again.focus();
        });
      } else {
        const r = RentUKLib.complianceScore(answers.compliance, todayIso(), answers.nation);
        const todo = r.items.filter(i => i.legal && i.status !== 'ok' && i.status !== 'na').slice(0, 3);
        frame(`
          <p class="wizard-kicker">All set</p>
          <h3>Your checks score</h3>
          <div class="wizard-score">${scoreRing(r.score, r.level, 150, nothingRecorded(r.items))}</div>
          ${nothingRecorded(r.items) ? '<p class="wizard-hint">Nothing recorded yet. Your score appears as soon as you add a date or a yes.</p>' : ''}
          ${todo.length ? `<p class="wizard-hint">Next to fix:</p><ul class="wizard-todo">${todo.map(i => `<li><span class="todo-ico st-${esc(i.status)}" aria-hidden="true">${STATUS_ICON[i.status] || ICON.info}</span> ${esc(i.label)}</li>`).join('')}</ul>`
            : '<p class="wizard-hint">Everything you recorded is up to date. Nice work.</p>'}`, 'Go to my dashboard');
        animateScores(overlay);
      }
    }

    function next() {
      if (step === 0) {
        const name = overlay.querySelector('#wz-name').value.trim();
        if (!name) { overlay.querySelector('#wz-name').classList.add('invalid'); overlay.querySelector('#wz-name').focus(); return; }
        answers.name = name;
        answers.rent = overlay.querySelector('#wz-rent').value;
        answers.nation = overlay.querySelector('#wz-nation').value;
      } else if (step === 1) {
        // A last check can't be in the future: say so, rather than show it as up to date.
        const future = dates().map(i => overlay.querySelector('#wz-' + i.key))
          .filter(el => { const na = overlay.querySelector('#wz-na-' + el.id.slice(3)); const bad = el.value > todayIso() && !(na && na.checked); el.classList.toggle('invalid', bad); return bad; });
        if (future.length) {
          let msg = overlay.querySelector('.sheet-error');
          if (!msg) { msg = document.createElement('p'); msg.className = 'sheet-error'; msg.setAttribute('role', 'alert'); }
          msg.textContent = 'This date is in the future. Enter the date of the last check.';
          future[0].after(msg); future[0].focus();
          return;
        }
        dates().forEach(i => {
          const v = overlay.querySelector('#wz-' + i.key).value;
          const na = overlay.querySelector('#wz-na-' + i.key);
          if (na && na.checked) answers.compliance[i.key] = 'na';
          else if (v) answers.compliance[i.key] = v; else delete answers.compliance[i.key];
        });
      } else if (step === 2) {
        const rent = parseFloat(answers.rent);
        const property = {
          id: 'prop_' + Date.now(),
          name: answers.name,
          address: '',
          nation: answers.nation,
          tenant: null,
          compliance: RentUKLib.cleanCompliance({ ...answers.compliance, naSince: Object.fromEntries(Object.entries(answers.compliance).filter(([, v]) => v === 'na').map(([k]) => [k, todayIso()])) }),
          createdAt: new Date().toISOString()
        };
        if (Number.isFinite(rent) && rent > 0) {
          property.tenant = { name: '', contact: '', leaseStart: '', leaseEnd: '', rentAmount: String(rent), rentFrom: todayIso() };
        }
        properties.push(property);
        currentPropertyId = property.id;
        setupDraft = null;
        saveData();
      } else {
        overlay.remove();
        loadPropertySelector();
        loadDashboard();
        return;
      }
      step++;
      render();
    }

    overlay.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') next();
    });
    render();
  }

  // ---- Share card (no names, addresses or tenant details) ----
  // The public address people can open from a shared score card.
  const APP_LINK = 'https://rentuk.bimuti.com/';
  function drawShareCard(score, level, done, total) {
    const c = document.createElement('canvas');
    c.width = 1080; c.height = 1080;
    const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 1080, 1080);
    bg.addColorStop(0, '#0f172a'); bg.addColorStop(1, '#312e81');
    g.fillStyle = bg; g.fillRect(0, 0, 1080, 1080);
    const colour = level === 'great' ? '#10b981' : level === 'fair' ? '#f59e0b' : '#ef4444';
    const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    g.textAlign = 'center';
    g.fillStyle = '#c7d2fe'; g.font = `600 44px ${font}`;
    g.fillText('MY RENTAL CHECKS SCORE', 540, 160);
    g.lineWidth = 44; g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.beginPath(); g.arc(540, 500, 230, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = colour;
    g.beginPath(); g.arc(540, 500, 230, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * score / 100); g.stroke();
    g.fillStyle = '#ffffff'; g.font = `800 200px ${font}`;
    g.fillText(String(score), 540, 570);
    g.fillStyle = colour; g.font = `700 56px ${font}`;
    g.fillText(level === 'great' ? 'Checks up to date' : level === 'fair' ? 'Getting there' : 'Work in progress', 540, 840);
    g.fillStyle = '#cbd5e1'; g.font = `400 40px ${font}`;
    g.fillText(`${done} of ${total} legal checks up to date, as recorded`, 540, 905);
    g.fillStyle = '#94a3b8'; g.font = `500 34px ${font}`;
    g.fillText('RentUK · free for everyone · private · What’s your score?', 540, 985);
    g.fillStyle = '#a5b4fc'; g.font = `600 34px ${font}`;
    g.fillText(APP_LINK.replace(/^https:\/\//, ''), 540, 1040);
    return c;
  }

  async function shareScore() {
    const property = getCurrentProperty();
    if (!property) return;
    const r = checksFor(property);
    const legal = r.items.filter(i => i.legal && i.status !== 'na');
    const canvas = drawShareCard(r.score, r.level, legal.filter(i => i.status === 'ok').length, legal.length);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    const file = new File([blob], `rentuk-score-${r.score}.png`, { type: 'image/png' });
    const text = `My rental checks score is ${r.score}/100 on RentUK (as I recorded them). What's yours? Check yours free: ${APP_LINK}`;
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showCustomAlert('Your score card image has been saved. It shows only your score — no names or addresses.', 'Score card ready');
  }

  // Delete everything RentUK keeps in this browser, after typed confirmation.
  function confirmDeleteAll() {
    if (document.getElementById('delete-all-dialog')) return;
    const overlay = document.createElement('div');
    overlay.id = 'delete-all-dialog';
    overlay.className = 'wizard-overlay';
    overlay.innerHTML = `
      <div class="wizard">
        <h3>Delete all my data?</h3>
        <p>This removes every property, tenant, rent payment, repair, document, cost, date and check from this device. It cannot be undone.</p>
        <p>${isDemo ? 'You are in demo mode, so only the sample data will be cleared.' : 'Export a backup first if you might want it later.'}</p>
        <label for="delete-confirm-input">Type <strong>DELETE</strong> to confirm</label>
        <input id="delete-confirm-input" autocomplete="off" autocapitalize="characters" spellcheck="false">
        <div class="wizard-actions">
          <button class="wizard-back" id="delete-cancel">Cancel</button>
          <button class="btn btn-danger" id="delete-go" disabled>Delete everything</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    makeDialog(overlay);
    const input = overlay.querySelector('#delete-confirm-input');
    const go = overlay.querySelector('#delete-go');
    input.addEventListener('input', () => { go.disabled = input.value.trim().toUpperCase() !== 'DELETE'; });
    overlay.querySelector('#delete-cancel').onclick = () => overlay.remove();
    go.onclick = async () => {
      go.disabled = true;
      // Stop automatic backup first, so an empty app never overwrites the landlord's backup file.
      clearTimeout(auto.timer); auto.state = 'off'; auto.handle = null;
      const result = RentUKLib.clearAll(store);
      // Wait for the stored documents to be deleted before reloading (a reload can cut the delete short). Give up after 5 seconds.
      let filesGone = true;
      if (!isDemo && fileStore()) {
        filesGone = await Promise.race([fileStore().clear().then(() => true, () => false), new Promise(r => setTimeout(() => r(false), 5000))]);
      }
      overlay.remove();
      if (result.ok && !filesGone) { showCustomAlert('Your records were deleted, but this browser did not confirm that stored documents were removed. To be sure, clear this site’s data in your browser settings.', 'Check documents'); return; }
      if (!result.ok) { showCustomAlert('This browser blocked the delete. Clear this site\'s data in your browser settings instead.', 'Not deleted'); return; }
      // Reload so every screen starts empty; demo mode leaves to a clean, real start.
      location.replace(location.pathname);
    };
    input.focus();
  }

  // Re-fit the current screen when the window changes size (rotation, split view, keyboard closing).
  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (!document.getElementById('sheet')) render(); }, 200); });

  // If another tab deletes all data, reload so this tab cannot write its old copy back.
  window.addEventListener('storage', e => { if (RentUKLib.erasedElsewhere(e, store)) location.reload(); });

  // Initialize app
  initApp();

});