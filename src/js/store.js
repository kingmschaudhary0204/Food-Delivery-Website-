/**
 * Centralized Vanilla JS state store for KhaanaX.
 * Handles storefront filters, single-kitchen cart state, authenticated user,
 * tracked order snapshot, and Partner Kitchen owner state.
 */

export const state = {
  route: { view: 'home', param: null },
  user: null,

  // Storefront
  restaurants: [],
  loadingRestaurants: false,
  filters: {
    cuisine: 'All',
    q: '',
    vegOnly: false,
    sort: 'rating',
  },

  // Active Restaurant Detail
  currentRestaurant: null,
  currentMenu: [],
  loadingRestaurantDetail: false,
  menuSearch: '',
  menuVegOnly: false,

  // Cart (single-kitchen guarded)
  cart: {
    restaurantId: null,
    restaurantName: '',
    items: [], // [{ menuItemId, name, priceInr, isVeg, quantity }]
    pendingSwitch: null, // { restaurant, dish } when user tries adding from another kitchen
  },
  drawerOpen: false,

  // Live Order Tracking
  trackedOrder: null,
  recentOrderCodes: [],
  loadingOrder: false,
  orderError: '',
  mapZoom: 1,

  // Partner Kitchen (Owner Workspace)
  owner: {
    tab: 'orders', // 'orders' | 'menu' | 'profile'
    restaurants: [],
    unclaimed: [],
    selectedRestaurantId: null,
    orders: [],
    orderFilter: 'active', // 'active' | 'completed' | 'all'
    menu: [],
    loading: false,
  },
};

export function getCartTotals() {
  const count = state.cart.items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = state.cart.items.reduce((sum, i) => sum + i.priceInr * i.quantity, 0);
  const gst = Math.round(subtotal * 0.05);
  const deliveryFee = subtotal === 0 ? 0 : subtotal >= 499 ? 0 : 45;
  const total = subtotal + gst + deliveryFee;
  return { count, subtotal, gst, deliveryFee, total };
}

export function getItemQtyInCart(menuItemId) {
  const found = state.cart.items.find((i) => i.menuItemId === menuItemId);
  return found ? found.quantity : 0;
}

export function addDishToCart(restaurant, dish) {
  if (
    state.cart.restaurantId !== null &&
    state.cart.restaurantId !== restaurant.id &&
    state.cart.items.length > 0
  ) {
    state.cart.pendingSwitch = { restaurant, dish };
    return { needsConfirmation: true };
  }

  state.cart.restaurantId = restaurant.id;
  state.cart.restaurantName = restaurant.name;
  state.cart.pendingSwitch = null;

  const existing = state.cart.items.find((i) => i.menuItemId === dish.id);
  if (existing) {
    if (existing.quantity < 20) existing.quantity += 1;
  } else {
    state.cart.items.push({
      menuItemId: dish.id,
      name: dish.name,
      priceInr: dish.price_inr,
      isVeg: Boolean(dish.is_veg),
      quantity: 1,
    });
  }
  return { needsConfirmation: false };
}

export function confirmKitchenSwitch() {
  if (!state.cart.pendingSwitch) return;
  const { restaurant, dish } = state.cart.pendingSwitch;
  state.cart.restaurantId = restaurant.id;
  state.cart.restaurantName = restaurant.name;
  state.cart.items = [
    {
      menuItemId: dish.id,
      name: dish.name,
      priceInr: dish.price_inr,
      isVeg: Boolean(dish.is_veg),
      quantity: 1,
    },
  ];
  state.cart.pendingSwitch = null;
}

export function cancelKitchenSwitch() {
  state.cart.pendingSwitch = null;
}

export function updateCartQty(menuItemId, delta) {
  const idx = state.cart.items.findIndex((i) => i.menuItemId === menuItemId);
  if (idx === -1) return;
  const next = state.cart.items[idx].quantity + delta;
  if (next <= 0) {
    state.cart.items.splice(idx, 1);
  } else if (next <= 20) {
    state.cart.items[idx].quantity = next;
  }
  if (state.cart.items.length === 0) {
    state.cart.restaurantId = null;
    state.cart.restaurantName = '';
  }
}

export function clearCart() {
  state.cart.restaurantId = null;
  state.cart.restaurantName = '';
  state.cart.items = [];
  state.cart.pendingSwitch = null;
}

export function rememberOrderCode(code) {
  if (!code) return;
  const upper = code.trim().toUpperCase();
  state.recentOrderCodes = [
    upper,
    ...state.recentOrderCodes.filter((c) => c !== upper),
  ].slice(0, 6);
}
