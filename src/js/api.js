/**
 * REST API client for KhaanaX Express backend.
 * Holds the active Bearer token strictly in JavaScript module memory
 * (never persisted in localStorage or sessionStorage).
 */

let authToken = null;

export function setAuthToken(token) {
  authToken = token || null;
}

export function getAuthToken() {
  return authToken;
}

async function request(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  // Public storefront
  getRestaurants(params = {}) {
    const qs = new URLSearchParams();
    if (params.cuisine && params.cuisine !== 'All') qs.set('cuisine', params.cuisine);
    if (params.q) qs.set('q', params.q);
    if (params.vegOnly) qs.set('vegOnly', '1');
    if (params.sort) qs.set('sort', params.sort);
    const query = qs.toString();
    return request(`/api/restaurants${query ? `?${query}` : ''}`);
  },
  getRestaurantById(id) {
    return request(`/api/restaurants/${encodeURIComponent(id)}`);
  },
  getUnclaimedRestaurants() {
    return request('/api/restaurants/unclaimed');
  },

  // Auth
  register(payload) {
    return request('/api/auth/register', { method: 'POST', body: payload });
  },
  login(payload) {
    return request('/api/auth/login', { method: 'POST', body: payload });
  },
  logout() {
    return request('/api/auth/logout', { method: 'POST' });
  },
  getMe() {
    return request('/api/auth/me');
  },

  // Orders & checkout
  createOrder(payload) {
    return request('/api/orders', { method: 'POST', body: payload });
  },
  getOrderByCode(orderCode) {
    return request(`/api/orders/${encodeURIComponent(orderCode)}`);
  },
  getMyOrders() {
    return request('/api/orders/my');
  },
  dispatchOrderLive(orderCode) {
    return request(`/api/orders/${encodeURIComponent(orderCode)}/dispatch-live`, {
      method: 'POST',
    });
  },

  // User Saved Addresses
  getAddresses() {
    return request('/api/addresses');
  },
  createAddress(payload) {
    return request('/api/addresses', { method: 'POST', body: payload });
  },
  setDefaultAddress(id) {
    return request(`/api/addresses/${encodeURIComponent(id)}/default`, { method: 'PATCH' });
  },
  deleteAddress(id) {
    return request(`/api/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // Partner Kitchen (Owner)
  getOwnerRestaurants() {
    return request('/api/owner/restaurants');
  },
  claimRestaurant(id) {
    return request(`/api/owner/restaurants/${encodeURIComponent(id)}/claim`, { method: 'POST' });
  },
  createRestaurant(payload) {
    return request('/api/owner/restaurants', { method: 'POST', body: payload });
  },
  updateRestaurant(id, payload) {
    return request(`/api/owner/restaurants/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    });
  },
  getOwnerMenu(restaurantId) {
    return request(`/api/owner/restaurants/${encodeURIComponent(restaurantId)}/menu`);
  },
  createMenuItem(restaurantId, payload) {
    return request(`/api/owner/restaurants/${encodeURIComponent(restaurantId)}/menu`, {
      method: 'POST',
      body: payload,
    });
  },
  updateMenuItem(itemId, payload) {
    return request(`/api/owner/menu/${encodeURIComponent(itemId)}`, {
      method: 'PUT',
      body: payload,
    });
  },
  toggleMenuItemAvailability(itemId, isAvailable) {
    return request(`/api/owner/menu/${encodeURIComponent(itemId)}/availability`, {
      method: 'PATCH',
      body: { isAvailable },
    });
  },
  deleteMenuItem(itemId) {
    return request(`/api/owner/menu/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
  },
  getOwnerOrders(restaurantId) {
    return request(`/api/owner/restaurants/${encodeURIComponent(restaurantId)}/orders`);
  },
  updateOrderStatus(orderId, status) {
    return request(`/api/owner/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: { status },
    });
  },
};
