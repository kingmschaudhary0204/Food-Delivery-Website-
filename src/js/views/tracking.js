import { el, clear, formatINR, formatClock, showToast, ORDER_STATUS_META } from '../dom.js';
import { state } from '../store.js';
import { socket } from '../ws.js';
import { api } from '../api.js';
import {
  loadGoogleMapsLibraries,
  reportQuotaErrorIfApplicable,
  MAPS_ATTRIBUTION_IDS,
} from '../mapsLoader.js';

const STATUS_STEPS = ['placed', 'accepted', 'preparing', 'out_for_delivery', 'delivered'];

const activeMapState = {
  renderSeq: 0,
  orderCode: null,
  map: null,
  trafficLayer: null,
  trafficVisible: false,
  followRider: true,
  riderMarker: null,
  riderPinEl: null,
  riderArrowEl: null,
  completedLine: null,
  plannedLine: null,
  roadPath: [],
  routeDistanceMeters: null,
  bounds: null,
  currentRiderPos: null,
  animFrameId: null,
  pendingSocketUpdate: null,
};

function cancelRiderAnimation() {
  if (activeMapState.animFrameId !== null) {
    cancelAnimationFrame(activeMapState.animFrameId);
    activeMapState.animFrameId = null;
  }
}

export function teardownTrackingMap() {
  activeMapState.renderSeq += 1;
  cancelRiderAnimation();
  if (activeMapState.trafficLayer) {
    activeMapState.trafficLayer.setMap(null);
    activeMapState.trafficLayer = null;
  }
  if (activeMapState.completedLine) {
    activeMapState.completedLine.setMap(null);
    activeMapState.completedLine = null;
  }
  if (activeMapState.plannedLine) {
    activeMapState.plannedLine.setMap(null);
    activeMapState.plannedLine = null;
  }
  if (activeMapState.riderMarker) {
    activeMapState.riderMarker.map = null;
    activeMapState.riderMarker = null;
  }
  activeMapState.map = null;
  activeMapState.riderPinEl = null;
  activeMapState.riderArrowEl = null;
  activeMapState.roadPath = [];
  activeMapState.orderCode = null;
  activeMapState.bounds = null;
  activeMapState.currentRiderPos = null;
  activeMapState.pendingSocketUpdate = null;
}

function normalizeLatLng(pt) {
  if (!pt) return null;
  const lat = typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat);
  const lng = typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function interpolateLatLngPath(path, progress) {
  if (!Array.isArray(path) || path.length === 0) return null;
  if (path.length === 1) return { point: path[0], completedPath: [path[0]] };

  const clamped = Math.max(0, Math.min(1, Number(progress) || 0));
  const segLengths = [];
  let totalLen = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const len = Math.hypot(path[i + 1].lat - path[i].lat, path[i + 1].lng - path[i].lng);
    segLengths.push(len);
    totalLen += len;
  }

  if (totalLen === 0) return { point: path[0], completedPath: [path[0]] };

  let targetDist = clamped * totalLen;
  const completedPath = [path[0]];

  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (targetDist <= len || i === segLengths.length - 1) {
      const ratio = len > 0 ? targetDist / len : 0;
      const p1 = path[i];
      const p2 = path[i + 1];
      const current = {
        lat: p1.lat + (p2.lat - p1.lat) * ratio,
        lng: p1.lng + (p2.lng - p1.lng) * ratio,
      };
      completedPath.push(current);
      return { point: current, completedPath };
    }
    completedPath.push(path[i + 1]);
    targetDist -= len;
  }

  return { point: path[path.length - 1], completedPath: [...path] };
}

function buildMarkerPin(kind, labelText) {
  const wrap = el('div', { className: `gmp-pin gmp-pin-${kind}` });
  const badge = el('span', { className: 'gmp-pin-badge' });
  if (kind === 'rider') {
    const arrow = el('span', { className: 'gmp-rider-arrow', text: '▲' });
    badge.appendChild(arrow);
    wrap.dataset.hasArrow = 'true';
  } else {
    badge.textContent = kind === 'kitchen' ? 'K' : 'H';
  }
  const label = el('span', { className: 'gmp-pin-label', text: labelText });
  wrap.appendChild(badge);
  wrap.appendChild(label);
  return wrap;
}

