import { el, clear, formatINR, formatClock, dietMarkerEl, ORDER_STATUS_META, showToast } from '../dom.js';
import { api } from '../api.js';
import { state } from '../store.js';

const CUISINE_OPTIONS = [
  'North Indian',
  'South Indian',
  'Biryani',
  'Street Chaat',
  'Coastal',
  'Mughlai',
  'Regional Thali',
];

export function renderPartnerView(container, actions) {
  clear(container);

  // Gate 1: Must be signed in as a Restaurant Owner
  if (!state.user || state.user.role !== 'owner') {
    const page = el('div', { className: 'page-container' });
    page.appendChild(
      el(
        'div',
        { className: 'empty-state', style: 'max-width:640px;margin:2rem auto;' },
        el('p', { className: 'section-kicker', text: 'KhaanaX Partner Kitchen Portal' }),
        el('h1', { className: 'empty-state-title', text: 'Manage your Indian kitchen in real time' }),
        el('p', {
          className: 'empty-state-text',
          text: state.user
            ? `You are currently signed in as a diner (${state.user.email}). Sign out and create or sign into a Restaurant Owner account to manage menus and live order dispatch.`
            : 'Register a Restaurant Owner account to claim one of the curated local Indian kitchens or launch your own restaurant, update live dish availability, and dispatch orders straight to customer maps.',
        }),
        el(
          'div',
          { style: 'display:flex;justify-content:center;gap:0.75rem;flex-wrap:wrap;' },
          state.user
            ? el('button', {
                type: 'button',
                className: 'btn-primary',
                text: 'Sign Out & Switch to Owner',
                onClick: async () => {
                  await actions.logout();
                  actions.openAuth('register', 'owner');
                },
              })
            : [
                el('button', {
                  type: 'button',
                  className: 'btn-primary',
                  text: 'Register as Restaurant Owner',
                  onClick: () => actions.openAuth('register', 'owner'),
                }),
                el('button', {
                  type: 'button',
                  className: 'btn-secondary',
                  text: 'Owner Sign In',
                  onClick: () => actions.openAuth('login', 'owner'),
                }),
              ]
        )
      )
    );
    container.appendChild(page);
    return;
  }

  // Gate 2: Loading owner workspace
  if (state.owner.loading && state.owner.restaurants.length === 0) {
    const page = el('div', { className: 'page-container' });
    page.appendChild(
      el('div', { className: 'empty-state' }, el('p', { className: 'empty-state-text', text: 'Loading Partner Kitchen workspace...' }))
    );
    container.appendChild(page);
    return;
  }

  // Gate 3: Owner has no restaurant yet -> Claim a seeded kitchen or Launch a new one
  if (state.owner.restaurants.length === 0) {
    renderOwnerKitchenOnboarding(container, actions);
    return;
  }

  const activeKitchen =
    state.owner.restaurants.find((r) => r.id === state.owner.selectedRestaurantId) ||
    state.owner.restaurants[0];

  const workspace = el('div', { className: 'partner-workspace' });

  // LEFT SIDEBAR
  const sidebar = el('aside', { className: 'partner-sidebar', 'aria-label': 'Partner workspace navigation' });
  sidebar.appendChild(el('p', { className: 'section-kicker', text: 'Partner Kitchen' }));
  sidebar.appendChild(
    el('div', {
      style: 'font-family:var(--font-display);font-size:1.2rem;font-weight:600;margin-bottom:0.2rem;',
      text: activeKitchen.name,
    })
  );
  sidebar.appendChild(
    el('div', {
      className: 'form-hint',
      text: `${activeKitchen.cuisine} · ${activeKitchen.city_area}`,
    })
  );

  // Kitchen selector if owner manages more than one kitchen
  if (state.owner.restaurants.length > 1) {
    const select = el(
      'select',
      {
        className: 'form-select',
        style: 'margin-top:0.85rem;',
        'aria-label': 'Switch managed kitchen',
        onChange: (e) => actions.selectOwnerRestaurant(Number(e.target.value)),
      },
      state.owner.restaurants.map((r) =>
        el('option', { value: r.id, selected: r.id === activeKitchen.id, text: r.name })
      )
    );
    sidebar.appendChild(select);
  }

  const activeCount = state.owner.orders.filter((o) =>
    ['placed', 'accepted', 'preparing', 'out_for_delivery'].includes(o.status)
  ).length;

  const nav = el(
    'nav',
    { className: 'sidebar-nav' },
    el(
      'button',
      {
        type: 'button',
        className: `sidebar-btn ${state.owner.tab === 'orders' ? 'is-active' : ''}`,
        onClick: () => {
          state.owner.tab = 'orders';
          actions.rerender();
        },
      },
      el('span', { text: 'Live Orders' }),
      el('span', { className: 'mono', text: String(activeCount) })
    ),
    el(
      'button',
      {
        type: 'button',
        className: `sidebar-btn ${state.owner.tab === 'menu' ? 'is-active' : ''}`,
        onClick: () => {
          state.owner.tab = 'menu';
          actions.rerender();
        },
      },
      el('span', { text: 'Menu Manager' }),
      el('span', { className: 'mono', text: String(state.owner.menu.length) })
    ),
    el(
      'button',
      {
        type: 'button',
        className: `sidebar-btn ${state.owner.tab === 'profile' ? 'is-active' : ''}`,
        onClick: () => {
          state.owner.tab = 'profile';
          actions.rerender();
        },
      },
      el('span', { text: 'Kitchen Profile' }),
      el('span', {
        style: `font-size:0.75rem;color:${activeKitchen.is_open ? 'var(--veg)' : 'var(--nonveg)'};`,
        text: activeKitchen.is_open ? 'Open' : 'Closed',
      })
    )
  );
  sidebar.appendChild(nav);

  // Quick claim/add another kitchen link
  sidebar.appendChild(
    el(
      'div',
      { style: 'margin-top:1.25rem;padding-top:1rem;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:0.5rem;' },
      el('button', {
        type: 'button',
        className: 'btn-secondary btn-sm',
        style: 'width:100%;',
        text: 'Add / Claim Kitchen',
        onClick: () => openNewKitchenModal(actions),
      }),
      el('button', {
        type: 'button',
        className: 'btn-ghost btn-sm',
        style: 'width:100%;',
        text: 'View Public Storefront',
        onClick: () => actions.navigate(`#restaurant/${activeKitchen.id}`),
      })
    )
  );

  // MAIN WORKSPACE CONTENT
  const main = el('div', { style: 'min-width:0;' });

  const breadcrumbText =
    state.owner.tab === 'orders'
      ? `Partner Kitchen / ${activeKitchen.name} / Live Orders`
      : state.owner.tab === 'menu'
        ? `Partner Kitchen / ${activeKitchen.name} / Menu Manager`
        : `Partner Kitchen / ${activeKitchen.name} / Kitchen Profile`;

  main.appendChild(
    el(
      'div',
      { className: 'partner-header' },
      el(
        'div',
        {},
        el('div', { className: 'form-hint', text: breadcrumbText }),
        el('h1', {
          className: 'section-title',
          style: 'font-size:1.75rem;margin-top:0.2rem;',
          text:
            state.owner.tab === 'orders'
              ? 'Live Order Queue'
              : state.owner.tab === 'menu'
                ? 'Menu & Stock Manager'
                : 'Kitchen Settings',
        })
      ),
      state.owner.tab === 'menu'
        ? el('button', {
            type: 'button',
            className: 'btn-primary',
            text: '+ Add New Dish',
            onClick: () => openDishModal(activeKitchen.id, null, actions),
          })
        : el('button', {
            type: 'button',
            className: 'btn-secondary',
            text: 'Refresh Queue',
            onClick: () => actions.loadOwnerWorkspace(),
          })
    )
  );

  // KPI Strip (Tabular Numerals)
  const completedOrders = state.owner.orders.filter((o) => o.status === 'delivered');
  const revenueInr = state.owner.orders
    .filter((o) => o.status !== 'declined')
    .reduce((sum, o) => sum + Number(o.totalInr || 0), 0);
  const inStockCount = state.owner.menu.filter((m) => m.is_available).length;

  main.appendChild(
    el(
      'div',
      { className: 'kpi-strip' },
      el('div', { className: 'kpi-cell' }, el('p', { className: 'kpi-label', text: 'Active Orders' }), el('p', { className: 'kpi-value', text: String(activeCount) })),
      el('div', { className: 'kpi-cell' }, el('p', { className: 'kpi-label', text: 'Delivered Orders' }), el('p', { className: 'kpi-value', text: String(completedOrders.length) })),
      el('div', { className: 'kpi-cell' }, el('p', { className: 'kpi-label', text: 'Gross Order Value' }), el('p', { className: 'kpi-value', text: formatINR(revenueInr) })),
      el('div', { className: 'kpi-cell' }, el('p', { className: 'kpi-label', text: 'Dishes In Stock' }), el('p', { className: 'kpi-value', text: `${inStockCount}/${state.owner.menu.length}` }))
    )
  );

  if (state.owner.tab === 'orders') {
    renderOwnerOrdersTab(main, activeKitchen, actions);
  } else if (state.owner.tab === 'menu') {
    renderOwnerMenuTab(main, activeKitchen, actions);
  } else {
    renderOwnerProfileTab(main, activeKitchen, actions);
  }

  workspace.appendChild(sidebar);
  workspace.appendChild(main);
  container.appendChild(workspace);
}

