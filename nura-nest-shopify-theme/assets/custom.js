/**
 * Nura Nest Organics — User Persistence, Scroll Reveal & Toast Feedback
 * Hybrid Wishlist (app-first with localStorage fallback) + IntersectionObserver reveal.
 */
(function (global) {
  'use strict';

  const WISHLIST_KEY = 'nura_nest_wishlist';
  const COMPARE_KEY = 'nura_nest_compare';
  const { qs, qsa, throttle, escapeHTML } = global.NuraUtils;
  const Events = global.NuraEvents;

  /**
   * Reads saved wishlist items. Checks optional third-party app bridge first,
   * then falls back to guest localStorage persistence.
   */
  function readWishlist() {
    if (global.NuraWishlistApp && typeof global.NuraWishlistApp.getItems === 'function') {
      return global.NuraWishlistApp.getItems();
    }
    try {
      const raw = localStorage.getItem(WISHLIST_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function writeWishlist(items) {
    if (global.NuraWishlistApp && typeof global.NuraWishlistApp.setItems === 'function') {
      global.NuraWishlistApp.setItems(items);
    } else {
      try {
        localStorage.setItem(WISHLIST_KEY, JSON.stringify(items));
      } catch {
        // Ignore storage quota restrictions
      }
    }
    Events.emit(Events.WISHLIST_UPDATE, { items });
  }

  function toggleWishlistItem(itemData) {
    const items = readWishlist();
    const id = String(itemData.id);
    const existsIndex = items.findIndex((x) => String(x.id) === id);
    let added = false;

    if (existsIndex >= 0) {
      items.splice(existsIndex, 1);
    } else {
      items.push(itemData);
      added = true;
    }

    writeWishlist(items);
    Events.emit(Events.TOAST_SHOW, {
      message: added
        ? `Saved "${itemData.title}" to your wishlist.`
        : `Removed "${itemData.title}" from your wishlist.`
    });
  }

  function syncWishlistUI(items) {
    const ids = new Set(items.map((x) => String(x.id)));
    qsa('[data-wishlist-toggle]').forEach((btn) => {
      const active = ids.has(String(btn.dataset.productId));
      btn.classList.toggle('is-saved', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.setAttribute('aria-label', active ? 'Remove from wishlist' : 'Save to wishlist');
    });

    const badge = qs('#wishlist-count');
    if (badge) badge.textContent = items.length;

    const listEl = qs('#wishlist-items');
    if (!listEl) return;

    if (!items.length) {
      listEl.innerHTML = '<p style="color:var(--mute);padding:24px 0;text-align:center;">No saved favorites yet. Tap the heart on any botanical bar to save it here.</p>';
      return;
    }

    listEl.innerHTML = items.map((item) => `
      <div class="drawer-row">
        <img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.title)}">
        <div>
          <a href="${escapeHTML(item.url)}" class="drawer-row__title">${escapeHTML(item.title)}</a>
          <div class="drawer-row__meta">${escapeHTML(item.price)}</div>
          ${item.variantId ? `<button type="button" class="btn-pill btn-pill--outline" style="min-height:36px;padding:6px 14px;font-size:12px;" data-add="${escapeHTML(item.variantId)}">Add to bag</button>` : ''}
        </div>
        <div style="text-align:right;">
          <button type="button" class="drawer-remove" data-wishlist-remove="${escapeHTML(item.id)}">Remove</button>
        </div>
      </div>
    `).join('');
  }

  /**
   * Initializes IntersectionObserver for `.reveal` and `.reveal-on-scroll` elements.
   */
  function initRevealObserver() {
    const targets = qsa('.reveal, .reveal-on-scroll');
    if (!targets.length) return;

    if (!('IntersectionObserver' in global)) {
      targets.forEach((el) => el.classList.add('in', 'is-visible'));
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in', 'is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });

    targets.forEach((el) => observer.observe(el));
  }

  // Toast Notification Listener
  let toastTimer = null;
  function showToast(message) {
    const toast = qs('#nura-toast');
    if (!toast || !message) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2800);
  }

  Events.on(Events.WISHLIST_UPDATE, (e) => syncWishlistUI(e.detail.items));
  Events.on(Events.TOAST_SHOW, (e) => showToast(e.detail.message));

  document.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-wishlist-toggle]');
    if (toggleBtn) {
      e.preventDefault();
      toggleWishlistItem({
        id: toggleBtn.dataset.productId,
        variantId: toggleBtn.dataset.variantId || '',
        title: toggleBtn.dataset.productTitle || 'Botanical Bar',
        price: toggleBtn.dataset.productPrice || '',
        image: toggleBtn.dataset.productImage || '',
        url: toggleBtn.dataset.productUrl || '#'
      });
      return;
    }

    const rmBtn = e.target.closest('[data-wishlist-remove]');
    if (rmBtn) {
      const items = readWishlist().filter((x) => String(x.id) !== String(rmBtn.dataset.wishlistRemove));
      writeWishlist(items);
      return;
    }

    const cmpBtn = e.target.closest('[data-compare-toggle]');
    if (cmpBtn) {
      e.preventDefault();
      let list = [];
      try { list = JSON.parse(localStorage.getItem(COMPARE_KEY) || '[]'); } catch {}
      const id = String(cmpBtn.dataset.compareToggle);
      const title = cmpBtn.dataset.productTitle || 'Product';
      const idx = list.indexOf(id);
      if (idx >= 0) {
        list.splice(idx, 1);
        Events.emit(Events.TOAST_SHOW, { message: `Removed "${title}" from compare.` });
      } else {
        list.push(id);
        Events.emit(Events.TOAST_SHOW, { message: `Added "${title}" to compare (${list.length}).` });
      }
      try { localStorage.setItem(COMPARE_KEY, JSON.stringify(list)); } catch {}
      qsa(`[data-compare-toggle="${id}"]`).forEach((b) => {
        const active = idx < 0;
        b.classList.toggle('is-compared', active);
        b.setAttribute('aria-pressed', String(active));
      });
    }
  });

  // Sync compare icons on load & Back-to-top button via throttled scroll
  try {
    const cmpIds = new Set(JSON.parse(localStorage.getItem(COMPARE_KEY) || '[]').map(String));
    qsa('[data-compare-toggle]').forEach((b) => {
      const active = cmpIds.has(String(b.dataset.compareToggle));
      b.classList.toggle('is-compared', active);
      b.setAttribute('aria-pressed', String(active));
    });
  } catch {}

  const backToTop = qs('#back-to-top');
  if (backToTop) {
    global.addEventListener('scroll', throttle(() => {
      backToTop.classList.toggle('is-visible', global.scrollY > 360);
    }), { passive: true });
    backToTop.addEventListener('click', () => {
      global.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  syncWishlistUI(readWishlist());
  initRevealObserver();

  global.NuraCustom = {
    readWishlist,
    toggleWishlistItem,
    syncWishlistUI,
    initRevealObserver,
    showToast
  };
})(window);
