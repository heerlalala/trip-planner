/* Voyage boot loader — performance pass (23 Dec 2026).
   Only Leaflet + app.js + planner.js gate DOMContentLoaded. Everything else
   (meet-up, group, plus, expenses, fixes/tabs, final polish, Firebase card)
   loads after first paint, on browser idle or first interaction, in the
   original order. MapLibre (~870KB with CSS) is not loaded here at all:
   voyage-plus.js fetches it only when the Vector map tab is opened.
   The static #voyage-boot shell in index.html stays readable until the
   core app is interactive, then is removed. */
(function () {
  'use strict';
  var V = '?v=20261223i';
  var LAZY = [
    'meet.js' + V,
    'group.js' + V,
    'voyage-plus.js' + V,
    'voyage-expenses.js' + V,
    'voyage-fixes.js' + V,
    'voyage-final.js' + V,
    'firebase-voyage.js' + V
  ];
  var started = false;

  function hideShell() {
    var shell = document.getElementById('voyage-boot');
    if (shell) shell.remove();
  }

  function loadNext(i) {
    if (i >= LAZY.length) return;
    var s = document.createElement('script');
    s.src = LAZY[i];
    s.onload = function () { loadNext(i + 1); };
    s.onerror = function () { loadNext(i + 1); }; /* one failure must not block the rest */
    document.body.appendChild(s);
  }

  function start() {
    if (started) return;
    started = true;
    loadNext(0);
  }

  /* Core scripts are deferred ahead of this file, so by DOMContentLoaded the
     map + route form are interactive: drop the shell, then load the rest
     when the browser is idle (or immediately on first interaction). */
  function onReady() {
    hideShell();
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
      window.addEventListener(ev, start, { once: true, passive: true });
    });
    if ('requestIdleCallback' in window) {
      requestIdleCallback(start, { timeout: 1500 });
    } else {
      setTimeout(start, 600);
    }
    /* Safety net: never leave the shell up if something above throws. */
    setTimeout(hideShell, 8000);
  }

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
