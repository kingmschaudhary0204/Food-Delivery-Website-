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
    restaurantImage: '',
    couponCode: '',
    items: [], // [{ menuItemId, name, priceInr, isVeg, quantity, image }]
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

export function evaluateCoupon(code, subtotal, baseDeliveryFee) {
  const clean = (code || '').trim().toUpperCase();
  if (!clean) return { valid: true, code: '', discount: 0, deliveryFee: baseDeliveryFee, message: '' };
  if (clean === 'KHAANA10') {
    const discount = Math.min(150, Math.round(subtotal * 0.1));
    return { valid: true, code: clean, discount, deliveryFee: baseDeliveryFee, message: '10% off applied (up to ₹150)' };
  }
  if (clean === 'SPICE50') {
    if (subtotal < 299) {
      return { valid: false, code: '', discount: 0, deliveryFee: baseDeliveryFee, message: 'SPICE50 requires a ₹299 minimum order.' };
    }
    return { valid: true, code: clean, discount: 50, deliveryFee: baseDeliveryFee, message: '₹50 instant discount applied' };
  }
  if (clean === 'FREEDEL') {
    return { valid: true, code: clean, discount: 0, deliveryFee: 0, message: 'Free delivery applied' };
  }
  return { valid: false, code: '', discount: 0, deliveryFee: baseDeliveryFee, message: 'Try KHAANA10, SPICE50, or FREEDEL.' };
}

export function getCartTotals() {
  const count = state.cart.items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = state.cart.items.reduce((sum, i) => sum + i.priceInr * i.quantity, 0);
  const baseDeliveryFee = subtotal === 0 ? 0 : subtotal >= 499 ? 0 : 45;
  const couponEval = subtotal > 0 ? evaluateCoupon(state.cart.couponCode, subtotal, baseDeliveryFee) : { valid: true, code: '', discount: 0, deliveryFee: 0 };
  const discount = couponEval.valid ? couponEval.discount : 0;
  const deliveryFee = couponEval.valid ? couponEval.deliveryFee : baseDeliveryFee;
  const discountedSubtotal = Math.max(0, subtotal - discount);
  const gst = Math.round(discountedSubtotal * 0.05);
  const total = discountedSubtotal + gst + deliveryFee;
  return {
    count,
    subtotal,
    gst,
    deliveryFee,
    discount,
    couponCode: couponEval.valid ? couponEval.code : '',
    total,
  };
}

export function applyCouponCode(rawCode) {
  const subtotal = state.cart.items.reduce((sum, i) => sum + i.priceInr * i.quantity, 0);
  const baseDelivery = subtotal >= 499 ? 0 : 45;
  const res = evaluateCoupon(rawCode, subtotal, baseDelivery);
  if (res.valid) {
    state.cart.couponCode = res.code;
  }
  return res;
}

export function clearCouponCode() {
  state.cart.couponCode = '';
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
  state.cart.restaurantImage = restaurant.hero_image || '';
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
      image: restaurant.hero_image || '',
    });
  }
  return { needsConfirmation: false };
}

export function confirmKitchenSwitch() {
  if (!state.cart.pendingSwitch) return;
  const { restaurant, dish } = state.cart.pendingSwitch;
  state.cart.restaurantId = restaurant.id;
  state.cart.restaurantName = restaurant.name;
  state.cart.restaurantImage = restaurant.hero_image || '';
  state.cart.couponCode = '';
  state.cart.items = [
    {
      menuItemId: dish.id,
      name: dish.name,
      priceInr: dish.price_inr,
      isVeg: Boolean(dish.is_veg),
      quantity: 1,
      image: restaurant.hero_image || '',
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
    state.cart.restaurantImage = '';
    state.cart.couponCode = '';
  }
}

export function clearCart() {
  state.cart.restaurantId = null;
  state.cart.restaurantName = '';
  state.cart.restaurantImage = '';
  state.cart.couponCode = '';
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