function computeHeadingDegrees(from, to) {
  if (!from || !to) return 0;
  const dLat = to.lat - from.lat;
  const dLng = to.lng - from.lng;
  if (Math.hypot(dLat, dLng) < 1e-7) return null;
  const rad = Math.atan2(dLng, dLat);
  return Math.round(((rad * 180) / Math.PI + 360) % 360);
}

function formatCoordsLabel(pos) {
  if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return '';
  const latDir = pos.lat >= 0 ? 'N' : 'S';
  const lngDir = pos.lng >= 0 ? 'E' : 'W';
  return `${Math.abs(pos.lat).toFixed(4)}°${latDir}, ${Math.abs(pos.lng).toFixed(4)}°${lngDir}`;
}

function formatDistanceText(meters, progress) {
  if (!Number.isFinite(meters) || meters <= 0) return '';
  const remainingKm = Math.max(0, (meters * (1 - Math.max(0, Math.min(1, progress)))) / 1000);
  if (remainingKm < 0.15) return 'Arriving now';
  return `${remainingKm.toFixed(1)} km away`;
}

export function renderTrackingView(container, actions) {
  teardownTrackingMap();
  clear(container);
  const page = el('div', { className: 'page-container' });

  page.appendChild(
    el(
      'div',
      { className: 'section-header' },
      el(
        'div',
        {},
        el('p', { className: 'section-kicker', text: 'Real-Time Google Maps Tracking' }),
        el('h1', { className: 'section-title', text: 'Track your KhaanaX order live' })
      ),
      state.recentOrderCodes.length > 0
        ? el(
            'div',
            { className: 'tracking-recent-bar' },
            el('span', { className: 'form-hint', text: 'Recent orders:' }),
            state.recentOrderCodes.map((code) =>
              el('button', {
                type: 'button',
                className:
                  state.trackedOrder?.orderCode === code
                    ? 'btn-primary btn-sm mono'
                    : 'btn-secondary btn-sm mono',
                text: code,
                onClick: () => actions.navigate(`#track/${code}`),
              })
            )
          )
        : null
    )
  );

  // Order lookup bar
  const codeInput = el('input', {
    type: 'text',
    className: 'form-input mono',
    placeholder: 'Enter order code (e.g. KX-48219)',
    value: state.trackedOrder?.orderCode || '',
    'aria-label': 'Order code lookup',
  });

  page.appendChild(
    el(
      'form',
      {
        className: 'tracking-lookup-bar',
        onSubmit: (e) => {
          e.preventDefault();
          const val = codeInput.value.trim().toUpperCase();
          if (val) actions.navigate(`#track/${val}`);
        },
      },
      codeInput,
      el('button', { type: 'submit', className: 'btn-primary', text: 'Track Order' })
    )
  );

  if (state.loadingOrder) {
    page.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('p', { className: 'empty-state-text', text: 'Fetching live order status and route...' })
      )
    );
    container.appendChild(page);
    return;
  }

  if (state.orderError) {
    page.appendChild(el('div', { className: 'form-error', role: 'alert', text: state.orderError }));
  }

  const order = state.trackedOrder;
  if (!order) {
    // Show an interactive Bengaluru Kitchens Google Map + clear CTA when no order is active
    const previewFrame = el('section', {
      className: 'map-frame',
      'aria-label': 'Bengaluru partner kitchens map',
    });

    previewFrame.appendChild(
      el(
        'div',
        { className: 'map-toolbar' },
        el('strong', { text: 'Bengaluru Live Delivery Coverage' }),
        el('span', {
          className: 'form-hint',
          text: 'Place an order or enter a KX code above to track your rider turn-by-turn',
        })
      )
    );

    const previewMapHost = el('div', {
      id: 'gmp-order-map',
      className: 'gmp-map-canvas',
    });
    previewMapHost.appendChild(
      el('div', { className: 'gmp-map-loading', text: 'Loading Google Map...' })
    );
    previewFrame.appendChild(previewMapHost);

    previewFrame.appendChild(
      el(
        'div',
        { className: 'map-legend' },
        el('span', { text: 'Active zones: Indiranagar · Jayanagar · Koramangala · Lavelle Rd · HSR Layout' }),
        el(
          'div',
          { className: 'tracking-empty-actions' },
          el('button', {
            type: 'button',
            className: 'btn-primary btn-sm',
            text: 'Order from Local Kitchens',
            onClick: () => actions.navigate('#home'),
          }),
          el('button', {
            type: 'button',
            className: 'btn-secondary btn-sm',
            text: 'Partner Kitchen Portal',
            onClick: () => actions.navigate('#partner'),
          })
        )
      )
    );

    page.appendChild(previewFrame);
    container.appendChild(page);
    mountBengaluruOverviewMap(previewMapHost);
    return;
  }

  // Main 2-column Tracking Grid
  const grid = el('div', { className: 'tracking-grid' });

  // LEFT: Real-Time Google Maps Live Delivery Canvas
  const mapFrame = el('section', {
    className: 'map-frame',
    'aria-label': 'Interactive live Google Maps delivery tracker',
  });

  const liveBadge = el(
    'span',
    {
      id: 'ws-status-badge',
      className: `ws-live-indicator ${socket.connected ? '' : 'is-offline'}`,
    },
    el('span', { className: 'ws-live-dot', 'aria-hidden': 'true' }),
    el('span', { text: socket.connected ? 'Live Tracking Active' : 'Reconnecting...' })
  );

  const followBtn = el('button', {
    type: 'button',
    className: activeMapState.followRider ? 'btn-primary btn-sm' : 'btn-secondary btn-sm',
    text: activeMapState.followRider ? 'Following Rider' : 'Follow Rider',
    onClick: () => {
      activeMapState.followRider = !activeMapState.followRider;
      followBtn.className = activeMapState.followRider
        ? 'btn-primary btn-sm'
        : 'btn-secondary btn-sm';
      followBtn.textContent = activeMapState.followRider ? 'Following Rider' : 'Follow Rider';
      if (activeMapState.followRider && activeMapState.map && activeMapState.riderMarker?.position) {
        activeMapState.map.panTo(activeMapState.riderMarker.position);
      }
    },
  });

  const trafficBtn = el('button', {
    type: 'button',
    className: activeMapState.trafficVisible ? 'btn-primary btn-sm' : 'btn-secondary btn-sm',
    text: activeMapState.trafficVisible ? 'Traffic On' : 'Traffic',
    onClick: () => {
      activeMapState.trafficVisible = !activeMapState.trafficVisible;
      trafficBtn.className = activeMapState.trafficVisible
        ? 'btn-primary btn-sm'
        : 'btn-secondary btn-sm';
      trafficBtn.textContent = activeMapState.trafficVisible ? 'Traffic On' : 'Traffic';
      if (activeMapState.trafficLayer && activeMapState.map) {
        activeMapState.trafficLayer.setMap(activeMapState.trafficVisible ? activeMapState.map : null);
      }
    },
  });

  const fitBtn = el('button', {
    type: 'button',
    className: 'btn-ghost btn-sm',
    text: 'Fit Route',
    onClick: () => {
      if (activeMapState.map && activeMapState.bounds) {
        activeMapState.map.fitBounds(activeMapState.bounds, 56);
      }
    },
  });

  mapFrame.appendChild(
    el(
      'div',
      { className: 'map-toolbar' },
      el(
        'div',
        { className: 'map-toolbar-left' },
        el('strong', { className: 'mono', text: order.orderCode }),
        el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
        liveBadge
      ),
      el('div', { className: 'map-toolbar-controls' }, followBtn, trafficBtn, fitBtn)
    )
  );

  const mapHost = el('div', {
    id: 'gmp-order-map',
    className: 'gmp-map-canvas',
  });
  mapHost.appendChild(
    el('div', { className: 'gmp-map-loading', text: 'Loading live Bengaluru road map...' })
  );
  mapFrame.appendChild(mapHost);

  mapFrame.appendChild(
    el(
      'div',
      { className: 'map-legend' },
      el('span', {
        text: `Kitchen: ${order.restaurantName} (${order.restaurantArea}) → Delivery: ${order.pincode}`,
      }),
      el(
        'div',
        { className: 'map-legend-metrics' },
        el('span', {
          id: 'map-coords-text',
          className: 'mono form-hint',
          text:
            order.status === 'out_for_delivery' && order.riderLatLng
              ? formatCoordsLabel(order.riderLatLng)
              : '',
        }),
        el('span', { id: 'map-distance-text', className: 'mono form-hint', text: '' }),
        el('span', {
          id: 'map-progress-text',
          className: 'mono',
          text:
            order.status === 'out_for_delivery'
              ? `Route ${Math.round((order.routeProgress || 0) * 100)}% complete`
              : order.status === 'delivered'
                ? 'Arrived at doorstep'
                : 'Awaiting rider dispatch',
        })
      )
    )
  );

  // RIGHT: Live Status Stepper, Rider Card & Digital Receipt
  const sidebar = el('div', { className: 'tracking-sidebar' });

  // Status & ETA Panel
  const statusPanel = el('section', { className: 'panel-surface' });
  const statusMeta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.placed;

  statusPanel.appendChild(
    el(
      'div',
      { className: 'eta-banner' },
      el(
        'div',
        {},
        el('p', { className: 'section-kicker', text: statusMeta.label }),
        el('h2', {
          className: 'tracking-kitchen-heading',
          text: order.restaurantName,
        })
      ),
      el(
        'div',
        { className: 'tracking-eta-col' },
        el('div', {
          id: 'live-eta-value',
          className: 'eta-value',
          text:
            order.status === 'delivered'
              ? 'Done'
              : order.status === 'declined'
                ? '—'
                : `${order.etaMins} min`,
        }),
        el('span', {
          className: 'form-hint',
          text:
            order.status === 'delivered'
              ? 'Delivered'
              : order.status === 'declined'
                ? 'Cancelled'
                : 'Estimated Arrival',
        })
      )
    )
  );

  if (order.status === 'declined') {
    statusPanel.appendChild(
      el('div', {
        className: 'form-error',
        text: 'This order was declined by the kitchen. Any online payment has been marked for instant refund.',
      })
    );
  } else {
    const activeIdx = STATUS_STEPS.indexOf(order.status);
    const list = el('ol', { className: 'status-stepper' });
    STATUS_STEPS.forEach((stepKey, idx) => {
      const meta = ORDER_STATUS_META[stepKey];
      const stateClass =
        idx < activeIdx ? 'is-done' : idx === activeIdx ? 'is-current' : 'is-pending';
      list.appendChild(
        el(
          'li',
          { className: `step-item ${stateClass}` },
          el('span', { className: 'step-circle', text: idx < activeIdx ? '✓' : String(idx + 1) }),
          el(
            'div',
            {},
            el('p', { className: 'step-title', text: meta.label }),
            el('p', { className: 'step-sub', text: meta.desc })
          )
        )
      );
    });
    statusPanel.appendChild(list);
  }

  // Real-time dispatch control so diners can watch live rider movement immediately or use Partner Portal
  if (order.status !== 'delivered' && order.status !== 'declined') {
    const canDispatchNow =
      order.status === 'placed' || order.status === 'accepted' || order.status === 'preparing';

    const dispatchBtn = canDispatchNow
      ? el('button', {
          type: 'button',
          className: 'btn-primary btn-sm',
          text: 'Dispatch Live Rider',
          onClick: async () => {
            dispatchBtn.disabled = true;
            dispatchBtn.textContent = 'Dispatching...';
            try {
              const res = await api.dispatchOrderLive(order.orderCode);
              if (res?.order) {
                state.trackedOrder = res.order;
                showToast(`Rider ${res.order.riderName} is on the way!`);
                renderTrackingView(container, actions);
              }
            } catch (err) {
              showToast(err.message || 'Could not dispatch rider.', 'error');
              dispatchBtn.disabled = false;
              dispatchBtn.textContent = 'Dispatch Live Rider';
            }
          },
        })
      : null;

    statusPanel.appendChild(
      el(
        'div',
        { className: 'tracking-action-footer' },
        el('span', {
          className: 'form-hint',
          text: canDispatchNow
            ? 'Want to preview live road tracking right now?'
            : 'Rider GPS updates stream live along the road route.',
        }),
        el(
          'div',
          { className: 'tracking-action-btns' },
          dispatchBtn,
          el('button', {
            type: 'button',
            className: 'btn-secondary btn-sm',
            text: 'Partner Portal',
            onClick: () => actions.navigate('#partner'),
          })
        )
      )
    );
  }

  sidebar.appendChild(statusPanel);

  // Delivery Partner Card
  if (order.riderName) {
    sidebar.appendChild(
      el(
        'section',
        { className: 'panel-surface' },
        el('p', { className: 'section-kicker', text: 'Assigned Delivery Partner' }),
        el(
          'div',
          { className: 'tracking-rider-row' },
          el(
            'div',
            {},
            el('div', { className: 'tracking-rider-name', text: order.riderName }),
            el('div', { className: 'mono form-hint', text: order.riderPhone })
          ),
          el('span', {
            className: 'tracking-rider-status',
            text: order.status === 'delivered' ? 'Handed Over' : 'Thermal Bag Sealed',
          })
        )
      )
    );
  }

  // Digital Receipt & Payment Verification Panel
  const receiptPanel = el('section', { className: 'panel-surface' });
  receiptPanel.appendChild(
    el(
      'div',
      { className: 'tracking-receipt-head' },
      el('h3', { className: 'tracking-receipt-title', text: 'Order Receipt' }),
      el('span', { className: 'mono form-hint', text: formatClock(order.createdAt) })
    )
  );

  const itemList = el('div', { className: 'tracking-receipt-items' });
  for (const it of order.items) {
    itemList.appendChild(
      el(
        'div',
        { className: 'tracking-receipt-item' },
        el('span', { text: `${it.quantity} × ${it.item_name}` }),
        el('span', { className: 'mono', text: formatINR(it.unit_price_inr * it.quantity) })
      )
    );
  }
  receiptPanel.appendChild(itemList);

  receiptPanel.appendChild(
    el(
      'div',
      { className: 'bill-rows' },
      el(
        'div',
        { className: 'bill-row' },
        el('span', { text: 'Subtotal' }),
        el('span', { className: 'mono', text: formatINR(order.subtotalInr) })
      ),
      el(
        'div',
        { className: 'bill-row' },
        el('span', { text: 'GST (5%)' }),
        el('span', { className: 'mono', text: formatINR(order.gstInr) })
      ),
      el(
        'div',
        { className: 'bill-row' },
        el('span', { text: 'Delivery' }),
        el('span', {
          className: 'mono',
          text: order.deliveryFeeInr === 0 ? 'FREE' : formatINR(order.deliveryFeeInr),
        })
      ),
      el(
        'div',
        { className: 'bill-row is-total' },
        el('span', { text: 'Total Paid' }),
        el('span', { className: 'mono', text: formatINR(order.totalInr) })
      )
    )
  );

  receiptPanel.appendChild(
    el(
      'div',
      { className: 'tracking-receipt-meta' },
      el('div', {
        text: `Payment: ${order.payment.maskedDetail} (${
          order.payment.status === 'paid'
            ? 'Verified Paid'
            : order.payment.status === 'refunded'
              ? 'Refund Initiated'
              : 'Payable on Delivery'
        })`,
      }),
      el('div', { className: 'mono form-hint', text: `Ref: ${order.payment.referenceCode}` }),
      el('div', {
        className: 'tracking-deliver-to',
        text: `Deliver to: ${order.customerName}, ${order.deliveryAddress} — ${order.pincode}`,
      })
    )
  );

  sidebar.appendChild(receiptPanel);

  grid.appendChild(mapFrame);
  grid.appendChild(sidebar);
  page.appendChild(grid);
  container.appendChild(page);

  mountLiveOrderGoogleMap(mapHost, order);
}