function renderOwnerOrdersTab(host, kitchen, actions) {
  const filters = [
    { id: 'active', label: 'Active Queue' },
    { id: 'completed', label: 'Completed / Declined' },
    { id: 'all', label: 'All Orders' },
  ];

  host.appendChild(
    el(
      'div',
      { style: 'margin-bottom:1.25rem;display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;' },
      el(
        'div',
        { className: 'segmented-bar' },
        filters.map((f) =>
          el('button', {
            type: 'button',
            className: `seg-btn ${state.owner.orderFilter === f.id ? 'is-active' : ''}`,
            text: f.label,
            onClick: () => {
              state.owner.orderFilter = f.id;
              actions.rerender();
            },
          })
        )
      ),
      el('span', {
        className: 'form-hint',
        text: 'Status updates broadcast instantly to customer live maps.',
      })
    )
  );

  const filtered = state.owner.orders.filter((o) => {
    if (state.owner.orderFilter === 'active') {
      return ['placed', 'accepted', 'preparing', 'out_for_delivery'].includes(o.status);
    }
    if (state.owner.orderFilter === 'completed') {
      return o.status === 'delivered' || o.status === 'declined';
    }
    return true;
  });

  if (filtered.length === 0) {
    host.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h2', { className: 'empty-state-title', text: 'No orders in this queue yet' }),
        el('p', {
          className: 'empty-state-text',
          text: `Place a test order from ${kitchen.name} on the storefront to see live tickets arrive here via WebSockets.`,
        }),
        el('button', {
          type: 'button',
          className: 'btn-primary',
          text: `Open ${kitchen.name} Menu`,
          onClick: () => actions.navigate(`#restaurant/${kitchen.id}`),
        })
      )
    );
    return;
  }

  for (const order of filtered) {
    const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.placed;
    const actionButtons = [];

    if (order.status === 'placed') {
      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn-primary btn-sm',
          text: 'Accept Order',
          onClick: () => handleStatusUpdate(order.id, 'accepted', actions),
        }),
        el('button', {
          type: 'button',
          className: 'btn-danger btn-sm',
          text: 'Decline',
          onClick: () => handleStatusUpdate(order.id, 'declined', actions),
        })
      );
    } else if (order.status === 'accepted') {
      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn-primary btn-sm',
          text: 'Start Preparing',
          onClick: () => handleStatusUpdate(order.id, 'preparing', actions),
        })
      );
    } else if (order.status === 'preparing') {
      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn-primary btn-sm',
          text: 'Dispatch Rider (Live Map)',
          onClick: () => handleStatusUpdate(order.id, 'out_for_delivery', actions),
        })
      );
    } else if (order.status === 'out_for_delivery') {
      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          text: 'Mark Delivered',
          onClick: () => handleStatusUpdate(order.id, 'delivered', actions),
        })
      );
    }

    actionButtons.push(
      el('button', {
        type: 'button',
        className: 'btn-ghost btn-sm',
        text: 'Open Live Map',
        onClick: () => actions.navigate(`#track/${order.orderCode}`),
      })
    );

    const itemsSummary = order.items.map((it) => `${it.quantity}× ${it.item_name}`).join(' · ');

    host.appendChild(
      el(
        'article',
        { className: 'order-ticket' },
        el(
          'div',
          { className: 'order-ticket-top' },
          el(
            'div',
            { style: 'display:flex;align-items:center;gap:0.75rem;flex-wrap:wrap;' },
            el('strong', { className: 'mono', text: order.orderCode }),
            el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
            el('span', { className: `status-text is-${order.status}`, text: meta.label }),
            el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
            el('span', { className: 'mono form-hint', text: formatClock(order.createdAt) })
          ),
          el(
            'div',
            { style: 'display:flex;align-items:center;gap:0.75rem;' },
            el('span', { className: 'form-hint', text: order.payment.maskedDetail }),
            el('strong', { className: 'mono', text: formatINR(order.totalInr) })
          )
        ),
        el(
          'div',
          { className: 'order-ticket-body' },
          el(
            'div',
            { style: 'display:flex;flex-direction:column;gap:0.35rem;' },
            el('div', { style: 'font-weight:600;font-size:0.95rem;', text: itemsSummary }),
            el('div', {
              className: 'form-hint',
              text: `Customer: ${order.customerName} (${order.customerPhone}) · ${order.deliveryAddress}, ${order.pincode}`,
            }),
            order.instructions
              ? el('div', {
                  className: 'form-hint',
                  style: 'color:var(--primary);',
                  text: `Note: ${order.instructions}`,
                })
              : null,
            order.riderName
              ? el('div', {
                  className: 'form-hint',
                  text: `Rider: ${order.riderName} (${order.riderPhone}) · ETA ${order.etaMins} min`,
                })
              : null
          ),
          el('div', { style: 'display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;' }, actionButtons)
        )
      )
    );
  }
}

