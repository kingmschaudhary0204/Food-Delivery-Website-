import { el, svgEl, clear, formatINR, formatClock, ORDER_STATUS_META } from '../dom.js';
import { state } from '../store.js';
import { socket } from '../ws.js';

const STATUS_STEPS = ['placed', 'accepted', 'preparing', 'out_for_delivery', 'delivered'];

export function renderTrackingView(container, actions) {
  clear(container);
  const page = el('div', { className: 'page-container' });

  page.appendChild(
    el(
      'div',
      { className: 'section-header' },
      el(
        'div',
        {},
        el('p', { className: 'section-kicker', text: 'Real-Time Delivery Map' }),
        el('h1', { className: 'section-title', text: 'Track your KhaanaX order live' })
      ),
      state.recentOrderCodes.length > 0
        ? el(
            'div',
            { style: 'display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;' },
            el('span', { className: 'form-hint', text: 'Recent orders:' }),
            state.recentOrderCodes.map((code) =>
              el('button', {
                type: 'button',
                className:
                  state.trackedOrder?.orderCode === code ? 'btn-primary btn-sm mono' : 'btn-secondary btn-sm mono',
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
        el('p', { className: 'empty-state-text', text: 'Fetching live order telemetry...' })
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
    page.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h2', { className: 'empty-state-title', text: 'No active order selected' }),
        el('p', {
          className: 'empty-state-text',
          text: 'Place an order from any local Indian kitchen or enter your KX-XXXXX order code above to watch live kitchen prep and rider movement.',
        }),
        el(
          'div',
          { style: 'display:flex;justify-content:center;gap:0.75rem;flex-wrap:wrap;' },
          el('button', {
            type: 'button',
            className: 'btn-primary',
            text: 'Order from Local Kitchens',
            onClick: () => actions.navigate('#home'),
          }),
          el('button', {
            type: 'button',
            className: 'btn-secondary',
            text: 'Open Partner Kitchen Portal',
            onClick: () => actions.navigate('#partner'),
          })
        )
      )
    );
    container.appendChild(page);
    return;
  }

  // Main 2-column Tracking Grid
  const grid = el('div', { className: 'tracking-grid' });

  // LEFT: Interactive Neighborhood Vector City Map
  const mapFrame = el('section', { className: 'map-frame', 'aria-label': 'Interactive live delivery map' });

  const liveBadge = el(
    'span',
    {
      id: 'ws-status-badge',
      className: `ws-live-indicator ${socket.connected ? '' : 'is-offline'}`,
    },
    el('span', { className: 'ws-live-dot', 'aria-hidden': 'true' }),
    el('span', { text: socket.connected ? 'Live WebSocket Connected' : 'Reconnecting...' })
  );

  const mapSvg = buildCityMapSvg(order);
  mapSvg.style.transform = `scale(${state.mapZoom})`;

  mapFrame.appendChild(
    el(
      'div',
      { className: 'map-toolbar' },
      el(
        'div',
        { style: 'display:flex;align-items:center;gap:1rem;flex-wrap:wrap;' },
        el('strong', { className: 'mono', text: order.orderCode }),
        el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
        liveBadge
      ),
      el(
        'div',
        { style: 'display:flex;align-items:center;gap:0.4rem;' },
        el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          text: 'Zoom +',
          onClick: () => {
            state.mapZoom = Math.min(1.6, Number((state.mapZoom + 0.15).toFixed(2)));
            mapSvg.style.transform = `scale(${state.mapZoom})`;
          },
        }),
        el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          text: 'Zoom −',
          onClick: () => {
            state.mapZoom = Math.max(1, Number((state.mapZoom - 0.15).toFixed(2)));
            mapSvg.style.transform = `scale(${state.mapZoom})`;
          },
        }),
        el('button', {
          type: 'button',
          className: 'btn-ghost btn-sm',
          text: 'Reset',
          onClick: () => {
            state.mapZoom = 1;
            mapSvg.style.transform = 'scale(1)';
          },
        })
      )
    )
  );

  mapFrame.appendChild(el('div', { className: 'map-viewport' }, mapSvg));

  mapFrame.appendChild(
    el(
      'div',
      { className: 'map-legend' },
      el(
        'span',
        {
          text: `Kitchen: ${order.restaurantName} (${order.restaurantArea}) → Delivery: ${order.pincode}`,
        }
      ),
      el('span', {
        id: 'map-progress-text',
        className: 'mono',
        text:
          order.status === 'out_for_delivery'
            ? `Route ${Math.round(order.routeProgress * 100)}% complete`
            : order.status === 'delivered'
              ? 'Arrived at doorstep'
              : 'Awaiting rider dispatch',
      })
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
          style: 'font-family:var(--font-display);font-size:1.35rem;margin:0;',
          text: order.restaurantName,
        })
      ),
      el(
        'div',
        { style: 'text-align:right;' },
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
          text: order.status === 'delivered' ? 'Delivered' : order.status === 'declined' ? 'Cancelled' : 'Estimated Arrival',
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

  // Helpful hint to try real-time owner control
  if (order.status !== 'delivered' && order.status !== 'declined') {
    statusPanel.appendChild(
      el(
        'div',
        {
          style:
            'margin-top:1.25rem;padding-top:1rem;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;',
        },
        el('span', {
          className: 'form-hint',
          text: 'Kitchen updates stream here live via WebSockets.',
        }),
        el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          text: 'Manage in Partner Portal',
          onClick: () => actions.navigate('#partner'),
        })
      )
    );
  }

  sidebar.appendChild(statusPanel);

  // Delivery Partner Card (shown when out for delivery or delivered)
  if (order.riderName) {
    sidebar.appendChild(
      el(
        'section',
        { className: 'panel-surface' },
        el('p', { className: 'section-kicker', text: 'Assigned Delivery Partner' }),
        el(
          'div',
          { style: 'display:flex;align-items:center;justify-content:space-between;gap:1rem;' },
          el(
            'div',
            {},
            el('div', { style: 'font-weight:700;font-size:1rem;', text: order.riderName }),
            el('div', { className: 'mono form-hint', text: order.riderPhone })
          ),
          el('span', {
            className: 'form-hint',
            style: 'font-weight:600;color:var(--veg);',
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
      {
        style:
          'display:flex;align-items:baseline;justify-content:space-between;margin-bottom:0.85rem;',
      },
      el('h3', {
        style: 'font-family:var(--font-display);font-size:1.15rem;margin:0;',
        text: 'Order Receipt',
      }),
      el('span', { className: 'mono form-hint', text: formatClock(order.createdAt) })
    )
  );

  const itemList = el('div', { style: 'margin-bottom:1rem;' });
  for (const it of order.items) {
    itemList.appendChild(
      el(
        'div',
        {
          style:
            'display:flex;justify-content:space-between;font-size:0.875rem;padding:0.35rem 0;border-bottom:1px solid var(--border);',
        },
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
      el('div', { className: 'bill-row' }, el('span', { text: 'Subtotal' }), el('span', { className: 'mono', text: formatINR(order.subtotalInr) })),
      el('div', { className: 'bill-row' }, el('span', { text: 'GST (5%)' }), el('span', { className: 'mono', text: formatINR(order.gstInr) })),
      el(
        'div',
        { className: 'bill-row' },
        el('span', { text: 'Delivery' }),
        el('span', { className: 'mono', text: order.deliveryFeeInr === 0 ? 'FREE' : formatINR(order.deliveryFeeInr) })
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
      {
        style:
          'padding-top:0.85rem;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:0.25rem;font-size:0.8125rem;color:var(--ink-secondary);',
      },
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
        style: 'margin-top:0.35rem;',
        text: `Deliver to: ${order.customerName}, ${order.deliveryAddress} — ${order.pincode}`,
      })
    )
  );

  sidebar.appendChild(receiptPanel);

  grid.appendChild(mapFrame);
  grid.appendChild(sidebar);
  page.appendChild(grid);
  container.appendChild(page);
}

/**
 * Renders a crisp Warm Spice Editorial neighborhood vector street map (800x520)
 * with arterial avenues, parks, water bodies, route polyline, kitchen pin,
 * customer pin, and smoothly animated scooter rider marker.
 */
function buildCityMapSvg(order) {
  const svg = svgEl('svg', {
    id: 'live-city-map',
    class: 'city-map-svg',
    viewBox: '0 0 800 520',
    role: 'img',
    'aria-label': `Live delivery map from ${order.restaurantName} to ${order.pincode}`,
  });

  // 1. Warm paper base map
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width: 800, height: 520, fill: '#F3ECE0' }));

  // 2. Neighborhood green parks & lake
  svg.appendChild(svgEl('rect', { x: 40, y: 34, width: 145, height: 64, rx: 10, fill: '#DFEAD8' }));
  svg.appendChild(svgEl('text', { x: 56, y: 70, fill: '#4E6B47', 'font-size': 11, 'font-weight': 600, text: 'Cubbon Grove Park' }));

  svg.appendChild(svgEl('rect', { x: 590, y: 36, width: 165, height: 60, rx: 12, fill: '#D7E6EB' }));
  svg.appendChild(svgEl('text', { x: 616, y: 70, fill: '#466A78', 'font-size': 11, 'font-weight': 600, text: 'Ulsoor Lakefront' }));

  svg.appendChild(svgEl('rect', { x: 284, y: 245, width: 102, height: 64, rx: 8, fill: '#DFEAD8' }));
  svg.appendChild(svgEl('text', { x: 296, y: 281, fill: '#4E6B47', 'font-size': 10, 'font-weight': 600, text: 'Botanical Sq.' }));

  svg.appendChild(svgEl('rect', { x: 584, y: 452, width: 170, height: 48, rx: 8, fill: '#DFEAD8' }));

  // 3. Subtle city blocks
  const blocks = [
    [40, 128, 66, 74], [140, 128, 100, 74], [280, 128, 110, 74], [430, 128, 110, 74], [580, 128, 92, 74],
    [40, 238, 66, 74], [140, 238, 100, 74], [430, 238, 110, 74], [580, 238, 92, 74],
    [40, 348, 66, 68], [140, 348, 100, 68], [280, 348, 110, 68], [430, 348, 110, 68], [580, 348, 92, 68],
  ];
  for (const [bx, by, bw, bh] of blocks) {
    svg.appendChild(svgEl('rect', { x: bx, y: by, width: bw, height: bh, rx: 4, fill: '#EAE0D0' }));
  }

  // 4. Arterial avenues & cross streets
  const avenuesY = [110, 220, 330, 430];
  const streetsX = [120, 260, 410, 560, 690];

  for (const y of avenuesY) {
    svg.appendChild(svgEl('line', { x1: 0, y1: y, x2: 800, y2: y, stroke: '#FFFFFF', 'stroke-width': 13 }));
    svg.appendChild(svgEl('line', { x1: 0, y1: y, x2: 800, y2: y, stroke: '#DDD2C0', 'stroke-width': 1 }));
  }
  for (const x of streetsX) {
    svg.appendChild(svgEl('line', { x1: x, y1: 0, x2: x, y2: 520, stroke: '#FFFFFF', 'stroke-width': 11 }));
    svg.appendChild(svgEl('line', { x1: x, y1: 0, x2: x, y2: 520, stroke: '#DDD2C0', 'stroke-width': 1 }));
  }

  // Street Labels
  const labels = [
    [24, 103, 'MG Road'],
    [24, 213, '100 Feet Road'],
    [24, 323, '12th Main Indiranagar'],
    [24, 423, 'Inner Ring Road'],
    [418, 28, 'CMH Ave'],
    [568, 28, '80ft Road'],
  ];
  for (const [lx, ly, text] of labels) {
    svg.appendChild(svgEl('text', { x: lx, y: ly, fill: '#8B7E6F', 'font-size': 10, 'font-weight': 600, text }));
  }

  // 5. Route polyline
  const routePts = (order.route || []).map((p) => `${p.x},${p.y}`).join(' ');
  if (routePts) {
    // Soft shadow road path
    svg.appendChild(
      svgEl('polyline', {
        points: routePts,
        fill: 'none',
        stroke: 'rgba(184, 74, 39, 0.22)',
        'stroke-width': 8,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );
    // Dashed planned route
    svg.appendChild(
      svgEl('polyline', {
        points: routePts,
        fill: 'none',
        stroke: '#B84A27',
        'stroke-width': 3.5,
        'stroke-dasharray': '8 7',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );
  }

  // 6. Kitchen Origin Pin
  const k = order.kitchenCoords;
  const kitchenGroup = svgEl('g', { transform: `translate(${k.x}, ${k.y})` });
  kitchenGroup.appendChild(svgEl('circle', { r: 16, fill: 'rgba(28, 25, 23, 0.14)' }));
  kitchenGroup.appendChild(svgEl('circle', { r: 11, fill: '#1C1917', stroke: '#FFFFFF', 'stroke-width': 2.5 }));
  kitchenGroup.appendChild(svgEl('text', { y: 4, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-size': 10, 'font-weight': 700, text: 'K' }));
  kitchenGroup.appendChild(
    svgEl('rect', { x: -58, y: -36, width: 116, height: 20, rx: 4, fill: '#1C1917' })
  );
  kitchenGroup.appendChild(
    svgEl('text', {
      y: -22,
      'text-anchor': 'middle',
      fill: '#FAF8F4',
      'font-size': 10,
      'font-weight': 600,
      text: order.restaurantName.slice(0, 18),
    })
  );
  svg.appendChild(kitchenGroup);

  // 7. Customer Destination Pin
  const d = order.destCoords;
  const destGroup = svgEl('g', { transform: `translate(${d.x}, ${d.y})` });
  destGroup.appendChild(svgEl('circle', { r: 16, fill: 'rgba(29, 111, 66, 0.18)' }));
  destGroup.appendChild(svgEl('circle', { r: 11, fill: '#1D6F42', stroke: '#FFFFFF', 'stroke-width': 2.5 }));
  destGroup.appendChild(svgEl('text', { y: 4, 'text-anchor': 'middle', fill: '#FFFFFF', 'font-size': 10, 'font-weight': 700, text: 'H' }));
  destGroup.appendChild(
    svgEl('rect', { x: -46, y: 16, width: 92, height: 20, rx: 4, fill: '#1D6F42' })
  );
  destGroup.appendChild(
    svgEl('text', {
      y: 30,
      'text-anchor': 'middle',
      fill: '#FFFFFF',
      'font-size': 10,
      'font-weight': 600,
      text: 'Your Doorstep',
    })
  );
  svg.appendChild(destGroup);

  // 8. Live Animated Scooter / Rider Marker
  const rp = order.riderPosition || k;
  const riderVisible = order.status === 'out_for_delivery' || order.status === 'delivered';
  const riderGroup = svgEl('g', {
    id: 'live-rider-marker',
    class: 'rider-marker-group',
    transform: `translate(${rp.x}, ${rp.y})`,
    opacity: riderVisible ? '1' : '0',
  });

  riderGroup.appendChild(svgEl('circle', { r: 22, fill: 'rgba(201, 122, 18, 0.24)' }));
  riderGroup.appendChild(svgEl('circle', { r: 14, fill: '#B84A27', stroke: '#FFFFFF', 'stroke-width': 2.5 }));
  // Directional scooter arrow icon
  const arrow = svgEl('g', {
    id: 'live-rider-arrow',
    transform: `rotate(${rp.angle || 0})`,
  });
  arrow.appendChild(
    svgEl('polygon', {
      points: '7,0 -5,-5 -2,0 -5,5',
      fill: '#FFFFFF',
    })
  );
  riderGroup.appendChild(arrow);
  svg.appendChild(riderGroup);

  return svg;
}

/**
 * Smoothly updates only the rider SVG coordinates, ETA readout, and route %
 * when WebSocket `rider:location_updated` frames arrive—no full DOM rebuild!
 */
export function patchLiveRiderPosition(payload) {
  const marker = document.getElementById('live-rider-marker');
  const arrow = document.getElementById('live-rider-arrow');
  const etaEl = document.getElementById('live-eta-value');
  const progEl = document.getElementById('map-progress-text');

  if (marker && payload.riderPosition) {
    marker.setAttribute('opacity', '1');
    marker.setAttribute(
      'transform',
      `translate(${payload.riderPosition.x}, ${payload.riderPosition.y})`
    );
  }
  if (arrow && payload.riderPosition) {
    arrow.setAttribute('transform', `rotate(${payload.riderPosition.angle || 0})`);
  }
  if (etaEl && typeof payload.etaMins === 'number') {
    etaEl.textContent = `${payload.etaMins} min`;
  }
  if (progEl && typeof payload.routeProgress === 'number') {
    progEl.textContent = `Route ${Math.round(payload.routeProgress * 100)}% complete`;
  }
}
