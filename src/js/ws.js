/**
 * Auto-reconnecting native WebSocket client for KhaanaX real-time
 * order tracking and Partner Kitchen live order queues.
 */

class KhaanaSocket {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.reconnectTimer = null;
    this.listeners = new Set();
    this.statusListeners = new Set();
    this.activeOrderCode = null;
    this.activeRestaurantSub = null;
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    try {
      this.ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.connected = true;
      this.notifyStatus();
      // Re-subscribe to active rooms on connect / reconnect
      if (this.activeOrderCode) {
        this.send({ type: 'subscribe_order', orderCode: this.activeOrderCode });
      }
      if (this.activeRestaurantSub) {
        this.send({
          type: 'subscribe_restaurant',
          restaurantId: this.activeRestaurantSub.restaurantId,
          token: this.activeRestaurantSub.token,
        });
      }
    });

    this.ws.addEventListener('message', (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        for (const fn of this.listeners) {
          fn(msg);
        }
      } catch {
        // Ignore malformed message
      }
    });

    this.ws.addEventListener('close', () => {
      this.connected = false;
      this.notifyStatus();
      this.scheduleReconnect();
    });

    this.ws.addEventListener('error', () => {
      this.connected = false;
      this.notifyStatus();
    });
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 2500);
  }

  send(data) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  subscribeOrder(orderCode) {
    this.activeOrderCode = orderCode ? orderCode.trim().toUpperCase() : null;
    this.connect();
    if (this.activeOrderCode) {
      this.send({ type: 'subscribe_order', orderCode: this.activeOrderCode });
    }
  }

  subscribeRestaurant(restaurantId, token) {
    this.activeRestaurantSub = restaurantId && token ? { restaurantId, token } : null;
    this.connect();
    if (this.activeRestaurantSub) {
      this.send({
        type: 'subscribe_restaurant',
        restaurantId,
        token,
      });
    }
  }

  onMessage(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatusChange(fn) {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  notifyStatus() {
    for (const fn of this.statusListeners) {
      fn(this.connected);
    }
  }
}

export const socket = new KhaanaSocket();