async function handleStatusUpdate(orderId, status, actions) {
  try {
    const data = await api.updateOrderStatus(orderId, status);
    const idx = state.owner.orders.findIndex((o) => o.id === orderId);
    if (idx !== -1) state.owner.orders[idx] = data.order;
    showToast(`Order ${data.order.orderCode} updated to ${ORDER_STATUS_META[status]?.label || status}.`);
    actions.rerender();
  } catch (err) {
    showToast(err.message || 'Could not update order status.', 'error');
  }
}

function renderOwnerMenuTab(host, kitchen, actions) {
  if (state.owner.menu.length === 0) {
    host.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h2', { className: 'empty-state-title', text: 'Your menu is empty' }),
        el('p', { className: 'empty-state-text', text: 'Add your first Indian dish with pricing, spice level, and dietary markers.' }),
        el('button', {
          type: 'button',
          className: 'btn-primary',
          text: '+ Add First Dish',
          onClick: () => openDishModal(kitchen.id, null, actions),
        })
      )
    );
    return;
  }

  const tbody = el('tbody');
  for (const item of state.owner.menu) {
    tbody.appendChild(
      el(
        'tr',
        {},
        el(
          'td',
          {},
          el('div', { style: 'font-weight:600;', text: item.name }),
          el('div', { className: 'form-hint', text: item.description })
        ),
        el('td', { text: item.category }),
        el(
          'td',
          {},
          dietMarkerEl(Boolean(item.is_veg)),
          el('div', { className: 'form-hint', text: `${item.spice_level} Spice` })
        ),
        el('td', { className: 'is-num', text: formatINR(item.price_inr) }),
        el(
          'td',
          {},
          el('button', {
            type: 'button',
            className: item.is_available ? 'btn-secondary btn-sm' : 'btn-danger btn-sm',
            text: item.is_available ? 'In Stock' : 'Sold Out',
            onClick: async () => {
              try {
                const res = await api.toggleMenuItemAvailability(item.id, !item.is_available);
                const idx = state.owner.menu.findIndex((m) => m.id === item.id);
                if (idx !== -1) state.owner.menu[idx] = res.item;
                showToast(`${item.name} marked ${res.item.is_available ? 'In Stock' : 'Sold Out'}.`);
                actions.rerender();
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          })
        ),
        el(
          'td',
          { style: 'white-space:nowrap;' },
          el(
            'div',
            { style: 'display:flex;gap:0.4rem;' },
            el('button', {
              type: 'button',
              className: 'btn-ghost btn-sm',
              text: 'Edit',
              onClick: () => openDishModal(kitchen.id, item, actions),
            }),
            el('button', {
              type: 'button',
              className: 'btn-danger btn-sm',
              text: 'Delete',
              onClick: async () => {
                try {
                  await api.deleteMenuItem(item.id);
                  state.owner.menu = state.owner.menu.filter((m) => m.id !== item.id);
                  showToast(`${item.name} removed from menu.`);
                  actions.rerender();
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            })
          )
        )
      )
    );
  }

  host.appendChild(
    el(
      'div',
      { className: 'data-table-wrap' },
      el(
        'table',
        { className: 'data-table' },
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            el('th', { text: 'Dish' }),
            el('th', { text: 'Category' }),
            el('th', { text: 'Dietary' }),
            el('th', { className: 'is-num', text: 'Price' }),
            el('th', { text: 'Availability' }),
            el('th', { text: 'Actions' })
          )
        ),
        tbody
      )
    )
  );
}

function renderOwnerProfileTab(host, kitchen, actions) {
  const values = {
    name: kitchen.name,
    cuisine: kitchen.cuisine,
    cityArea: kitchen.city_area,
    description: kitchen.description,
    prepTimeMins: kitchen.prep_time_mins,
    costForTwo: kitchen.cost_for_two,
    isPureVeg: Boolean(kitchen.is_pure_veg),
    isOpen: Boolean(kitchen.is_open),
  };

  const form = el(
    'form',
    {
      className: 'panel-surface',
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          const res = await api.updateRestaurant(kitchen.id, values);
          const idx = state.owner.restaurants.findIndex((r) => r.id === kitchen.id);
          if (idx !== -1) state.owner.restaurants[idx] = res.restaurant;
          showToast('Kitchen profile updated.');
          actions.refreshRestaurants();
          actions.rerender();
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    },
    el(
      'div',
      { className: 'form-grid' },
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', text: 'Kitchen Name' }),
        el('input', {
          type: 'text',
          className: 'form-input',
          required: true,
          value: values.name,
          onInput: (e) => (values.name = e.target.value),
        })
      ),
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', text: 'Primary Cuisine' }),
        el(
          'select',
          {
            className: 'form-select',
            onChange: (e) => (values.cuisine = e.target.value),
          },
          CUISINE_OPTIONS.map((c) => el('option', { value: c, selected: c === values.cuisine, text: c }))
        )
      ),
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', text: 'Neighborhood / Area' }),
        el('input', {
          type: 'text',
          className: 'form-input',
          required: true,
          value: values.cityArea,
          onInput: (e) => (values.cityArea = e.target.value),
        })
      ),
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', text: 'Prep Time (mins)' }),
        el('input', {
          type: 'number',
          className: 'form-input mono',
          min: 10,
          max: 90,
          value: values.prepTimeMins,
          onInput: (e) => (values.prepTimeMins = Number(e.target.value)),
        })
      ),
      el(
        'div',
        { className: 'form-field is-full' },
        el('label', { className: 'form-label', text: 'Kitchen Description' }),
        el('textarea', {
          className: 'form-textarea',
          value: values.description,
          onInput: (e) => (values.description = e.target.value),
        })
      ),
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', text: 'Average Cost for Two (₹)' }),
        el('input', {
          type: 'number',
          className: 'form-input mono',
          min: 100,
          max: 5000,
          value: values.costForTwo,
          onInput: (e) => (values.costForTwo = Number(e.target.value)),
        })
      ),
      el(
        'div',
        { className: 'form-field', style: 'justify-content:center;gap:0.65rem;' },
        el(
          'label',
          { className: 'veg-toggle' },
          el('input', {
            type: 'checkbox',
            checked: values.isOpen,
            onChange: (e) => (values.isOpen = e.target.checked),
          }),
          el('span', { text: 'Accepting Live Orders (Kitchen Open)' })
        ),
        el(
          'label',
          { className: 'veg-toggle' },
          el('input', {
            type: 'checkbox',
            checked: values.isPureVeg,
            onChange: (e) => (values.isPureVeg = e.target.checked),
          }),
          el('span', { text: '100% Pure Vegetarian Kitchen' })
        )
      )
    ),
    el(
      'div',
      { style: 'margin-top:1rem;' },
      el('button', { type: 'submit', className: 'btn-primary', text: 'Save Kitchen Settings' })
    )
  );

  host.appendChild(form);
}

