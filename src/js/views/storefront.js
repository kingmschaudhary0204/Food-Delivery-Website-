import { el, clear, safeImage, formatINR } from '../dom.js';
import { state } from '../store.js';

const HERO_IMAGE = '/src/assets/images/hero_indian_feast_1795974606546.jpg';
const CUISINES = ['All', 'North Indian', 'South Indian', 'Biryani', 'Street Chaat', 'Coastal'];

export function renderStorefront(container, actions) {
  clear(container);

  // 1. Editorial Split Hero
  const searchInput = el('input', {
    type: 'search',
    className: 'hero-search-input',
    placeholder: 'Search biryani, masala dosa, dal makhani, or kitchen...',
    value: state.filters.q,
    'aria-label': 'Search dishes or local Indian restaurants',
  });

  const searchForm = el(
    'form',
    {
      className: 'hero-search-form',
      onSubmit: (e) => {
        e.preventDefault();
        actions.setFilter({ q: searchInput.value.trim() });
        const gridEl = document.getElementById('kitchens-section');
        if (gridEl) gridEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    },
    searchInput,
    el('button', { type: 'submit', className: 'btn-primary', text: 'Find Food' })
  );

  const heroSection = el(
    'section',
    { className: 'hero-section' },
    el(
      'div',
      { className: 'hero-grid' },
      el(
        'div',
        { className: 'hero-copy' },
        el('p', {
          className: 'hero-eyebrow',
          text: 'Regional Indian Kitchens · Indiranagar, Jayanagar & Koramangala',
        }),
        el('h1', {
          className: 'hero-title',
          text: 'Neighborhood Indian kitchens, tracked from flame to doorstep.',
        }),
        el('p', {
          className: 'hero-subtitle',
          text: 'Order slow-simmered dals, wood-fired biryanis, crisp dosas, and artisanal chaat directly from independent local kitchens with real-time rider tracking.',
        }),
        searchForm,
        el(
          'div',
          { className: 'hero-proof-row' },
          el('span', { text: 'Free delivery above ₹499' }),
          el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
          el('span', { text: 'Live street-map rider tracking' }),
          el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
          el('span', { text: 'UPI, Card & Cash on Delivery' })
        )
      ),
      el(
        'div',
        { className: 'hero-media' },
        safeImage(HERO_IMAGE, 'Overhead spread of regional Indian curries, garlic naan, saffron rice, and brass bowls', 'KhaanaX Regional Feast')
      )
    )
  );

  // 2. Curated Local Kitchens Section
  const pageContainer = el('div', { className: 'page-container', id: 'kitchens-section' });

  pageContainer.appendChild(
    el(
      'div',
      { className: 'section-header' },
      el(
        'div',
        {},
        el('p', { className: 'section-kicker', text: '01. Curated Local Kitchens' }),
        el('h2', { className: 'section-title', text: 'Kitchens cooking right now' })
      ),
      el(
        'p',
        {
          className: 'form-hint',
          text: state.loadingRestaurants
            ? 'Loading kitchens...'
            : `${state.restaurants.length} regional ${state.restaurants.length === 1 ? 'kitchen' : 'kitchens'} available`,
        }
      )
    )
  );

  // Interactive Segmented Cuisine Filter Bar
  const segmentedBar = el(
    'div',
    { className: 'segmented-bar', role: 'tablist', 'aria-label': 'Filter by cuisine' },
    CUISINES.map((cuisine) =>
      el('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': state.filters.cuisine === cuisine ? 'true' : 'false',
        className: `seg-btn ${state.filters.cuisine === cuisine ? 'is-active' : ''}`,
        text: cuisine,
        onClick: () => actions.setFilter({ cuisine }),
      })
    )
  );

  const vegCheckbox = el('input', {
    type: 'checkbox',
    checked: state.filters.vegOnly,
    onChange: (e) => actions.setFilter({ vegOnly: e.target.checked }),
  });

  const sortSelect = el(
    'select',
    {
      className: 'select-control',
      'aria-label': 'Sort restaurants',
      onChange: (e) => actions.setFilter({ sort: e.target.value }),
    },
    el('option', { value: 'rating', selected: state.filters.sort === 'rating', text: 'Top Rated' }),
    el('option', { value: 'fast', selected: state.filters.sort === 'fast', text: 'Fastest Delivery' }),
    el('option', { value: 'cost_asc', selected: state.filters.sort === 'cost_asc', text: 'Cost: Low to High' })
  );

  const toolbar = el(
    'div',
    { className: 'filter-toolbar' },
    segmentedBar,
    el(
      'div',
      { className: 'filter-right' },
      el('label', { className: 'veg-toggle' }, vegCheckbox, el('span', { text: 'Pure Veg Only' })),
      sortSelect
    )
  );

  pageContainer.appendChild(toolbar);

  // Loading Skeletons / Empty State / Restaurant Grid
  if (state.loadingRestaurants) {
    const skGrid = el('div', { className: 'restaurant-grid' });
    for (let i = 0; i < 3; i++) {
      skGrid.appendChild(
        el(
          'div',
          { className: 'skeleton-card' },
          el('div', { className: 'skeleton-box', style: 'aspect-ratio:4/3;width:100%;' }),
          el(
            'div',
            { style: 'padding:1.25rem;display:flex;flex-direction:column;gap:0.65rem;' },
            el('div', { className: 'skeleton-box', style: 'height:14px;width:45%;border-radius:4px;' }),
            el('div', { className: 'skeleton-box', style: 'height:22px;width:72%;border-radius:4px;' }),
            el('div', { className: 'skeleton-box', style: 'height:14px;width:90%;border-radius:4px;' })
          )
        )
      );
    }
    pageContainer.appendChild(skGrid);
  } else if (state.restaurants.length === 0) {
    pageContainer.appendChild(
      el(
        'div',
        { className: 'empty-state' },
        el('h3', { className: 'empty-state-title', text: 'No kitchens match these filters' }),
        el('p', {
          className: 'empty-state-text',
          text: 'Try clearing your search term or switching back to all regional Indian cuisines.',
        }),
        el('button', {
          type: 'button',
          className: 'btn-primary',
          text: 'Reset Filters',
          onClick: () => actions.setFilter({ cuisine: 'All', q: '', vegOnly: false, sort: 'rating' }),
        })
      )
    );
  } else {
    const grid = el('div', { className: 'restaurant-grid' });
    for (const r of state.restaurants) {
      const cardMedia = el(
        'div',
        { className: 'card-media' },
        safeImage(r.hero_image, `${r.name} — ${r.cuisine}`, r.name),
        !r.is_open ? el('div', { className: 'card-closed-scrim', text: 'Currently Closed' }) : null
      );

      const card = el(
        'button',
        {
          type: 'button',
          className: 'restaurant-card',
          onClick: () => actions.navigate(`#restaurant/${r.id}`),
        },
        cardMedia,
        el(
          'div',
          { className: 'card-body' },
          el(
            'div',
            { className: 'card-kicker' },
            el('span', { text: r.cuisine }),
            el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
            el('span', { text: r.city_area }),
            r.is_pure_veg
              ? [
                  el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
                  el('span', { style: 'color:var(--veg);font-weight:600;', text: 'Pure Veg' }),
                ]
              : null
          ),
          el(
            'div',
            { className: 'card-title-row' },
            el('h3', { className: 'card-title', text: r.name }),
            el('span', { className: 'card-rating', text: `${Number(r.rating).toFixed(1)} ★` })
          ),
          el('p', { className: 'card-desc', text: r.description }),
          el(
            'div',
            { className: 'meta-line' },
            el('span', { className: 'tabular-sans', text: `${r.prep_time_mins}–${r.prep_time_mins + 8} mins` }),
            el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
            el('span', { className: 'tabular-sans', text: `${formatINR(r.cost_for_two)} for two` }),
            el('span', { className: 'meta-sep', 'aria-hidden': 'true', text: '·' }),
            el('span', { text: `${r.available_dishes ?? 0} dishes` })
          )
        )
      );

      grid.appendChild(card);
    }
    pageContainer.appendChild(grid);
  }

  // 3. Editorial Craft & Live Tracking Section
  const craftBand = el(
    'section',
    { className: 'editorial-band', 'aria-label': 'How KhaanaX works' },
    el(
      'div',
      {},
      el('p', { className: 'editorial-pillar-num', text: '01' }),
      el('h3', { className: 'editorial-pillar-title', text: 'Direct from local kitchens' }),
      el('p', {
        className: 'editorial-pillar-text',
        text: 'Every restaurant controls its own live dish stock, prices, and kitchen preparation queue directly through the Partner Kitchen portal.',
      })
    ),
    el(
      'div',
      {},
      el('p', { className: 'editorial-pillar-num', text: '02' }),
      el('h3', { className: 'editorial-pillar-title', text: 'Verified Indian payments' }),
      el('p', {
        className: 'editorial-pillar-text',
        text: 'Pay seamlessly via UPI ID, dynamic QR, Credit/Debit Card, or Cash on Delivery with transparent 5% GST and itemized digital receipts.',
      })
    ),
    el(
      'div',
      {},
      el('p', { className: 'editorial-pillar-num', text: '03' }),
      el('h3', { className: 'editorial-pillar-title', text: 'Real-time street tracking' }),
      el('p', {
        className: 'editorial-pillar-text',
        text: 'Follow every stage live over WebSockets—from chef acceptance to your delivery partner riding along neighborhood streets to your gate.',
      })
    )
  );

  pageContainer.appendChild(craftBand);

  container.appendChild(heroSection);
  container.appendChild(pageContainer);
}
