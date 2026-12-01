import { api, getAuthToken, setAuthToken } from './js/api.js';
import { socket } from './js/ws.js';
import { clear, formatINR, showToast, ORDER_STATUS_META } from './js/dom.js';
import {
  state,
  getCartTotals,
  addDishToCart,
  updateCartQty,
  rememberOrderCode,
} from './js/store.js';
import { renderStorefront } from './js/views/storefront.js';
import { renderRestaurantView } from './js/views/restaurant.js';
import { renderCartDrawer, openCheckoutModal } from './js/views/cartCheckout.js';
import {
  renderTrackingView,
  updateLiveDeliveryMapFromSocket,
  teardownTrackingMap,
} from './js/views/tracking.js';
import { renderPartnerView } from './js/views/partner.js';
import { openAuthModal } from './js/views/authModal.js';

// =========================================================================
// Google Maps Platform Demo Key Quota Defense (Tier 1: Global Interception)
// =========================================================================
function dispatchQuotaExceeded() {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
}

window.gm_authFailure = () => {
  dispatchQuotaExceeded();
};

const _origConsoleError = console.error;
console.error = (...args) => {
  const joined = args.map((a) => (typeof a === 'string' ? a : a?.message || '')).join(' ');
  if (/OverQuotaMapError|QuotaExceededError|OVER_QUERY_LIMIT/i.test(joined)) {
    dispatchQuotaExceeded();
  }
  return _origConsoleError.apply(console, args);
};

const appMain = document.getElementById('app-main');
const cartDrawer = document.getElementById('cart-drawer');
const drawerBackdrop = document.getElementById('drawer-backdrop');
const modalRoot = document.getElementById('modal-root');
const openBagBtn = document.getElementById('open-bag-btn');
const bagLabelEl = document.getElementById('topbar-bag-label');
const navAuthBtn = document.getElementById('nav-auth-btn');
const quotaBanner = document.getElementById('gmp-quota-banner');
const quotaDismissBtn = document.getElementById('gmp-quota-dismiss');

window.addEventListener('gmp-quota-exceeded', () => {
  if (quotaBanner) quotaBanner.hidden = false;
});

quotaDismissBtn?.addEventListener('click', () => {
  if (quotaBanner) quotaBanner.hidden = true;
});

let bagPulseTimer = null;

function triggerBagPulse() {
  if (!openBagBtn) return;
  openBagBtn.classList.remove('is-bag-pulsing');
  void openBagBtn.offsetWidth;
  openBagBtn.classList.add('is-bag-pulsing');
  if (bagPulseTimer) clearTimeout(bagPulseTimer);
  bagPulseTimer = setTimeout(() => {
    openBagBtn.classList.remove('is-bag-pulsing');
    bagPulseTimer = null;
  }, 540);
}

const actions = {
  navigate(hash) {
    if (window.location.hash === hash) {
      handleRouteChange();
    } else {
      window.location.hash = hash;
    }
  },

  rerender() {
    updateTopbar();
    renderCartDrawer(cartDrawer, drawerBackdrop, actions);
    renderActiveView();
  },

  updateTopbar,
  pulseBag: triggerBagPulse,

  toggleDrawer(open) {
    state.drawerOpen = Boolean(open);
    renderCartDrawer(cartDrawer, drawerBackdrop, actions);
  },

  setFilter(partial) {
    Object.assign(state.filters, partial);
    refreshRestaurants();
  },

  refreshRestaurants,

  addToCart(restaurant, dish) {
    const result = addDishToCart(restaurant, dish);
    if (result.needsConfirmation) {
      state.drawerOpen = true;
    } else {
      showToast(`Added ${dish.name} to your cart.`);
      triggerBagPulse();
    }
    actions.rerender();
  },

  updateCart(menuItemId, delta) {
    updateCartQty(menuItemId, delta);
    if (delta > 0) triggerBagPulse();
    actions.rerender();
  },

  openCheckout() {
    if (!state.user) {
      showToast('Please sign in or create an account to place your order.');
      actions.openAuth('login', 'customer', {
        reason: 'checkout',
        onSuccess: () => {
          openCheckoutModal(modalRoot, actions);
        },
      });
      return;
    }
    openCheckoutModal(modalRoot, actions);
  },

  openAuth(mode = 'login', role = 'customer', options = {}) {
    if (state.drawerOpen) {
      state.drawerOpen = false;
      renderCartDrawer(cartDrawer, drawerBackdrop, actions);
    }
    openAuthModal(modalRoot, mode, role, actions, options);
  },

  async logout() {
    try {
      await api.logout();
    } catch {
      // Ignore network errors during logout
    }
    setAuthToken(null);
    state.user = null;
    state.owner.restaurants = [];
    state.owner.orders = [];
    state.owner.menu = [];
    state.owner.selectedRestaurantId = null;
    socket.subscribeRestaurant(null, null);
    showToast('Signed out.');
    actions.rerender();
  },

  loadOwnerWorkspace,

  async selectOwnerRestaurant(restaurantId) {
    state.owner.selectedRestaurantId = restaurantId;
    await loadOwnerRestaurantDetails(restaurantId);
    actions.rerender();
  },
};