function renderOwnerKitchenOnboarding(container, actions) {
  const page = el('div', { className: 'page-container' });
  page.appendChild(
    el(
      'div',
      { className: 'section-header' },
      el(
        'div',
        {},
        el('p', { className: 'section-kicker', text: 'Partner Kitchen Setup' }),
        el('h1', { className: 'section-title', text: 'Claim or launch your Indian restaurant' })
      )
    )
  );

  const grid = el('div', { className: 'form-grid', style: 'gap:2rem;align-items:start;' });

  // Option A: Claim an unclaimed seeded Indian restaurant
  const claimPanel = el('section', { className: 'panel-surface' });
  claimPanel.appendChild(
    el('h2', { style: 'font-family:var(--font-display);font-size:1.3rem;margin:0 0 0.5rem;', text: 'Claim an existing kitchen' })
  );
  claimPanel.appendChild(
    el('p', {
      className: 'form-hint',
      style: 'margin-bottom:1.1rem;',
      text: 'Take immediate ownership of a seeded local kitchen with a pre-built regional menu.',
    })
  );

  if (state.owner.unclaimed.length === 0) {
    claimPanel.appendChild(el('p', { className: 'form-hint', text: 'All pre-seeded kitchens have been claimed. Launch a new kitchen on the right.' }));
  } else {
    for (const r of state.owner.unclaimed) {
      claimPanel.appendChild(
        el(
          'div',
          { className: 'cart-item-row' },
          el(
            'div',
            {},
            el('div', { style: 'font-weight:600;', text: r.name }),
            el('div', { className: 'form-hint', text: `${r.cuisine} · ${r.city_area}` })
          ),
          el('button', {
            type: 'button',
            className: 'btn-primary btn-sm',
            text: 'Claim Kitchen',
            onClick: async () => {
              try {
                await api.claimRestaurant(r.id);
                showToast(`You now manage ${r.name}.`);
                await actions.loadOwnerWorkspace();
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          })
        )
      );
    }
  }

  // Option B: Launch brand-new kitchen
  const newValues = {
    name: '',
    cuisine: 'North Indian',
    cityArea: '',
    description: '',
    prepTimeMins: 28,
    costForTwo: 650,
    isPureVeg: false,
  };

  const createForm = el(
    'form',
    {
      className: 'panel-surface',
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          await api.createRestaurant(newValues);
          showToast(`${newValues.name} is now live on KhaanaX.`);
          await actions.refreshRestaurants();
          await actions.loadOwnerWorkspace();
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    },
    el('h2', { style: 'font-family:var(--font-display);font-size:1.3rem;margin:0 0 0.85rem;', text: 'Launch a new kitchen' }),
    el(
      'div',
      { className: 'form-field' },
      el('label', { className: 'form-label', text: 'Restaurant Name' }),
      el('input', {
        type: 'text',
        className: 'form-input',
        required: true,
        placeholder: 'Deccan Spice Kitchen',
        onInput: (e) => (newValues.name = e.target.value),
      })
    ),
    el(
      'div',
      { className: 'form-field' },
      el('label', { className: 'form-label', text: 'Regional Cuisine' }),
      el(
        'select',
        { className: 'form-select', onChange: (e) => (newValues.cuisine = e.target.value) },
        CUISINE_OPTIONS.map((c) => el('option', { value: c, text: c }))
      )
    ),
    el(
      'div',
      { className: 'form-field' },
      el('label', { className: 'form-label', text: 'Neighborhood / Area' }),
      el('input', {
        type: 'text',
        className: 'form-input',
        required: true,
        placeholder: 'Koramangala 4th Block',
        onInput: (e) => (newValues.cityArea = e.target.value),
      })
    ),
    el(
      'div',
      { className: 'form-field' },
      el('label', { className: 'form-label', text: 'Description' }),
      el('textarea', {
        className: 'form-textarea',
        placeholder: 'Slow-cooked regional specialties prepared with roasted whole spices.',
        onInput: (e) => (newValues.description = e.target.value),
      })
    ),
    el(
      'label',
      { className: 'veg-toggle', style: 'margin-bottom:1rem;' },
      el('input', { type: 'checkbox', onChange: (e) => (newValues.isPureVeg = e.target.checked) }),
      el('span', { text: 'Pure Veg Kitchen' })
    ),
    el('button', { type: 'submit', className: 'btn-primary', style: 'width:100%;', text: 'Create & Open Kitchen' })
  );

  grid.appendChild(claimPanel);
  grid.appendChild(createForm);
  page.appendChild(grid);
  container.appendChild(page);
}

function openDishModal(restaurantId, existingDish, actions) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;

  const isEdit = Boolean(existingDish);
  const values = {
    name: existingDish?.name || '',
    category: existingDish?.category || 'Signature Curries',
    priceInr: existingDish?.price_inr || 280,
    description: existingDish?.description || '',
    isVeg: existingDish ? Boolean(existingDish.is_veg) : true,
    spiceLevel: existingDish?.spice_level || 'Medium',
    isBestseller: existingDish ? Boolean(existingDish.is_bestseller) : false,
    isAvailable: existingDish ? Boolean(existingDish.is_available) : true,
  };

  let errorMsg = '';

  function close() {
    clear(modalRoot);
    modalRoot.hidden = true;
  }

  function render() {
    clear(modalRoot);
    modalRoot.hidden = false;

    const dialog = el(
      'div',
      { className: 'modal-dialog is-compact', role: 'dialog', 'aria-modal': 'true' },
      el(
        'div',
        { className: 'modal-header' },
        el('h2', { className: 'modal-title', text: isEdit ? 'Edit Menu Dish' : 'Add New Dish' }),
        el('button', { type: 'button', className: 'btn-ghost btn-sm', text: 'Cancel', onClick: close })
      ),
      el(
        'form',
        {
          className: 'modal-body',
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              if (isEdit) {
                const res = await api.updateMenuItem(existingDish.id, values);
                const idx = state.owner.menu.findIndex((m) => m.id === existingDish.id);
                if (idx !== -1) state.owner.menu[idx] = res.item;
                showToast(`${values.name} updated.`);
              } else {
                const res = await api.createMenuItem(restaurantId, values);
                state.owner.menu.unshift(res.item);
                showToast(`${values.name} added to live menu.`);
              }
              close();
              actions.rerender();
            } catch (err) {
              errorMsg = err.message;
              render();
            }
          },
        },
        errorMsg ? el('div', { className: 'form-error', text: errorMsg }) : null,
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', text: 'Dish Name' }),
          el('input', {
            type: 'text',
            className: 'form-input',
            required: true,
            placeholder: 'Awadhi Paneer Korma',
            value: values.name,
            onInput: (e) => (values.name = e.target.value),
          })
        ),
        el(
          'div',
          { className: 'form-grid' },
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', text: 'Category' }),
            el('input', {
              type: 'text',
              className: 'form-input',
              required: true,
              value: values.category,
              onInput: (e) => (values.category = e.target.value),
            })
          ),
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', text: 'Price (₹)' }),
            el('input', {
              type: 'number',
              className: 'form-input mono',
              required: true,
              min: 20,
              max: 5000,
              value: values.priceInr,
              onInput: (e) => (values.priceInr = Number(e.target.value)),
            })
          )
        ),
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', text: 'Spice Level' }),
          el(
            'select',
            { className: 'form-select', onChange: (e) => (values.spiceLevel = e.target.value) },
            ['Mild', 'Medium', 'Fiery'].map((s) => el('option', { value: s, selected: s === values.spiceLevel, text: s }))
          )
        ),
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', text: 'Description' }),
          el('textarea', {
            className: 'form-textarea',
            placeholder: 'Key spices, cooking method, and accompaniments...',
            value: values.description,
            onInput: (e) => (values.description = e.target.value),
          })
        ),
        el(
          'div',
          { style: 'display:flex;gap:1.25rem;margin-bottom:1.25rem;flex-wrap:wrap;' },
          el(
            'label',
            { className: 'veg-toggle' },
            el('input', { type: 'checkbox', checked: values.isVeg, onChange: (e) => (values.isVeg = e.target.checked) }),
            el('span', { text: 'Vegetarian' })
          ),
          el(
            'label',
            { className: 'veg-toggle' },
            el('input', { type: 'checkbox', checked: values.isBestseller, onChange: (e) => (values.isBestseller = e.target.checked) }),
            el('span', { text: 'House Favorite' })
          )
        ),
        el('button', {
          type: 'submit',
          className: 'btn-primary',
          style: 'width:100%;',
          text: isEdit ? 'Save Changes' : 'Add Dish to Menu',
        })
      )
    );

    modalRoot.appendChild(dialog);
  }

  render();
}