async function mountBengaluruOverviewMap(mapHost) {
  const seq = activeMapState.renderSeq;
  const kitchens = [
    { name: 'Saffron & Clay', pos: { lat: 12.9784, lng: 77.6408 } },
    { name: 'Dakshin Tiffin House', pos: { lat: 12.9299, lng: 77.5838 } },
    { name: "Nizam's Dum Biryani", pos: { lat: 12.9352, lng: 77.6245 } },
    { name: 'Bombay Chaat Atelier', pos: { lat: 12.9718, lng: 77.5993 } },
    { name: 'Malabar Coast Kitchen', pos: { lat: 12.9121, lng: 77.6446 } },
  ];

  try {
    const { Map, AdvancedMarkerElement, LatLngBounds } = await loadGoogleMapsLibraries();
    if (seq !== activeMapState.renderSeq || !mapHost.isConnected) return;

    clear(mapHost);
    const map = new Map(mapHost, {
      center: { lat: 12.9516, lng: 77.6146 },
      zoom: 12,
      mapId: 'DEMO_MAP_ID',
      clickableIcons: false,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: true,
      internalUsageAttributionIds: MAPS_ATTRIBUTION_IDS,
    });

    const bounds = new LatLngBounds();
    for (const k of kitchens) {
      const marker = new AdvancedMarkerElement({
        map,
        position: k.pos,
        title: k.name,
      });
      marker.append(buildMarkerPin('kitchen', k.name));
      bounds.extend(k.pos);
    }

    map.fitBounds(bounds, 48);
    activeMapState.map = map;
    activeMapState.bounds = bounds;
  } catch (err) {
    reportQuotaErrorIfApplicable(err);
    if (seq !== activeMapState.renderSeq || !mapHost.isConnected) return;
    clear(mapHost);
    mapHost.appendChild(
      el(
        'div',
        { className: 'gmp-map-fallback' },
        el('p', {
          text: 'Live Google Map could not load right now. Place an order or refresh to retry.',
        })
      )
    );
  }
}

