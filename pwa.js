// Installable-app features: splash screen, offline cache, update message and install help.
// Nothing here talks to any server; the service worker only caches this app's own files.
(function () {
  'use strict';

  // The version this page was loaded with, from this file's own ?v= tag in index.html.
  const PAGE_VERSION = new URL(document.currentScript.src).searchParams.get('v') || '';

  // Android only: lets the CSS lift the bottom menu clear of Android's own navigation bar.
  if (/Android/i.test(navigator.userAgent)) document.documentElement.classList.add('android');

  // Splash: shown by index.html until the app has drawn its first screen.
  function hideSplash() {
    const splash = document.getElementById('splash');
    if (!splash) return;
    splash.classList.add('hide');
    setTimeout(() => splash.remove(), 400);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(hideSplash, 150));
  else setTimeout(hideSplash, 150);

  // Small message bar at the bottom of the screen (used for updates and install help).
  function showBar(id, text, actionLabel, onAction) {
    if (document.getElementById(id)) return;
    const bar = document.createElement('div');
    bar.id = id;
    bar.className = 'pwa-bar';
    bar.setAttribute('role', 'status');
    const p = document.createElement('p');
    p.textContent = text;
    bar.appendChild(p);
    if (actionLabel) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = actionLabel;
      btn.addEventListener('click', () => onAction(bar));
      bar.appendChild(btn);
    }
    const close = document.createElement('button');
    close.className = 'pwa-close';
    close.setAttribute('aria-label', 'Dismiss');
    close.textContent = '×';
    close.addEventListener('click', () => bar.remove());
    bar.appendChild(close);
    document.body.appendChild(bar);
    makeRoom();
  }
  // While a bar shows, the + button and the end of each list sit above it (see --bar in style.css).
  let barSpace = 0;
  function makeRoom() {
    const bar = document.querySelector('.pwa-bar');
    const space = bar ? Math.ceil(bar.getBoundingClientRect().height) + 20 : 0;
    if (space === barSpace) return;
    barSpace = space;
    document.documentElement.style.setProperty('--bar', space + 'px');
    document.documentElement.classList.toggle('has-bar', space > 0);
    window.dispatchEvent(new Event('resize')); // the app fits its lists to the new space
  }
  new MutationObserver(makeRoom).observe(document.body, { childList: true });
  window.addEventListener('resize', makeRoom); // a turned phone can wrap the bar's text differently
  window.RentUKPwa = { showBar, version: PAGE_VERSION };

  // Install help: Home's "Add" card and the setup wizard's iPhone note use these.
  const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // Android and desktop Chrome/Edge: "Add" opens the browser's own install prompt.
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installEvent = e;
  });
  window.addEventListener('appinstalled', () => {
    const bar = document.getElementById('pwa-install');
    if (bar) bar.remove();
  });

  // iPhone and iPad do not let websites install themselves, so "Add"
  // opens a short picture guide with an arrow pointing at Safari's toolbar.
  const SHARE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  const ADD_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/></svg>';
  const DOTS_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
  const isIosSafari = isIos && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(navigator.userAgent);

  function showIosGuide() {
    if (document.getElementById('pwa-guide')) return;
    const g = document.createElement('div');
    g.id = 'pwa-guide';
    g.setAttribute('role', 'dialog');
    g.setAttribute('aria-modal', 'true');
    g.setAttribute('aria-labelledby', 'pwa-guide-title');
    g.innerHTML =
      '<div class="pwa-guide-card">' +
        '<img src="icons/icon-192.png" alt="" width="56" height="56">' +
        '<h2 id="pwa-guide-title">Add RentUK to your home screen</h2>' +
        '<ol>' +
          '<li><span class="pwa-step-icon">' + SHARE_SVG + '</span><span>Tap <b>Share</b>' + (isIosSafari ? ' in the bar below.<small>Can’t see it? Tap <i class="pwa-inline">' + DOTS_SVG + '</i> first.</small>' : ' in your browser’s menu.') + '</span></li>' +
          '<li><span class="pwa-step-icon">' + ADD_SVG + '</span><span>Tap <b>Add to Home Screen</b>.<small>Scroll down or tap “View more” if needed.</small></span></li>' +
          '<li><span class="pwa-step-icon pwa-step-num">✓</span><span>Tap <b>Add</b>. RentUK appears on your home screen.</span></li>' +
        '</ol>' +
        '<button class="btn" type="button">Got it</button>' +
      '</div>' +
      (isIosSafari ? '<div class="pwa-guide-arrow" aria-hidden="true">↓</div>' : '');
    const close = () => g.remove();
    g.querySelector('.btn').addEventListener('click', close);
    g.addEventListener('click', e => { if (e.target === g) close(); });
    document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); }
    });
    document.body.appendChild(g);
    g.querySelector('.btn').focus();
  }

  // Used by the Home screen's always-visible "Add" message.
  window.RentUKPwa.canAdd = () => !isInstalled();
  // iPhone/iPad in a browser tab: data typed here stays in the browser and does not move into a home-screen app later.
  window.RentUKPwa.iosInBrowser = () => isIos && !isInstalled();
  window.RentUKPwa.add = () => {
    if (installEvent) { installEvent.prompt(); installEvent.userChoice.finally(() => { installEvent = null; }); }
    else showIosGuide();
  };


  // Offline cache and "new version" message. Service workers need https or localhost,
  // so this is skipped when index.html is opened straight from a folder.
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;

  // Updates download by themselves. If the page on screen is older than the new version, an "Update" bar appears.
  // Left alone or dismissed, the new version loads the next time the app is opened or returned to, so nobody is stuck
  // on an old copy. Never while a form, the setup wizard or the chat is open: a reload would lose what was typed.
  let updateReady = false, dismissed = false;
  const inUse = () => !!document.querySelector('[aria-modal="true"], dialog[open]');
  const update = () => location.reload();
  function offerUpdate(worker) { worker.postMessage({ type: 'SKIP_WAITING' }); }

  // Is the version that has taken over different from the one this page was loaded with?
  function askVersion() {
    return new Promise(resolve => {
      const worker = navigator.serviceWorker.controller;
      if (!worker) return resolve('');
      const channel = new MessageChannel();
      channel.port1.onmessage = e => resolve(String(e.data));
      worker.postMessage({ type: 'VERSION' }, [channel.port2]);
      setTimeout(() => resolve(''), 2000);
    });
  }
  async function compareVersions() {
    const latest = await askVersion();
    updateReady = !!latest && !!PAGE_VERSION && latest !== PAGE_VERSION;
    showUpdateBar();
  }
  // One prompt at a time: the bar waits until any form or other message has been closed.
  function showUpdateBar() {
    if (!updateReady || dismissed || inUse() || document.querySelector('.pwa-bar')) return;
    showBar('pwa-update', 'A new version is ready.', 'Update', update);
    document.querySelector('#pwa-update .pwa-close').addEventListener('click', () => { dismissed = true; });
  }
  new MutationObserver(showUpdateBar).observe(document.body, { childList: true });
  navigator.serviceWorker.addEventListener('controllerchange', compareVersions);

  // Menu → Why RentUK? → "Check for updates". Answers 'ready', 'latest' or 'failed' (offline).
  window.RentUKPwa.update = update;
  window.RentUKPwa.checkForUpdate = async () => {
    if (navigator.onLine === false) return 'failed';
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) return 'failed';
      await reg.update();
      const worker = reg.installing || reg.waiting;
      if (worker) {
        await new Promise((resolve, reject) => {
          const check = () => {
            if (worker.state === 'activated') resolve();
            else if (worker.state === 'redundant') reject(new Error('install failed'));
          };
          worker.addEventListener('statechange', check);
          check();
          setTimeout(() => reject(new Error('too slow')), 30000);
        });
      }
      await compareVersions();
      return updateReady ? 'ready' : 'latest';
    } catch (e) { return 'failed'; }
  };

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          // An existing controller means this is an update, not the first install.
          if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (updateReady && !inUse()) update();
        else reg.update().catch(() => {});
      });
    }).catch(() => { /* offline cache unavailable; the app still works online */ });
  });
})();
