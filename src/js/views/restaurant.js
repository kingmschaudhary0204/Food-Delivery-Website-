import { el, clear, safeImage, formatINR, dietMarkerEl } from '../dom.js';
import { state, getItemQtyInCart, getCartTotals } from '../store.js';

export function renderRestaurantView(container, actions) {
  clear(container);
  const page = el('div', { className: 'page-container' });

  page.appendChild(
    el('button', {
      type: 'button',
      className: 'back-link',
      text: '← Back to all kitchens',
      onClick: () => actions.navigate('#home'),
    })
  );

  if (state.loadingRestaurantDetail) {
    page.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('p', { className: 'empty-state-text', text: 'Loading kitchen menu...' })
      )
    );
    container.appendChild(page);
    return;
  }

  const r = state.currentRestaurant;
  if (!r) {
    page.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h2', { className: 'empty-state-title', text: 'Kitchen not found' }),
        el('p', { className: 'empty-state-text', text: 'This restaurant could not be loaded.' }),
        el('button', {
          type: 'button',
          className: 'btn-primary',
          text: 'Return to Kitchens',
          onClick: () => actions.navigate('#home'),
        })
      )
    );
    container.appendChild(page);
    return;
  }

  // Restaurant Hero Banner
  const hero = el(
    'section',
    { className: 'restaurant-hero' },
    el(
      'div',
      { className: 'restaurant-hero-info' },
      el(
        'div',
        { className: 'card-kicker' },
        el('span', { text: r.cuisine }),
        el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
        el('span', { text: r.city_area }),
        r.is_pure_veg
          ? [
              el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
              el('span', { style: 'color:var(--veg);font-weight:600;', text: 'Pure Veg Kitchen' }),
            ]
          : null
      ),
      el('h1', { className: 'section-title', text: r.name }),
      el('p', { className: 'hero-subtitle', text: r.description }),
      el(
        'div',
        { className: 'meta-line', style: 'border-top:none;padding-top:0.25rem;' },
        el('span', { className: 'card-rating', text: `${Number(r.rating).toFixed(1)} ★` }),
        el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
        el('span', { className: 'tabular-sans', text: `${r.prep_time_mins}–${r.prep_time_mins + 8} mins delivery` }),
        el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
        el('span', { className: 'tabular-sans', text: `${formatINR(r.cost_for_two)} for two` }),
        el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
        el('span', {
          style: `font-weight:600;color:${r.is_open ? 'var(--veg)' : 'var(--nonveg)'};`,
          text: r.is_open ? 'Open for Orders' : 'Closed Right Now',
        })
      )
    ),
    el(
      'div',
      { className: 'restaurant-hero-photo' },
      safeImage(r.hero_image, r.name, r.name)
    )
  );

  page.appendChild(hero);

  // Menu + Sticky Bag Summary Layout
  const menuLayout = el('div', { className: 'menu-layout' });
  const menuCol = el('div', {});

  const searchInput = el('input', {
    type: 'search',
    className: 'menu-search',
    placeholder: `Search dishes inside ${r.name}...`,
    value: state.menuSearch,
    'aria-label': 'Search dishes in this menu',
    onInput: (e) => {
      state.menuSearch = e.target.value;
      renderMenuCategories(categoriesHost, r, actions);
    },
  });

  const vegToggle = el(
    'label',
    { className: 'veg-toggle' },
    el('input', {
      type: 'checkbox',
      checked: state.menuVegOnly,
      onChange: (e) => {
        state.menuVegOnly = e.target.checked;
        renderMenuCategories(categoriesHost, r, actions);
      },
    }),
    el('span', { text: 'Veg Dishes Only' })
  );

  menuCol.appendChild(el('div', { className: 'menu-controls' }, searchInput, vegToggle));

  const categoriesHost = el('div', {});
  renderMenuCategories(categoriesHost, r, actions);
  menuCol.appendChild(categoriesHost);

  // Sticky Side Summary Panel
  const summaryPanel = renderSideBagPanel(r, actions);

  menuLayout.appendChild(menuCol);
  menuLayout.appendChild(summaryPanel);
  page.appendChild(menuLayout);
  container.appendChild(page);
}

