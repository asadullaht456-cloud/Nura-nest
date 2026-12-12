/**
 * Nura Nest Organics — Core Storefront Controller
 * Consumes NuraUtils (fetchCache, throttle, debounce, trapFocus) & NuraEvents (cart:update, variant:selected, dialog:open).
 */
(function (global) {
  'use strict';

  const { qs, qsa, cachedFetch, debounce, throttle, formatMoney, trapFocus, releaseFocus, escapeHTML } = global.NuraUtils;
  const Events = global.NuraEvents;
  const cfg = global.NURA_CONFIG || {};
  const VIEW_STORAGE_KEY = 'nura_nest_view';
  const SORT_STORAGE_KEY = 'nura_nest_sort';

  let lastFocusedTrigger = null;
  let latestCart = { items: [], item_count: 0, total_price: 0, note: '' };

  // 1. RAF-Throttled Sticky Header Scroll Behavior
  const header = qs('.site-header');
  if (header) {
    global.addEventListener('scroll', throttle(() => {
      header.classList.toggle('scrolled', global.scrollY > 12);
    }), { passive: true });
  }

  // 2. Coordinated Dialog / Modal Manager with Focus Trapping via `dialog:open`
  const DIALOG_MAP = {
    cart: { bodyClass: 'open', selector: '#drawer' },
    wishlist: { bodyClass: 'wishlist-open', selector: '#wishlist-drawer' },
    'mobile-nav': { bodyClass: 'nav-open', selector: '#mobile-nav-drawer' },
    filter: { bodyClass: 'filter-open', selector: '#filter-drawer' },
    search: { bodyClass: 'search-open', selector: '#search-drawer' },
    'quick-view': { bodyClass: 'qv-open', selector: '#quick-view-modal' },
    'wa-checkout': { bodyClass: 'wa-open', selector: '#wa-checkout-modal' }
  };

  function closeAllDialogs() {
    Object.values(DIALOG_MAP).forEach(({ bodyClass, selector }) => {
      document.body.classList.remove(bodyClass);
      const el = qs(selector);
      if (el) el.setAttribute('aria-hidden', 'true');
    });
    const menuBtn = qs('#mobile-menu-open');
    if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
    const filterBtn = qs('#filter-open');
    if (filterBtn) filterBtn.setAttribute('aria-expanded', 'false');
    releaseFocus(lastFocusedTrigger);
    lastFocusedTrigger = null;
  }

  function openDialog(dialogId, opener = null) {
    const entry = DIALOG_MAP[dialogId];
    if (!entry) return;
    closeAllDialogs();
    lastFocusedTrigger = opener || document.activeElement;
    document.body.classList.add(entry.bodyClass);
    const container = qs(entry.selector);
    if (container) {
      container.setAttribute('aria-hidden', 'false');
      trapFocus(container);
    }
    if (dialogId === 'mobile-nav') {
      const menuBtn = qs('#mobile-menu-open');
      if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');
    } else if (dialogId === 'filter') {
      const filterBtn = qs('#filter-open');
      if (filterBtn) filterBtn.setAttribute('aria-expanded', 'true');
    } else if (dialogId === 'search') {
      const searchInput = qs('#PredictiveSearchInput');
      if (searchInput) setTimeout(() => searchInput.focus(), 60);
    }
  }

  Events.on(Events.DIALOG_OPEN, (e) => {
    const { dialogId, opener } = e.detail;
    if (!dialogId) closeAllDialogs();
    else openDialog(dialogId, opener);
  });

  // 3. Event-Driven Cart State Synchronization (`cart:update`)
  function updateShippingMeter(totalCents) {
    const threshold = cfg.freeShippingThresholdCents || 500000;
    const textEl = qs('#shipping-text');
    const fillEl = qs('#shipping-fill');
    if (!textEl || !fillEl) return;

    const pct = Math.min(100, Math.round((totalCents / threshold) * 100));
    fillEl.style.width = `${pct}%`;

    if (totalCents >= threshold) {
      textEl.textContent = (cfg.strings && cfg.strings.unlockedShipping) || 'You unlocked complimentary botanical shipping!';
    } else {
      const rem = formatMoney(threshold - totalCents);
      const tpl = (cfg.strings && cfg.strings.remainingShipping) || 'Add {{ amount }} more for complimentary shipping';
      textEl.textContent = tpl.replace('{{ amount }}', rem);
    }
  }

  function renderCartUI(cart) {
    latestCart = cart || { items: [], item_count: 0, total_price: 0, note: '' };
    const countEl = qs('#count');
    const sumEl = qs('#sum');
    const itemsEl = qs('#items');

    if (countEl) countEl.textContent = cart.item_count;
    if (sumEl) sumEl.textContent = formatMoney(cart.total_price);
    updateShippingMeter(cart.total_price);

    qsa('[data-open-wa-checkout]').forEach((btn) => {
      const empty = !cart.items || cart.items.length === 0;
      btn.disabled = empty;
      btn.setAttribute('aria-disabled', String(empty));
    });

    if (!itemsEl) return;
    if (!cart.items.length) {
      itemsEl.innerHTML = `<p style="color:var(--mute);padding:24px 0;text-align:center;">${escapeHTML((cfg.strings && cfg.strings.emptyCart) || 'Your bag is empty.')}</p>`;
      return;
    }

    itemsEl.innerHTML = cart.items.map((item) => {
      const safeTitle = escapeHTML(item.product_title);
      const img = item.image
        ? `<img src="${escapeHTML(item.image)}" alt="${safeTitle}">`
        : '<div style="width:64px;height:64px;border-radius:10px;background:var(--cream-alt)"></div>';
      const variant = item.variant_title && !item.variant_title.includes('Default') ? escapeHTML(item.variant_title) : '';
      return `
        <div class="drawer-row">
          ${img}
          <div>
            <div class="drawer-row__title">${safeTitle}</div>
            <div class="drawer-row__meta">${variant ? `${variant} · ` : ''}${formatMoney(item.final_price)}</div>
            <div class="drawer-qty">
              <button type="button" aria-label="Decrease quantity" data-qty-key="${escapeHTML(item.key)}" data-qty="${item.quantity - 1}">−</button>
              <span>${item.quantity}</span>
              <button type="button" aria-label="Increase quantity" data-qty-key="${escapeHTML(item.key)}" data-qty="${item.quantity + 1}">+</button>
            </div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:14px;font-weight:500;">${formatMoney(item.final_line_price)}</div>
            <button type="button" class="drawer-remove" data-rm="${escapeHTML(item.key)}">${escapeHTML((cfg.strings && cfg.strings.remove) || 'Remove')}</button>
          </div>
        </div>
      `;
    }).join('');
  }

  Events.on(Events.CART_UPDATE, (e) => {
    const { resource, source } = e.detail;
    if (!resource) return;
    renderCartUI(resource);
    if (source === 'add') {
      Events.emit(Events.TOAST_SHOW, { message: 'Added to your organic care bag.' });
      document.dispatchEvent(new Events.DialogOpenEvent('cart'));
    }
  });

  async function fetchCart(source = 'init') {
    try {
      const cart = await cachedFetch('/cart.js', { bypassCache: true });
      document.dispatchEvent(new Events.CartUpdateEvent(cart, source));
    } catch (err) {
      console.error('Cart fetch error:', err);
    }
  }

  async function addToCart(variantId, quantity = 1, triggerBtn = null) {
    if (!variantId) return;
    const prevText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = (cfg.strings && cfg.strings.adding) || 'Adding...';
    }
    try {
      await fetch('/cart/add.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: Number(variantId), quantity: Number(quantity) })
      });
      await fetchCart('add');
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = prevText;
      }
    }
  }

  async function changeCartLine(key, quantity) {
    const cart = await fetch('/cart/change.js', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: key, quantity: Math.max(0, Number(quantity)) })
    }).then((r) => r.json());
    document.dispatchEvent(new Events.CartUpdateEvent(cart, 'change'));
  }

  // 4. Event-Driven PDP Variant Selection (`variant:selected`)
  Events.on(Events.VARIANT_SELECTED, (e) => {
    const v = e.detail.variant;
    if (!v) return;
    const priceEl = qs('#pdp-price');
    const addBtn = qs('#pdp-add');
    const mainImg = qs('#pdp-main-img');

    if (priceEl && v.price !== undefined) priceEl.textContent = formatMoney(v.price);
    if (addBtn) {
      addBtn.dataset.add = v.id;
      addBtn.disabled = !v.available;
      addBtn.textContent = v.available ? ((cfg.strings && cfg.strings.addToBag) || 'Add to bag') : 'Sold out';
    }
    if (mainImg && v.image) mainImg.src = v.image;
  });

  const variantSel = qs('#variant');
  if (variantSel) {
    variantSel.addEventListener('change', () => {
      const opt = variantSel.options[variantSel.selectedIndex];
      document.dispatchEvent(new Events.VariantSelectedEvent({
        id: opt.value,
        price: opt.dataset.price ? Number(opt.dataset.price) : undefined,
        available: !opt.disabled,
        image: opt.dataset.image || ''
      }));
    });
  }

  // 5. Prefetch product JSON on hover using Map-based `fetchCache`
  document.addEventListener('pointerenter', (e) => {
    const link = e.target.closest('a[href*="/products/"]');
    if (!link) return;
    const handleMatch = link.getAttribute('href').match(/\/products\/([^?#]+)/);
    if (handleMatch) {
      cachedFetch(`/products/${handleMatch[1]}.js`).catch(() => { });
    }
  }, true);

  // 6. Quick View Modal (`[data-quick-view]`)
  let activeQvProduct = null;
  let qvQty = 1;

  function renderQuickViewModal(product) {
    activeQvProduct = product;
    qvQty = 1;
    const firstVar = (product.variants && product.variants[0]) || {};
    const imgEl = qs('#qv-img');
    const catEl = qs('#qv-cat');
    const titleEl = qs('#qv-title');
    const priceEl = qs('#qv-price');
    const descEl = qs('#qv-desc');
    const varWrap = qs('#qv-variant-wrap');
    const varSel = qs('#qv-variant');
    const qtyEl = qs('#qv-qty-val');
    const addBtn = qs('#qv-add-btn');
    const linkEl = qs('#qv-full-link');

    if (imgEl) {
      imgEl.src = product.featured_image || (product.images && product.images[0]) || '';
      imgEl.alt = product.title || '';
    }
    if (catEl) catEl.textContent = product.type || 'Nura Nest Organics';
    if (titleEl) titleEl.textContent = product.title || '';
    if (priceEl) priceEl.textContent = formatMoney(firstVar.price || product.price);
    if (descEl) {
      const tmp = document.createElement('div');
      tmp.innerHTML = product.description || '';
      descEl.textContent = (tmp.textContent || '').trim().slice(0, 220);
    }
    if (qtyEl) qtyEl.textContent = '1';
    if (linkEl) linkEl.href = product.url || `/products/${product.handle}`;

    if (varWrap && varSel) {
      if (product.variants && product.variants.length > 1) {
        varWrap.hidden = false;
        varSel.innerHTML = product.variants.map((v) => `
          <option value="${v.id}" ${!v.available ? 'disabled' : ''}>${v.title} – ${formatMoney(v.price)}</option>
        `).join('');
      } else {
        varWrap.hidden = true;
        varSel.innerHTML = '';
      }
    }

    if (addBtn) {
      addBtn.dataset.variantId = firstVar.id || '';
      addBtn.disabled = !product.available;
      addBtn.textContent = product.available ? ((cfg.strings && cfg.strings.addToCart) || 'Add to cart') : 'Sold out';
    }
  }

  async function openQuickView(handle, trigger) {
    try {
      const product = await cachedFetch(`/products/${handle}.js`);
      renderQuickViewModal(product);
      document.dispatchEvent(new Events.DialogOpenEvent('quick-view', trigger));
    } catch (err) {
      console.error('Quick view error:', err);
    }
  }

  const qvVarSel = qs('#qv-variant');
  if (qvVarSel) {
    qvVarSel.addEventListener('change', () => {
      if (!activeQvProduct) return;
      const v = activeQvProduct.variants.find((x) => String(x.id) === String(qvVarSel.value));
      if (!v) return;
      const priceEl = qs('#qv-price');
      const addBtn = qs('#qv-add-btn');
      if (priceEl) priceEl.textContent = formatMoney(v.price);
      if (addBtn) {
        addBtn.dataset.variantId = v.id;
        addBtn.disabled = !v.available;
      }
    });
  }
  const qvMinus = qs('#qv-qty-minus');
  const qvPlus = qs('#qv-qty-plus');
  const qvAdd = qs('#qv-add-btn');
  if (qvMinus) qvMinus.addEventListener('click', () => {
    qvQty = Math.max(1, qvQty - 1);
    if (qs('#qv-qty-val')) qs('#qv-qty-val').textContent = String(qvQty);
  });
  if (qvPlus) qvPlus.addEventListener('click', () => {
    qvQty += 1;
    if (qs('#qv-qty-val')) qs('#qv-qty-val').textContent = String(qvQty);
  });
  if (qvAdd) qvAdd.addEventListener('click', () => {
    addToCart(qvAdd.dataset.variantId, qvQty, qvAdd);
  });

  // 7. Collection View Switcher, Sort & Live Filter Drawer (`collection.filters`)
  function applySavedView(view, animate = false) {
    const grid = qs('#collection-product-grid');
    if (!grid) return;
    const valid = ['list', '1', '2', '3', '4', '5', '6'].includes(view) ? view : '4';

    const update = () => {
      grid.dataset.viewGrid = valid;
      qsa('.view-btn').forEach((btn) => {
        const active = btn.dataset.view === valid;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      try { localStorage.setItem(VIEW_STORAGE_KEY, valid); } catch { }
    };

    if (!animate) {
      update();
      return;
    }
    grid.classList.add('is-transitioning');
    setTimeout(() => {
      update();
      grid.classList.remove('is-transitioning');
      if (global.NuraCustom) global.NuraCustom.initRevealObserver();
    }, 150);
  }

  async function fetchCollectionFragment(urlStr) {
    const grid = qs('#collection-product-grid');
    if (grid) grid.classList.add('is-transitioning');
    try {
      const html = await cachedFetch(urlStr);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const nextGrid = doc.querySelector('#CollectionGridContainer');
      const curGrid = qs('#CollectionGridContainer');
      if (nextGrid && curGrid) {
        curGrid.innerHTML = nextGrid.innerHTML;
      }
      const nextForm = doc.querySelector('#CollectionFiltersForm');
      const curForm = qs('#CollectionFiltersForm');
      if (nextForm && curForm) {
        curForm.innerHTML = nextForm.innerHTML;
        initPriceRangeWidgets();
      }
      const nextCount = doc.querySelector('#toolbar-results-count');
      if (nextCount) {
        if (qs('#toolbar-results-count')) qs('#toolbar-results-count').textContent = nextCount.textContent;
        if (qs('#filter-results-count')) qs('#filter-results-count').textContent = nextCount.textContent;
      }
      global.history.replaceState({}, '', urlStr);
      applySavedView(localStorage.getItem(VIEW_STORAGE_KEY) || '4', false);
      if (global.NuraCustom) global.NuraCustom.initRevealObserver();
    } catch (err) {
      global.location.href = urlStr;
    }
  }

  function initPriceRangeWidgets() {
    qsa('[data-price-widget]').forEach((widget) => {
      const maxCap = Number(widget.dataset.rangeMax || 100);
      const rMin = qs('[data-range-min]', widget);
      const rMax = qs('[data-range-max-input]', widget);
      const nMin = qs('[data-num-min]', widget);
      const nMax = qs('[data-num-max]', widget);
      const fill = qs('[data-range-fill]', widget);

      const syncFill = (low, high) => {
        if (!fill || !maxCap) return;
        const leftPct = Math.max(0, Math.min(100, (low / maxCap) * 100));
        const rightPct = Math.max(0, Math.min(100, (high / maxCap) * 100));
        fill.style.left = `${leftPct}%`;
        fill.style.width = `${Math.max(0, rightPct - leftPct)}%`;
      };

      const syncFrom = (source) => {
        let low = Number(source === 'num' ? nMin.value : rMin.value);
        let high = Number(source === 'num' ? nMax.value : rMax.value);
        if (low > high) [low, high] = [high, low];
        rMin.value = low;
        rMax.value = high;
        nMin.value = low;
        nMax.value = high;
        syncFill(low, high);
      };

      syncFill(Number(rMin.value), Number(rMax.value));
      [rMin, rMax].forEach((el) => el.addEventListener('input', () => syncFrom('range')));
      [nMin, nMax].forEach((el) => el.addEventListener('input', () => syncFrom('num')));
    });
  }

  const filterForm = qs('#CollectionFiltersForm');
  if (filterForm) {
    initPriceRangeWidgets();
    const triggerFilterFetch = debounce(() => {
      const base = filterForm.dataset.collectionUrl || global.location.pathname;
      const params = new URLSearchParams(new FormData(filterForm));
      const sortEl = qs('#SortBy');
      if (sortEl && sortEl.value) params.set('sort_by', sortEl.value);
      fetchCollectionFragment(`${base}?${params.toString()}`);
    }, 260);

    filterForm.addEventListener('change', triggerFilterFetch);
    filterForm.addEventListener('submit', (e) => {
      e.preventDefault();
      triggerFilterFetch();
    });

    const clearAllBtn = qs('#filter-clear-all');
    if (clearAllBtn) {
      clearAllBtn.addEventListener('click', (e) => {
        e.preventDefault();
        fetchCollectionFragment(clearAllBtn.getAttribute('href'));
      });
    }
  }

  const sortSelect = qs('#SortBy');
  if (sortSelect) {
    try {
      const savedSort = localStorage.getItem(SORT_STORAGE_KEY);
      if (savedSort && !new URL(global.location.href).searchParams.has('sort_by')) {
        sortSelect.value = savedSort;
      }
    } catch { }
    sortSelect.addEventListener('change', (e) => {
      try { localStorage.setItem(SORT_STORAGE_KEY, e.target.value); } catch { }
      const url = new URL(global.location.href);
      url.searchParams.set('sort_by', e.target.value);
      fetchCollectionFragment(url.toString());
    });
  }

  try {
    const initialView = localStorage.getItem(VIEW_STORAGE_KEY) || (global.innerWidth <= 640 ? '2' : '4');
    applySavedView(initialView, false);
  } catch { }

  // 8. Predictive Search Drawer (debounced 300ms + fetchCache)
  const searchInput = qs('#PredictiveSearchInput');
  const searchCat = qs('#SearchCategory');
  const searchWrap = qs('#search-results-wrap');
  const searchInsp = qs('#search-inspiration-wrap');
  const searchList = qs('#search-results-list');

  async function runPredictiveSearch() {
    if (!searchInput || !searchList) return;
    const rawQ = searchInput.value.trim();
    const cat = searchCat ? searchCat.value.trim() : '';

    if (!rawQ) {
      if (searchWrap) searchWrap.hidden = true;
      if (searchInsp) searchInsp.hidden = false;
      return;
    }

    if (searchWrap) searchWrap.hidden = false;
    if (searchInsp) searchInsp.hidden = true;

    const query = cat ? `${rawQ} ${cat}` : rawQ;
    const endpoint = `${cfg.predictiveSearchUrl || '/search/suggest'}.json?q=${encodeURIComponent(query)}&resources[type]=product&resources[limit]=8`;

    try {
      const data = await cachedFetch(endpoint);
      let products = (data.resources && data.resources.results && data.resources.results.products) || [];
      if (cat) {
        const catLower = cat.toLowerCase();
        const filtered = products.filter((p) => (p.type || '').toLowerCase().includes(catLower));
        if (filtered.length) products = filtered;
      }

      if (!products.length) {
        searchList.innerHTML = `<p style="color:var(--mute);padding:20px 0;">No products found for "${rawQ}".</p>`;
        return;
      }

      searchList.innerHTML = products.map((p) => `
        <a href="${p.url}" class="search-result-row">
          ${p.image ? `<img src="${p.image}" alt="${p.title}" width="56" height="56">` : ''}
          <div>
            <div class="drawer-row__title">${p.title}</div>
            <div class="drawer-row__meta">${p.price ? formatMoney(Number(p.price) * 100) : ''}</div>
          </div>
        </a>
      `).join('');
    } catch (err) {
      searchList.innerHTML = '<p style="color:var(--mute);padding:20px 0;">Unable to load suggestions right now.</p>';
    }
  }

  if (searchInput) {
    const debouncedSearch = debounce(runPredictiveSearch, 300);
    searchInput.addEventListener('input', debouncedSearch);
    if (searchCat) searchCat.addEventListener('change', runPredictiveSearch);
  }

  // 9. "You May Also Like" Horizontal Slider (drag momentum, shift+wheel, arrows)
  qsa('[data-recommendations-slider]').forEach((section) => {
    const track = qs('[data-slider-track]', section);
    const prevBtn = qs('[data-slider-prev]', section);
    const nextBtn = qs('[data-slider-next]', section);
    if (!track) return;

    const syncArrows = () => {
      const atStart = track.scrollLeft <= 2;
      const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
      if (prevBtn) prevBtn.disabled = atStart;
      if (nextBtn) nextBtn.disabled = atEnd;
    };

    const stepScroll = (dir) => {
      const card = qs('.rec-slider-item', track);
      const step = card ? card.getBoundingClientRect().width + 20 : track.clientWidth * 0.75;
      track.scrollBy({ left: dir * step, behavior: 'smooth' });
    };

    if (prevBtn) prevBtn.addEventListener('click', () => stepScroll(-1));
    if (nextBtn) nextBtn.addEventListener('click', () => stepScroll(1));
    track.addEventListener('scroll', throttle(syncArrows), { passive: true });
    global.addEventListener('resize', throttle(syncArrows), { passive: true });

    // Shift + Mouse Wheel
    track.addEventListener('wheel', (e) => {
      if (!e.shiftKey) return;
      e.preventDefault();
      track.scrollLeft += e.deltaY;
    }, { passive: false });

    // Mouse Drag with Momentum
    let isDown = false;
    let startX = 0;
    let startScroll = 0;
    let velocity = 0;
    let lastX = 0;
    let momentumRaf = null;

    track.addEventListener('mousedown', (e) => {
      if (e.target.closest('button, a')) return;
      isDown = true;
      cancelAnimationFrame(momentumRaf);
      track.classList.add('is-dragging');
      startX = e.pageX;
      lastX = e.pageX;
      startScroll = track.scrollLeft;
      velocity = 0;
    });

    global.addEventListener('mousemove', (e) => {
      if (!isDown) return;
      const dx = e.pageX - startX;
      velocity = e.pageX - lastX;
      lastX = e.pageX;
      track.scrollLeft = startScroll - dx;
    });

    global.addEventListener('mouseup', () => {
      if (!isDown) return;
      isDown = false;
      track.classList.remove('is-dragging');
      let v = velocity * 1.4;
      const glide = () => {
        if (Math.abs(v) < 0.5) return;
        track.scrollLeft -= v;
        v *= 0.92;
        momentumRaf = requestAnimationFrame(glide);
      };
      glide();
    });

    syncArrows();
  });

  // 10. Global Delegated Click Handlers
  document.addEventListener('click', (e) => {
    const viewBtn = e.target.closest('.view-btn[data-view]');
    if (viewBtn) {
      applySavedView(viewBtn.dataset.view, true);
      return;
    }

    const cardQtyBtn = e.target.closest('[data-card-qty]');
    if (cardQtyBtn) {
      const wrap = cardQtyBtn.closest('.card-qty-wrap');
      const valEl = qs('[data-card-qty-val]', wrap);
      if (valEl) {
        const next = Math.max(1, Number(valEl.textContent || 1) + Number(cardQtyBtn.dataset.cardQty));
        valEl.textContent = String(next);
      }
      return;
    }

    const qvBtn = e.target.closest('[data-quick-view]');
    if (qvBtn) {
      e.preventDefault();
      openQuickView(qvBtn.dataset.quickView, qvBtn);
      return;
    }

    const addBtn = e.target.closest('[data-add]');
    if (addBtn) {
      const sel = qs('#variant');
      const qtyInput = qs('#pdp-qty');
      const id = sel && addBtn.id === 'pdp-add' ? sel.value : addBtn.dataset.add;
      let qty = 1;
      if (qtyInput && addBtn.id === 'pdp-add') {
        qty = Number(qtyInput.value || 1);
      } else if (addBtn.hasAttribute('data-card-add')) {
        const wrap = addBtn.closest('.card-qty-wrap');
        const valEl = wrap ? qs('[data-card-qty-val]', wrap) : null;
        qty = valEl ? Number(valEl.textContent || 1) : 1;
      }
      addToCart(id, qty, addBtn);
      return;
    }

    const qtyBtn = e.target.closest('[data-qty-key]');
    if (qtyBtn) {
      changeCartLine(qtyBtn.dataset.qtyKey, qtyBtn.dataset.qty);
      return;
    }

    const rmBtn = e.target.closest('[data-rm]');
    if (rmBtn) {
      changeCartLine(rmBtn.dataset.rm, 0);
      return;
    }

    const openWaBtn = e.target.closest('[data-open-wa-checkout]');
    if (openWaBtn) {
      if (!latestCart.items || !latestCart.items.length) return;
      openWaCheckoutModal(openWaBtn);
      return;
    }

    // Touch tap reveal for mobile cards
    if (global.matchMedia('(hover: none)').matches) {
      const tappedCard = e.target.closest('.product-card');
      qsa('.product-card.is-tapped').forEach((c) => {
        if (c !== tappedCard) c.classList.remove('is-tapped');
      });
      if (tappedCard && !e.target.closest('button, a')) {
        tappedCard.classList.toggle('is-tapped');
      }
    }
  });

  // Dialog Triggers & Closers
  const bindDialogTrigger = (sel, dialogId) => {
    const el = qs(sel);
    if (!el) return;
    el.addEventListener('click', () => {
      if (dialogId === 'cart') fetchCart('open');
      document.dispatchEvent(new Events.DialogOpenEvent(dialogId, el));
    });
  };
  bindDialogTrigger('#open', 'cart');
  bindDialogTrigger('#wishlist-open', 'wishlist');
  bindDialogTrigger('#mobile-menu-open', 'mobile-nav');
  bindDialogTrigger('#filter-open', 'filter');
  bindDialogTrigger('#search-open', 'search');

  [
    '#close', '#veil',
    '#wishlist-close', '#wishlist-veil',
    '#mobile-menu-close', '#mobile-nav-backdrop',
    '#filter-close', '#filter-veil', '#filter-apply-close',
    '#search-close', '#search-veil',
    '#qv-close', '#qv-veil',
    '#wa-checkout-close', '#wa-checkout-veil'
  ].forEach((sel) => {
    const el = qs(sel);
    if (el) el.addEventListener('click', closeAllDialogs);
  });

  // 11. Checkout to WhatsApp + Contact to WhatsApp
  function generateOrderRef() {
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const rand = String(Math.floor(1000 + Math.random() * 9000));
    return `NN-${ymd}-${rand}`;
  }

  function computeCartShipping(subtotalCents) {
    const threshold = cfg.freeShippingThresholdCents || 500000;
    const flat = cfg.shippingFlatRateCents ?? 25000;
    return subtotalCents >= threshold ? 0 : flat;
  }

  async function openWaCheckoutModal(trigger) {
    await fetchCart('open');
    if (!latestCart.items || !latestCart.items.length) return;
    const conf = qs('#wa-order-confirmation');
    const form = qs('#wa-checkout-form');
    if (conf) conf.hidden = true;
    if (form) form.hidden = false;

    const noteEl = qs('#wa-notes');
    const drawerNote = qs('#cart-drawer-note');
    if (noteEl && drawerNote && !noteEl.value) noteEl.value = drawerNote.value;

    const subtotal = latestCart.total_price;
    const shipping = computeCartShipping(subtotal);
    const total = subtotal + shipping;
    const summaryEl = qs('#wa-checkout-summary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <div><span>Items (${latestCart.item_count})</span><span>${escapeHTML(formatMoney(subtotal))}</span></div>
        <div><span>Shipping</span><span>${shipping === 0 ? 'Free' : escapeHTML(formatMoney(shipping))}</span></div>
        <div class="wa-summary-total"><span>Total</span><span>${escapeHTML(formatMoney(total))}</span></div>
      `;
    }
    qsa('#wa-checkout-form .field-error').forEach((el) => { el.textContent = ''; });
    document.dispatchEvent(new Events.DialogOpenEvent('wa-checkout', trigger));
  }

  const waForm = qs('#wa-checkout-form');
  if (waForm) {
    waForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = (qs('#wa-name').value || '').trim();
      const phone = (qs('#wa-phone').value || '').trim();
      const city = (qs('#wa-city').value || '').trim();
      const address = (qs('#wa-address').value || '').trim();
      const notes = (qs('#wa-notes').value || '').trim();

      let valid = true;
      const setErr = (id, msg) => {
        const el = qs(`#${id}`);
        if (el) el.textContent = msg;
        if (msg) valid = false;
      };
      setErr('err-wa-name', name.length < 2 ? 'Please enter your full name.' : '');
      setErr('err-wa-phone', phone.replace(/\D/g, '').length < 7 ? 'Please enter a valid phone number.' : '');
      setErr('err-wa-city', city.length < 2 ? 'Please enter your city.' : '');
      setErr('err-wa-address', address.length < 5 ? 'Please enter your full delivery address.' : '');
      if (!valid) return;

      const orderRef = generateOrderRef();
      const subtotal = latestCart.total_price;
      const shipping = computeCartShipping(subtotal);
      const total = subtotal + shipping;
      const lines = latestCart.items.map((item) => {
        const v = item.variant_title && !item.variant_title.includes('Default') ? ` (${item.variant_title})` : '';
        return `- ${item.product_title}${v} x ${item.quantity} - ${formatMoney(item.final_line_price)}`;
      });

      const msg = [
        `New order from ${cfg.storeName || 'Nura Nest Organics'}`,
        `Order Ref: ${orderRef}`,
        `Date: ${new Date().toLocaleString()}`,
        '',
        `Name: ${name}`,
        `Phone: ${phone}`,
        `City: ${city}`,
        `Address: ${address}`,
        `Notes: ${notes || 'None'}`,
        '',
        'Items:',
        ...lines,
        '',
        `Subtotal: ${formatMoney(subtotal)}`,
        `Shipping: ${shipping === 0 ? 'Free' : formatMoney(shipping)}`,
        `Total: ${formatMoney(total)}`
      ].join('\n');

      const waNum = String(cfg.whatsappNumber || '').replace(/\D/g, '');
      global.open(`https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');

      await fetch('/cart/clear.js', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
      await fetchCart('clear');

      waForm.reset();
      waForm.hidden = true;
      const conf = qs('#wa-order-confirmation');
      const refNote = qs('#wa-order-ref-note');
      if (refNote) refNote.textContent = `Order Reference: ${orderRef}. Your bag has been cleared.`;
      if (conf) conf.hidden = false;
      Events.emit(Events.TOAST_SHOW, { message: 'Thank you, your order was sent.' });
    });
  }

  // Contact Form -> Send on WhatsApp
  const contactWaBtn = qs('#contact-send-wa');
  if (contactWaBtn) {
    contactWaBtn.addEventListener('click', () => {
      const name = (qs('#ContactName')?.value || '').trim();
      const phone = (qs('#ContactPhone')?.value || '').trim();
      const email = (qs('#ContactEmail')?.value || '').trim();
      const subject = (qs('#ContactSubject')?.value || '').trim();
      const body = (qs('#ContactMessage')?.value || '').trim();

      let valid = true;
      const setErr = (id, msg) => {
        const el = qs(`#${id}`);
        if (el) el.textContent = msg;
        if (msg) valid = false;
      };
      setErr('err-ContactName', name.length < 2 ? 'Please enter your name.' : '');
      setErr('err-ContactPhone', phone.replace(/\D/g, '').length < 7 ? 'Please enter a valid phone number.' : '');
      setErr('err-ContactEmail', !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'Please enter a valid email.' : '');
      setErr('err-ContactSubject', subject.length < 2 ? 'Please enter a subject.' : '');
      setErr('err-ContactMessage', body.length < 5 ? 'Please enter your message.' : '');
      if (!valid) return;

      const msg = [
        `New inquiry from ${cfg.storeName || 'Nura Nest Organics'}`,
        `Name: ${name}`,
        `Phone: ${phone}`,
        `Email: ${email}`,
        `Subject: ${subject}`,
        `Message: ${body}`
      ].join('\n');

      const waNum = String(cfg.whatsappNumber || '').replace(/\D/g, '');
      global.open(`https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      Events.emit(Events.TOAST_SHOW, { message: 'Opening WhatsApp chat with your message.' });
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllDialogs();
  });

  // Debounced Cart Note Save
  const noteInput = qs('#cart-drawer-note');
  if (noteInput) {
    noteInput.addEventListener('input', debounce(() => {
      fetch('/cart/update.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: noteInput.value })
      });
    }, 450));
  }

  // PDP Quantity & Thumbnails
  const pdpQtyInput = qs('#pdp-qty');
  const pdpMinus = qs('#pdp-qty-minus');
  const pdpPlus = qs('#pdp-qty-plus');
  if (pdpQtyInput && pdpMinus && pdpPlus) {
    pdpMinus.addEventListener('click', () => {
      pdpQtyInput.value = Math.max(1, Number(pdpQtyInput.value || 1) - 1);
    });
    pdpPlus.addEventListener('click', () => {
      pdpQtyInput.value = Number(pdpQtyInput.value || 1) + 1;
    });
  }

  const mainPdpImg = qs('#pdp-main-img');
  qsa('.pdp-thumb').forEach((thumb) => {
    thumb.addEventListener('click', () => {
      if (!mainPdpImg || !thumb.dataset.src) return;
      mainPdpImg.src = thumb.dataset.src;
      qsa('.pdp-thumb').forEach((t) => t.classList.remove('active'));
      thumb.classList.add('active');
    });
  });

  fetchCart('init');
})(window);