function updateTopbar() {
  const totals = getCartTotals();
  if (bagLabelEl) {
    bagLabelEl.textContent =
      totals.count > 0
        ? `Cart (${totals.count}) · ${formatINR(totals.total)}`
        : 'Cart';
  }

  if (navAuthBtn) {
    navAuthBtn.textContent = state.user ? state.user.name.split(' ')[0] : 'Sign In';
  }

  const navLinks = document.querySelectorAll('.topbar-nav [data-nav]');
  navLinks.forEach((link) => {
    const target = link.getAttribute('data-nav');
    const isActive =
      (target === 'home' && (state.route.view === 'home' || state.route.view === 'restaurant')) ||
      target === state.route.view;
    link.classList.toggle('is-active', isActive);
  });
}

function renderActiveView() {
  if (state.route.view !== 'track') {
    teardownTrackingMap();
  }
  switch (state.route.view) {
    case 'restaurant':
      renderRestaurantView(appMain, actions);
      break;
    case 'track':
      renderTrackingView(appMain, actions);
      break;
    case 'partner':
      renderPartnerView(appMain, actions);
      break;
    case 'home':
    default:
      renderStorefront(appMain, actions);
      break;
  }
}

async function refreshRestaurants() {
  state.loadingRestaurants = true;
  if (state.route.view === 'home') renderActiveView();
  try {
    const data = await api.getRestaurants(state.filters);
    state.restaurants = data.restaurants || [];
  } catch (err) {
    showToast(err.message || 'Could not load kitchens.', 'error');
  } finally {
    state.loadingRestaurants = false;
    if (state.route.view === 'home') renderActiveView();
  }
}

async function loadRestaurantDetail(id) {
  state.loadingRestaurantDetail = true;
  state.menuSearch = '';
  state.menuVegOnly = false;
  renderActiveView();
  try {
    const data = await api.getRestaurantById(id);
    state.currentRestaurant = data.restaurant;
    state.currentMenu = data.menu || [];
  } catch (err) {
    state.currentRestaurant = null;
    state.currentMenu = [];
    showToast(err.message || 'Restaurant could not be loaded.', 'error');
  } finally {
    state.loadingRestaurantDetail = false;
    if (state.route.view === 'restaurant') renderActiveView();
  }
}

async function loadTrackedOrder(orderCode) {
  state.loadingOrder = true;
  state.orderError = '';
  renderActiveView();
  try {
    const data = await api.getOrderByCode(orderCode);
    state.trackedOrder = data.order;
    rememberOrderCode(data.order.orderCode);
    socket.subscribeOrder(data.order.orderCode);
  } catch (err) {
    state.trackedOrder = null;
    state.orderError = err.message || 'Order not found.';
  } finally {
    state.loadingOrder = false;
    if (state.route.view === 'track') renderActiveView();
  }
}

async function loadOwnerWorkspace() {
  if (!state.user || state.user.role !== 'owner') {
    actions.rerender();
    return;
  }
  state.owner.loading = true;
  if (state.route.view === 'partner') renderActiveView();
  try {
    const data = await api.getOwnerRestaurants();
    state.owner.restaurants = data.restaurants || [];
    state.owner.unclaimed = data.unclaimed || [];

    if (state.owner.restaurants.length > 0) {
      const stillValid = state.owner.restaurants.some(
        (r) => r.id === state.owner.selectedRestaurantId
      );
      if (!stillValid) {
        state.owner.selectedRestaurantId = state.owner.restaurants[0].id;
      }
      await loadOwnerRestaurantDetails(state.owner.selectedRestaurantId);
    }
  } catch (err) {
    showToast(err.message || 'Unable to load Partner Kitchen.', 'error');
  } finally {
    state.owner.loading = false;
    if (state.route.view === 'partner') renderActiveView();
  }
}

async function loadOwnerRestaurantDetails(restaurantId) {
  const [ordersRes, menuRes] = await Promise.all([
    api.getOwnerOrders(restaurantId),
    api.getOwnerMenu(restaurantId),
  ]);
  state.owner.orders = ordersRes.orders || [];
  state.owner.menu = menuRes.menu || [];
  socket.subscribeRestaurant(restaurantId, getAuthToken());
}