async function mountLiveOrderGoogleMap(mapHost, order) {
  const seq = activeMapState.renderSeq;
  const origin = order.kitchenLatLng || { lat: 12.9784, lng: 77.6408 };
  const destination = order.destLatLng || { lat: 12.9611, lng: 77.6387 };

  try {
    const { Map, TrafficLayer, Polyline, AdvancedMarkerElement, Route, LatLngBounds } =
      await loadGoogleMapsLibraries();
    if (seq !== activeMapState.renderSeq || !mapHost.isConnected) return;

    clear(mapHost);
    const map = new Map(mapHost, {
      center: origin,
      zoom: 14,
      mapId: 'DEMO_MAP_ID',
      clickableIcons: false,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: true,
      internalUsageAttributionIds: MAPS_ATTRIBUTION_IDS,
    });

    const trafficLayer = new TrafficLayer();
    if (activeMapState.trafficVisible) {
      trafficLayer.setMap(map);
    }

    // Compute real drivable road route using the modern Routes API (Route.computeRoutes)
    let roadPath = (order.routeLatLng || [origin, destination]).map(normalizeLatLng).filter(Boolean);
    let routeDistanceMeters = null;

    try {
      const routeRes = await Route.computeRoutes({
        origin,
        destination,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        internalUsageAttributionIds: MAPS_ATTRIBUTION_IDS,
      });

      const primaryRoute = routeRes?.routes?.[0];
      if (primaryRoute?.path && primaryRoute.path.length >= 2) {
        const normalized = primaryRoute.path.map(normalizeLatLng).filter(Boolean);
        if (normalized.length >= 2) {
          roadPath = normalized;
        }
      }
      if (typeof primaryRoute?.distanceMeters === 'number') {
        routeDistanceMeters = primaryRoute.distanceMeters;
      }
    } catch (routeErr) {
      reportQuotaErrorIfApplicable(routeErr);
      // Gracefully keep server fallback geo polyline if Routes API fails
    }

    if (seq !== activeMapState.renderSeq || !mapHost.isConnected) return;

    // Planned full road route
    const plannedLine = new Polyline({
      map,
      path: roadPath,
      strokeColor: '#B84A27',
      strokeOpacity: 0.42,
      strokeWeight: 5,
    });

    const progress =
      order.status === 'delivered'
        ? 1
        : order.status === 'out_for_delivery'
          ? Number(order.routeProgress || 0)
          : 0;
    const interp = interpolateLatLngPath(roadPath, progress);
    const riderPoint = interp?.point || origin;

    // Completed trail polyline
    const completedLine = new Polyline({
      map,
      path: order.status === 'out_for_delivery' || order.status === 'delivered'
        ? interp?.completedPath || [origin]
        : [origin],
      strokeColor: '#B84A27',
      strokeOpacity: 0.96,
      strokeWeight: 6,
    });

    // Kitchen Origin Marker (AdvancedMarkerElement with marker.append)
    const kitchenMarker = new AdvancedMarkerElement({
      map,
      position: origin,
      title: `Kitchen: ${order.restaurantName}`,
    });
    kitchenMarker.append(buildMarkerPin('kitchen', order.restaurantName.slice(0, 20)));

    // Customer Doorstep Marker (AdvancedMarkerElement with marker.append)
    const destMarker = new AdvancedMarkerElement({
      map,
      position: destination,
      title: `Delivery: ${order.deliveryAddress}`,
    });
    destMarker.append(buildMarkerPin('dest', 'Your Doorstep'));

    // Live Rider Marker (visible when dispatched or delivered)
    const riderVisible = order.status === 'out_for_delivery' || order.status === 'delivered';
    const riderPinEl = buildMarkerPin(
      'rider',
      order.riderName ? order.riderName.split(' ')[0] : 'Rider'
    );
    const riderMarker = new AdvancedMarkerElement({
      map: riderVisible ? map : null,
      position: riderPoint,
      title: order.riderName ? `Rider: ${order.riderName}` : 'Delivery Rider',
      zIndex: 100,
    });
    riderMarker.append(riderPinEl);

    // Fit map viewport cleanly to full route
    const bounds = new LatLngBounds();
    for (const pt of roadPath) {
      bounds.extend(pt);
    }
    bounds.extend(origin);
    bounds.extend(destination);
    map.fitBounds(bounds, 56);

    activeMapState.orderCode = order.orderCode;
    activeMapState.map = map;
    activeMapState.trafficLayer = trafficLayer;
    activeMapState.plannedLine = plannedLine;
    activeMapState.completedLine = completedLine;
    activeMapState.riderMarker = riderMarker;
    activeMapState.riderPinEl = riderPinEl;
    activeMapState.riderArrowEl = riderPinEl.querySelector('.gmp-rider-arrow');
    activeMapState.roadPath = roadPath;
    activeMapState.routeDistanceMeters = routeDistanceMeters;
    activeMapState.bounds = bounds;
    activeMapState.currentRiderPos = riderPoint;

    const distEl = document.getElementById('map-distance-text');
    if (distEl && routeDistanceMeters) {
      distEl.textContent =
        order.status === 'delivered'
          ? 'Arrived'
          : formatDistanceText(routeDistanceMeters, progress);
    }

    const coordsEl = document.getElementById('map-coords-text');
    if (coordsEl && riderVisible && riderPoint) {
      coordsEl.textContent = formatCoordsLabel(riderPoint);
    }

    // Replay any WebSocket coordinate update that arrived while the map was initializing
    if (
      activeMapState.pendingSocketUpdate &&
      activeMapState.pendingSocketUpdate.orderCode === order.orderCode
    ) {
      const queued = activeMapState.pendingSocketUpdate;
      activeMapState.pendingSocketUpdate = null;
      updateLiveDeliveryMapFromSocket(queued);
    }
  } catch (err) {
    reportQuotaErrorIfApplicable(err);
    if (seq !== activeMapState.renderSeq || !mapHost.isConnected) return;
    clear(mapHost);
    mapHost.appendChild(
      el(
        'div',
        { className: 'gmp-map-fallback' },
        el('p', {
          text: 'Unable to load Google Maps right now. Live status and ETA updates remain active on the right.',
        })
      )
    );
  }
}