function openNewKitchenModal(actions) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;
  clear(modalRoot);
  modalRoot.hidden = false;

  const vals = { name: '', cuisine: 'North Indian', cityArea: '', description: '', isPureVeg: false };

  function close() {
    clear(modalRoot);
    modalRoot.hidden = true;
  }

  const body = el('div', { className: 'modal-body' });

  if (state.owner.unclaimed.length > 0) {
    body.appendChild(el('h3', { style: 'font-family:var(--font-display);font-size:1.05rem;margin:0 0 0.6rem;', text: 'Claim an unclaimed kitchen' }));
    for (const r of state.owner.unclaimed) {
      body.appendChild(
        el(
          'div',
          { className: 'cart-item-row' },
          el('span', { text: `${r.name} (${r.cuisine})` }),
          el('button', {
            type: 'button',
            className: 'btn-secondary btn-sm',
            text: 'Claim',
            onClick: async () => {
              try {
                await api.claimRestaurant(r.id);
                close();
                showToast(`Claimed ${r.name}.`);
                await actions.loadOwnerWorkspace();
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          })
        )
      );
    }
    body.appendChild(el('hr', { style: 'border:none;border-top:1px solid var(--border);margin:1.25rem 0;' }));
  }

  body.appendChild(el('h3', { style: 'font-family:var(--font-display);font-size:1.05rem;margin:0 0 0.75rem;', text: 'Or launch a new kitchen' }));
  body.appendChild(
    el(
      'form',
      {
        onSubmit: async (e) => {
          e.preventDefault();
          try {
            await api.createRestaurant(vals);
            close();
            showToast(`${vals.name} created.`);
            await actions.refreshRestaurants();
            await actions.loadOwnerWorkspace();
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      },
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', text: 'Kitchen Name' }),
        el('input', { type: 'text', className: 'form-input', required: true, onInput: (e) => (vals.name = e.target.value) })
      ),
      el(
        'div',
        { className: 'form-grid' },
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', text: 'Cuisine' }),
          el(
            'select',
            { className: 'form-select', onChange: (e) => (vals.cuisine = e.target.value) },
            CUISINE_OPTIONS.map((c) => el('option', { value: c, text: c }))
          )
        ),
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', text: 'Neighborhood' }),
          el('input', { type: 'text', className: 'form-input', required: true, onInput: (e) => (vals.cityArea = e.target.value) })
        )
      ),
      el('button', { type: 'submit', className: 'btn-primary', style: 'width:100%;', text: 'Create Kitchen' })
    )
  );

  modalRoot.appendChild(
    el(
      'div',
      { className: 'modal-dialog is-compact', role: 'dialog', 'aria-modal': 'true' },
      el(
        'div',
        { className: 'modal-header' },
        el('h2', { className: 'modal-title', text: 'Add or Claim Kitchen' }),
        el('button', { type: 'button', className: 'btn-ghost btn-sm', text: 'Close', onClick: close })
      ),
      body
    )
  );
}