function renderMenuCategories(host, restaurant, actions) {
  clear(host);
  const query = state.menuSearch.trim().toLowerCase();
  const filtered = state.currentMenu.filter((item) => {
    if (state.menuVegOnly && !item.is_veg) return false;
    if (query) {
      const matchName = item.name.toLowerCase().includes(query);
      const matchDesc = item.description.toLowerCase().includes(query);
      const matchCat = item.category.toLowerCase().includes(query);
      if (!matchName && !matchDesc && !matchCat) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    host.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', { className: 'empty-state-title', text: 'No matching dishes' }),
        el('p', { className: 'empty-state-text', text: 'Adjust your search or dietary toggle to view the full menu.' }),
        el('button', {
          type: 'button',
          className: 'btn-secondary',
          text: 'Show Full Menu',
          onClick: () => {
            state.menuSearch = '';
            state.menuVegOnly = false;
            actions.rerender();
          },
        })
      )
    );
    return;
  }

  // Group by category
  const grouped = new Map();
  for (const item of filtered) {
    if (!grouped.has(item.category)) grouped.set(item.category, []);
    grouped.get(item.category).push(item);
  }

  for (const [category, dishes] of grouped.entries()) {
    const section = el('section', { className: 'menu-category' });
    section.appendChild(el('h2', { className: 'menu-category-title', text: `${category} (${dishes.length})` }));

    const list = el('div', { className: 'dish-list' });
    for (const dish of dishes) {
      const inCartSameKitchen = state.cart.restaurantId === restaurant.id;
      const qty = inCartSameKitchen ? getItemQtyInCart(dish.id) : 0;
      const unavailable = !dish.is_available || !restaurant.is_open;

      let actionControl;
      if (!dish.is_available) {
        actionControl = el('span', {
          className: 'form-hint',
          style: 'font-weight:600;',
          text: 'Sold Out',
        });
      } else if (!restaurant.is_open) {
        actionControl = el('span', { className: 'form-hint', text: 'Closed' });
      } else if (qty > 0) {
        actionControl = el(
          'div',
          { className: 'qty-stepper', 'aria-label': `Quantity for ${dish.name}` },
          el('button', {
            type: 'button',
            className: 'qty-btn',
            'aria-label': `Decrease ${dish.name}`,
            text: '−',
            onClick: () => actions.updateCart(dish.id, -1),
          }),
          el('span', { className: 'qty-val', text: String(qty) }),
          el('button', {
            type: 'button',
            className: 'qty-btn',
            'aria-label': `Increase ${dish.name}`,
            text: '+',
            onClick: () => actions.updateCart(dish.id, 1),
          })
        );
      } else {
        actionControl = el('button', {
          type: 'button',
          className: 'btn-secondary btn-sm',
          text: 'Add +',
          onClick: () => actions.addToCart(restaurant, dish),
        });
      }

      const row = el(
        'article',
        { className: `dish-row ${unavailable ? 'is-unavailable' : ''}` },
        el(
          'div',
          { className: 'dish-info' },
          el(
            'div',
            { className: 'card-kicker' },
            dietMarkerEl(Boolean(dish.is_veg)),
            el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
            el('span', { text: `${dish.spice_level} Spice` }),
            dish.is_bestseller
              ? [
                  el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
                  el('span', { style: 'color:var(--saffron);font-weight:600;', text: 'House Favorite' }),
                ]
              : null
          ),
          el('h3', { className: 'dish-name', text: dish.name }),
          el('p', { className: 'dish-desc', text: dish.description }),
          el('div', { className: 'dish-price', text: formatINR(dish.price_inr) })
        ),
        el('div', { className: 'dish-actions' }, actionControl)
      );

      list.appendChild(row);
    }

    section.appendChild(list);
    host.appendChild(section);
  }
}

function renderSideBagPanel(restaurant, actions) {
  const totals = getCartTotals();
  const panel = el('aside', { className: 'sticky-summary-panel', 'aria-label': 'Bag summary' });

  panel.appendChild(
    el('h3', {
      className: 'card-title',
      style: 'margin-bottom:0.35rem;',
      text: 'Your Food Bag',
    })
  );

  if (state.cart.items.length === 0) {
    panel.appendChild(
      el('p', {
        className: 'form-hint',
        style: 'margin-top:0.5rem;',
        text: `Add dishes from ${restaurant.name} to start your order. Free delivery unlocks at ₹499.`,
      })
    );
    return panel;
  }

  panel.appendChild(
    el('p', {
      className: 'form-hint',
      style: 'margin-bottom:1rem;',
      text: `Ordering from ${state.cart.restaurantName}`,
    })
  );

  const itemsWrap = el('div', { style: 'margin-bottom:1rem;' });
  for (const item of state.cart.items) {
    itemsWrap.appendChild(
      el(
        'div',
        { className: 'cart-item-row' },
        el(
          'div',
          { style: 'min-width:0;' },
          el('div', { style: 'font-size:0.875rem;font-weight:600;', text: item.name }),
          el('div', { className: 'mono form-hint', text: `${item.quantity} × ${formatINR(item.priceInr)}` })
        ),
        el('span', { className: 'mono', style: 'font-size:0.875rem;font-weight:600;', text: formatINR(item.priceInr * item.quantity) })
      )
    );
  }
  panel.appendChild(itemsWrap);

  if (totals.subtotal < 499) {
    panel.appendChild(
      el('div', {
        className: 'free-delivery-note',
        text: `Add ${formatINR(499 - totals.subtotal)} more for free delivery`,
      })
    );
  } else {
    panel.appendChild(
      el('div', {
        className: 'free-delivery-note',
        text: 'Free delivery applied on this order',
      })
    );
  }

  panel.appendChild(
    el(
      'div',
      { className: 'bill-rows' },
      el('div', { className: 'bill-row' }, el('span', { text: 'Subtotal' }), el('span', { className: 'mono', text: formatINR(totals.subtotal) })),
      el('div', { className: 'bill-row' }, el('span', { text: 'GST (5%)' }), el('span', { className: 'mono', text: formatINR(totals.gst) })),
      el(
        'div',
        { className: 'bill-row' },
        el('span', { text: 'Delivery Fee' }),
        el('span', { className: 'mono', text: totals.deliveryFee === 0 ? 'FREE' : formatINR(totals.deliveryFee) })
      ),
      el(
        'div',
        { className: 'bill-row is-total' },
        el('span', { text: 'Total' }),
        el('span', { className: 'mono', text: formatINR(totals.total) })
      )
    )
  );

  panel.appendChild(
    el('button', {
      type: 'button',
      className: 'btn-primary',
      style: 'width:100%;',
      text: state.user
        ? `Proceed to Checkout · ${formatINR(totals.total)}`
        : `Sign In to Checkout · ${formatINR(totals.total)}`,
      onClick: () => actions.openCheckout(),
    })
  );

  return panel;
}
