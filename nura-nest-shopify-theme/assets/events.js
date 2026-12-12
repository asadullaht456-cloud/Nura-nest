/**
 * Nura Nest Organics — Decoupled Custom Event Bus
 * Centralizes theme events: cart:update, variant:selected, dialog:open, wishlist:update, toast:show.
 */
(function (global) {
  'use strict';

  const EVENTS = {
    CART_UPDATE: 'cart:update',
    VARIANT_SELECTED: 'variant:selected',
    DIALOG_OPEN: 'dialog:open',
    WISHLIST_UPDATE: 'wishlist:update',
    TOAST_SHOW: 'toast:show'
  };

  class ThemeEvent extends Event {
    constructor(name, detail = {}) {
      super(name, { bubbles: true });
      this.detail = detail;
    }
  }

  class CartUpdateEvent extends ThemeEvent {
    constructor(resource, source = 'unknown') {
      super(EVENTS.CART_UPDATE, { resource, source });
    }
  }

  class VariantSelectedEvent extends ThemeEvent {
    constructor(variant) {
      super(EVENTS.VARIANT_SELECTED, { variant });
    }
  }

  class DialogOpenEvent extends ThemeEvent {
    constructor(dialogId, opener = null) {
      super(EVENTS.DIALOG_OPEN, { dialogId, opener });
    }
  }

  const ThemeEvents = {
    ...EVENTS,
    CartUpdateEvent,
    VariantSelectedEvent,
    DialogOpenEvent,
    emit(name, detail = {}) {
      document.dispatchEvent(new ThemeEvent(name, detail));
    },
    on(name, handler) {
      document.addEventListener(name, handler);
      return () => document.removeEventListener(name, handler);
    }
  };

  global.NuraEvents = ThemeEvents;
})(window);
