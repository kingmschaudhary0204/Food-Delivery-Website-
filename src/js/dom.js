/**
 * Safe DOM builders & formatting helpers.
 * Uses document.createElement / textContent strictly so user- and DB-supplied
 * strings are never parsed as raw HTML.
 */

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') {
      node.className = value;
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key === 'dataset' && typeof value === 'object') {
      for (const [dk, dv] of Object.entries(value)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (
      key === 'checked' ||
      key === 'disabled' ||
      key === 'required' ||
      key === 'selected' ||
      key === 'noValidate'
    ) {
      node[key] = Boolean(value);
    } else if (key === 'value') {
      node.value = String(value);
    } else if (key === 'href' || key === 'src') {
      const str = String(value).trim();
      if (/^(https?:|\/|#)/i.test(str)) {
        node.setAttribute(key, str);
      }
    } else {
      node.setAttribute(key, String(value));
    }
  }

  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null) continue;
    if (key === 'text') {
      node.textContent = String(value);
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

export function clear(node) {
  while (node && node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function safeImage(src, alt, fallbackLabel) {
  const wrap = el('div', { style: 'width:100%;height:100%;' });
  const img = el('img', {
    src,
    alt,
    referrerpolicy: 'no-referrer',
    loading: 'lazy',
  });
  img.addEventListener('error', () => {
    clear(wrap);
    wrap.appendChild(
      el(
        'div',
        { className: 'media-fallback' },
        el('span', { text: fallbackLabel || alt })
      )
    );
  });
  wrap.appendChild(img);
  return wrap;
}

export function formatINR(amount) {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN')}`;
}

export function formatClock(isoStr) {
  if (!isoStr) return '';
  const normalized = isoStr.includes('T') ? isoStr : `${isoStr.replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return isoStr;
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ORDER_STATUS_META = {
  placed: { label: 'Order Placed', desc: 'Waiting for the kitchen to confirm your order.' },
  accepted: { label: 'Kitchen Accepted', desc: 'Chef has confirmed your ticket and queued prep.' },
  preparing: { label: 'Preparing Fresh', desc: 'Your dishes are cooking on the tandoor and tawa.' },
  out_for_delivery: { label: 'Out for Delivery', desc: 'Delivery partner is en route with your hot meal.' },
  delivered: { label: 'Delivered', desc: 'Order handed over safely. Enjoy your meal.' },
  declined: { label: 'Declined by Kitchen', desc: 'Kitchen could not fulfill this order. Paid amounts are refunded.' },
};

export function dietMarkerEl(isVeg) {
  return el(
    'span',
    { className: `diet-marker ${isVeg ? 'is-veg' : 'is-nonveg'}` },
    el('span', { className: 'diet-box', 'aria-hidden': 'true' }, el('span', { className: 'diet-dot' })),
    el('span', { text: isVeg ? 'Veg' : 'Non-Veg' })
  );
}

export function showToast(message, type = 'info') {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const item = el('div', {
    className: `toast-item ${type === 'error' ? 'is-error' : ''}`,
    role: 'status',
    text: message,
  });
  region.appendChild(item);
  setTimeout(() => {
    item.remove();
  }, 3600);
}
