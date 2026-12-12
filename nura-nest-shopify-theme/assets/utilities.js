/**
 * Nura Nest Organics — Performance & DOM Utilities
 * Provides Map-based fetch caching, debounce, RAF throttle, and money formatting.
 */
(function (global) {
  'use strict';

  const fetchCache = new Map();

  /**
   * Fetch wrapper that caches GET responses in memory for the current session.
   * @param {string} url
   * @param {RequestInit} [options]
   * @returns {Promise<any>}
   */
  async function cachedFetch(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const useCache = method === 'GET' && !options.bypassCache;

    if (useCache && fetchCache.has(url)) {
      return fetchCache.get(url);
    }

    const res = await fetch(url, options);
    if (!res.ok) {
      throw new Error(`Request failed (${res.status}) for ${url}`);
    }

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();

    if (useCache) {
      fetchCache.set(url, data);
    }
    return data;
  }

  /**
   * Delays execution until `wait` ms have elapsed since the last invocation.
   */
  function debounce(fn, wait = 300) {
    let timer = null;
    return function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  /**
   * Throttles execution to the browser's animation frame rate via requestAnimationFrame.
   */
  function throttle(callback) {
    let requestId = null;
    return function throttled(...args) {
      if (requestId === null) {
        requestId = requestAnimationFrame(() => {
          callback.apply(this, args);
          requestId = null;
        });
      }
    };
  }

  /**
   * Formats integer cents using the active Shopify shop.money_format.
   */
  function formatMoney(cents, moneyFormat) {
    const fmt = moneyFormat || (global.NURA_CONFIG && global.NURA_CONFIG.moneyFormat) || 'PKR {{amount_no_decimals_with_comma_separator}}';
    const num = Number(cents || 0) / 100;
    return fmt
      .replace(/{{\s*amount_no_decimals_with_comma_separator\s*}}/, Math.round(num).toLocaleString('en-US'))
      .replace(/{{\s*amount_no_decimals\s*}}/, String(Math.round(num)))
      .replace(/{{\s*amount_with_comma_separator\s*}}/, num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
      .replace(/{{\s*amount\s*}}/, num.toFixed(2));
  }

  const qs = (sel, root = document) => root.querySelector(sel);
  const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  let activeTrapCleanup = null;

  /**
   * Traps keyboard Tab navigation inside `container` and returns a release callback.
   */
  function trapFocus(container) {
    if (activeTrapCleanup) activeTrapCleanup();
    if (!container) return () => {};

    const getFocusable = () => qsa(FOCUSABLE_SELECTOR, container).filter((el) => el.offsetParent !== null);
    const focusables = getFocusable();
    if (focusables.length) focusables[0].focus();

    function onKeyDown(e) {
      if (e.key !== 'Tab') return;
      const list = getFocusable();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    container.addEventListener('keydown', onKeyDown);
    activeTrapCleanup = () => {
      container.removeEventListener('keydown', onKeyDown);
      activeTrapCleanup = null;
    };
    return activeTrapCleanup;
  }

  function releaseFocus(restoreEl) {
    if (activeTrapCleanup) activeTrapCleanup();
    if (restoreEl && typeof restoreEl.focus === 'function') restoreEl.focus();
  }

  /**
   * Escapes untrusted text before inserting into HTML strings.
   */
  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  global.NuraUtils = {
    fetchCache,
    cachedFetch,
    debounce,
    throttle,
    formatMoney,
    qs,
    qsa,
    trapFocus,
    releaseFocus,
    escapeHTML
  };
})(window);