function parseHash() {
  const raw = (window.location.hash || '#home').replace(/^#/, '');
  const parts = raw.split('/').filter(Boolean);
  const head = parts[0] || 'home';

  if (head === 'restaurant' && parts[1]) {
    return { view: 'restaurant', param: Number(parts[1]) };
  }
  if (head === 'track') {
    return { view: 'track', param: parts[1] ? decodeURIComponent(parts[1]) : null };
  }
  if (head === 'partner') {
    return { view: 'partner', param: null };
  }
  if (head === 'login' || head === 'signup' || head === 'register') {
    return { view: 'home', param: null, authMode: head === 'login' ? 'login' : 'register' };
  }
  return { view: 'home', param: null };
}

function handleRouteChange() {
  state.route = parseHash();
  updateTopbar();
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (state.route.view === 'home') {
    refreshRestaurants();
    if (state.route.authMode) {
      actions.openAuth(state.route.authMode, 'customer');
    }
  } else if (state.route.view === 'restaurant' && state.route.param) {
    loadRestaurantDetail(state.route.param);
  } else if (state.route.view === 'track') {
    if (state.route.param) {
      loadTrackedOrder(state.route.param);
    } else if (state.trackedOrder) {
      socket.subscribeOrder(state.trackedOrder.orderCode);
      renderActiveView();
    } else {
      renderActiveView();
    }
  } else if (state.route.view === 'partner') {
    loadOwnerWorkspace();
  }
}

// =========================================================================
// Real-Time WebSocket Event Subscriptions
// =========================================================================
socket.onMessage((msg) => {
  const { event, payload } = msg || {};

  if (event === 'order:snapshot' || event === 'order:status_updated') {
    if (payload && state.trackedOrder && payload.orderCode === state.trackedOrder.orderCode) {
      const prevStatus = state.trackedOrder.status;
      state.trackedOrder = payload;
      if (prevStatus !== payload.status) {
        const label = ORDER_STATUS_META[payload.status]?.label || payload.status;
        showToast(`${payload.orderCode}: ${label}`);
      }
      if (state.route.view === 'track') {
        renderActiveView();
      }
    }

    // Also update owner queue if viewing Partner Kitchen
    if (payload && state.owner.selectedRestaurantId === payload.restaurantId) {
      const idx = state.owner.orders.findIndex((o) => o.id === payload.id);
      if (idx !== -1) {
        state.owner.orders[idx] = payload;
      } else {
        state.owner.orders.unshift(payload);
      }
      if (state.route.view === 'partner') {
        renderActiveView();
      }
    }
  } else if (event === 'rider:location_updated') {
    if (payload && state.trackedOrder && payload.orderCode === state.trackedOrder.orderCode) {
      state.trackedOrder.routeProgress = payload.routeProgress;
      state.trackedOrder.riderPosition = payload.riderPosition;
      if (payload.riderLatLng) {
        state.trackedOrder.riderLatLng = payload.riderLatLng;
      }
      state.trackedOrder.etaMins = payload.etaMins;
      if (state.route.view === 'track') {
        updateLiveDeliveryMapFromSocket(payload);
      }
    }
  } else if (event === 'order:created') {
    if (payload && state.owner.selectedRestaurantId === payload.restaurantId) {
      const exists = state.owner.orders.some((o) => o.id === payload.id);
      if (!exists) {
        state.owner.orders.unshift(payload);
        showToast(`New order received: ${payload.orderCode} (${formatINR(payload.totalInr)})`);
        if (state.route.view === 'partner') {
          renderActiveView();
        }
      }
    }
  } else if (event === 'menu:updated') {
    if (
      payload &&
      state.route.view === 'restaurant' &&
      state.currentRestaurant?.id === payload.restaurantId
    ) {
      loadRestaurantDetail(payload.restaurantId);
    }
  }
});

socket.onStatusChange((connected) => {
  const badge = document.getElementById('ws-status-badge');
  if (!badge) return;
  badge.classList.toggle('is-offline', !connected);
  const textSpan = badge.querySelector('span:last-child');
  if (textSpan) {
    textSpan.textContent = connected ? 'Live Tracking Active' : 'Reconnecting...';
  }
});

// =========================================================================
// Global Event Listeners & Boot
// =========================================================================
openBagBtn?.addEventListener('click', () => {
  actions.toggleDrawer(!state.drawerOpen);
});

drawerBackdrop?.addEventListener('click', () => {
  actions.toggleDrawer(false);
});

navAuthBtn?.addEventListener('click', () => {
  actions.openAuth('login', 'customer');
});

modalRoot?.addEventListener('click', (e) => {
  if (e.target === modalRoot) {
    clear(modalRoot);
    modalRoot.classList.remove('is-slide-panel');
    modalRoot.hidden = true;
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!modalRoot.hidden) {
      clear(modalRoot);
      modalRoot.classList.remove('is-slide-panel');
      modalRoot.hidden = true;
    } else if (state.drawerOpen) {
      actions.toggleDrawer(false);
    }
  }
});

window.addEventListener('hashchange', handleRouteChange);

socket.connect();
handleRouteChange();