/**
 * Updates the live Google Maps delivery tracker in real time when WebSocket
 * rider coordinate frames (`rider:location_updated`) arrive during an active delivery.
 *
 * - Smoothly animates the rider AdvancedMarkerElement between coordinates via rAF
 * - Rotates the rider heading indicator along the direction of travel
 * - Extends the completed route polyline and updates ETA, distance, and GPS readout
 * - Buffers updates that arrive before the Google Map finishes mounting
 */
export function updateLiveDeliveryMapFromSocket(payload) {
  if (!payload || typeof payload !== 'object') return;

  const etaEl = document.getElementById('live-eta-value');
  const progEl = document.getElementById('map-progress-text');
  const distEl = document.getElementById('map-distance-text');
  const coordsEl = document.getElementById('map-coords-text');

  if (etaEl && typeof payload.etaMins === 'number') {
    etaEl.textContent = `${payload.etaMins} min`;
  }
  if (progEl && typeof payload.routeProgress === 'number') {
    progEl.textContent = `Route ${Math.round(payload.routeProgress * 100)}% complete`;
  }
  if (distEl && activeMapState.routeDistanceMeters && typeof payload.routeProgress === 'number') {
    distEl.textContent = formatDistanceText(
      activeMapState.routeDistanceMeters,
      payload.routeProgress
    );
  }

  // If the Google Map is still initializing for this order, buffer the latest coordinate frame
  if (!activeMapState.map || !activeMapState.riderMarker) {
    activeMapState.pendingSocketUpdate = payload;
    return;
  }

  if (payload.orderCode && activeMapState.orderCode && payload.orderCode !== activeMapState.orderCode) {
    return;
  }

  const directLatLng = normalizeLatLng(
    payload.riderLatLng ||
      (payload.lat !== undefined && payload.lng !== undefined
        ? { lat: payload.lat, lng: payload.lng }
        : null)
  );

  // Snap smoothly along the Google Maps Routes API road path unless raw GPS override is pushed
  let targetPos = directLatLng;
  let completedBasePath = null;

  if (
    payload.source !== 'gps' &&
    activeMapState.roadPath.length >= 2 &&
    typeof payload.routeProgress === 'number'
  ) {
    const interp = interpolateLatLngPath(activeMapState.roadPath, payload.routeProgress);
    if (interp?.point) {
      targetPos = interp.point;
      completedBasePath = interp.completedPath;
    }
  }

  if (!targetPos) return;

  if (!activeMapState.riderMarker.map) {
    activeMapState.riderMarker.map = activeMapState.map;
  }

  const startPos = activeMapState.currentRiderPos || targetPos;
  const heading =
    Number.isFinite(Number(payload.riderLatLng?.heading)) && payload.source === 'gps'
      ? Number(payload.riderLatLng.heading)
      : computeHeadingDegrees(startPos, targetPos);

  if (activeMapState.riderArrowEl && heading !== null) {
    activeMapState.riderArrowEl.style.transform = `rotate(${heading}deg)`;
  }

  if (coordsEl) {
    coordsEl.textContent = formatCoordsLabel(targetPos);
  }

  // Animate marker glide over 900ms using requestAnimationFrame
  cancelRiderAnimation();
  const durationMs = 900;
  const startTime = performance.now();
  const mapSeq = activeMapState.renderSeq;

  const step = (now) => {
    if (mapSeq !== activeMapState.renderSeq || !activeMapState.map || !activeMapState.riderMarker) {
      activeMapState.animFrameId = null;
      return;
    }

    const elapsed = now - startTime;
    const t = Math.min(1, elapsed / durationMs);
    const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic

    const cur = {
      lat: startPos.lat + (targetPos.lat - startPos.lat) * eased,
      lng: startPos.lng + (targetPos.lng - startPos.lng) * eased,
    };

    activeMapState.riderMarker.position = cur;
    activeMapState.currentRiderPos = cur;

    if (activeMapState.completedLine) {
      if (completedBasePath && completedBasePath.length > 1) {
        activeMapState.completedLine.setPath([...completedBasePath.slice(0, -1), cur]);
      } else {
        const existingPath = activeMapState.completedLine.getPath();
        if (existingPath && existingPath.getLength() > 0) {
          existingPath.setAt(existingPath.getLength() - 1, cur);
        }
      }
    }

    if (t < 1) {
      activeMapState.animFrameId = requestAnimationFrame(step);
    } else {
      activeMapState.animFrameId = null;
      activeMapState.riderMarker.position = targetPos;
      activeMapState.currentRiderPos = targetPos;
      if (activeMapState.completedLine && completedBasePath) {
        activeMapState.completedLine.setPath(completedBasePath);
      }
      if (activeMapState.followRider) {
        activeMapState.map.panTo(targetPos);
      }
    }
  };

  activeMapState.animFrameId = requestAnimationFrame(step);
}

// Backwards-compatible alias
export const patchLiveRiderPosition = updateLiveDeliveryMapFromSocket;
