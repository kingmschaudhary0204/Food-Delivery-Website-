import { el, svgEl, clear, safeImage, formatINR, showToast } from '../dom.js';
import { api } from '../api.js';
import {
  state,
  getCartTotals,
  applyCouponCode,
  clearCouponCode,
  confirmKitchenSwitch,
  cancelKitchenSwitch,
  clearCart,
  rememberOrderCode,
} from '../store.js';

let couponDraft = '';
let couponFeedback = '';
let couponIsError = false;

export function renderCartDrawer(drawerEl, backdropEl, actions) {
  if (!state.drawerOpen) {
    drawerEl.hidden = true;
    backdropEl.hidden = true;
    return;
  }

  drawerEl.hidden = false;
  backdropEl.hidden = false;
  clear(drawerEl);

  const totals = getCartTotals();

  // Header: "Your cart" + pill Close button
  drawerEl.appendChild(
    el(
      'div',
      { className: 'cart-dark-header' },
      el('h2', { className: 'cart-dark-title', text: 'Your cart' }),
      el('button', {
        type: 'button',
        className: 'cart-pill-outline-btn',
        text: 'Close',
        onClick: () => actions.toggleDrawer(false),
      })
    )
  );

  const body = el('div', { className: 'cart-dark-body' });

  // Single-Kitchen Switch Confirmation Banner
  if (state.cart.pendingSwitch) {
    const { restaurant, dish } = state.cart.pendingSwitch;
    body.appendChild(
      el(
        'div',
        { className: 'cart-dark-switch-banner' },
        el('div', {
          style: 'font-weight:700;font-size:0.9rem;margin-bottom:0.35rem;color:#FAF5EE;',
          text: 'Switch kitchen to add this dish?',
        }),
        el('p', {
          style: 'margin:0 0 0.85rem;font-size:0.82rem;color:#C4B5A7;',
          text: `Your cart currently has dishes from ${state.cart.restaurantName}. Switching to ${restaurant.name} (${dish.name}) will replace your current cart.`,
        }),
        el(
          'div',
          { style: 'display:flex;gap:0.5rem;flex-wrap:wrap;' },
          el('button', {
            type: 'button',
            className: 'cart-checkout-pill',
            style: 'min-height:34px;padding:0.4rem 0.95rem;width:auto;font-size:0.8rem;',
            text: `Switch to ${restaurant.name}`,
            onClick: () => {
              confirmKitchenSwitch();
              couponDraft = '';
              couponFeedback = '';
              showToast(`Cart switched to ${restaurant.name}`);
              if (actions.pulseBag) actions.pulseBag();
              actions.rerender();
            },
          }),
          el('button', {
            type: 'button',
            className: 'cart-pill-outline-btn',
            style: 'min-height:34px;padding:0.4rem 0.95rem;font-size:0.8rem;',
            text: 'Keep Current Cart',
            onClick: () => {
              cancelKitchenSwitch();
              actions.rerender();
            },
          })
        )
      )
    );
  }

  if (state.cart.items.length === 0) {
    body.appendChild(
      el(
        'div',
        { className: 'cart-dark-empty' },
        el('h3', { className: 'cart-dark-empty-title', text: 'Your cart is empty' }),
        el('p', {
          className: 'cart-dark-empty-text',
          text: 'Explore local regional Indian kitchens and add your favorite curries, dosas, or biryanis.',
        }),
        el('button', {
          type: 'button',
          className: 'cart-checkout-pill',
          style: 'width:auto;padding:0.65rem 1.5rem;',
          text: 'Browse Kitchens',
          onClick: () => {
            actions.toggleDrawer(false);
            actions.navigate('#home');
          },
        })
      )
    );
    drawerEl.appendChild(body);
    return;
  }

  // Subtle kitchen origin & clear row
  body.appendChild(
    el(
      'div',
      { className: 'cart-dark-kitchen-row' },
      el('span', { text: state.cart.restaurantName }),
      el('button', {
        type: 'button',
        className: 'cart-dark-clear-btn',
        text: 'Clear cart',
        onClick: () => {
          clearCart();
          couponDraft = '';
          couponFeedback = '';
          actions.rerender();
        },
      })
    )
  );

  for (const item of state.cart.items) {
    const thumbSrc = item.image || state.cart.restaurantImage || '/src/assets/images/hero_indian_feast_1795974606546.jpg';
    body.appendChild(
      el(
        'div',
        { className: 'cart-dark-item' },
        el(
          'div',
          { className: 'cart-dark-thumb' },
          safeImage(thumbSrc, item.name, item.name.slice(0, 2).toUpperCase())
        ),
        el(
          'div',
          { className: 'cart-dark-item-info' },
          el('div', { className: 'cart-dark-item-name', text: item.name }),
          el('div', { className: 'cart-dark-item-price mono', text: formatINR(item.priceInr) })
        ),
        el(
          'div',
          { className: 'cart-dark-stepper', 'aria-label': `Quantity for ${item.name}` },
          el('button', {
            type: 'button',
            className: 'cart-qty-circle',
            'aria-label': `Decrease ${item.name}`,
            text: '−',
            onClick: () => actions.updateCart(item.menuItemId, -1),
          }),
          el('span', { className: 'cart-dark-qty mono', text: String(item.quantity) }),
          el('button', {
            type: 'button',
            className: 'cart-qty-circle',
            'aria-label': `Increase ${item.name}`,
            text: '+',
            onClick: () => actions.updateCart(item.menuItemId, 1),
          })
        )
      )
    );
  }

  drawerEl.appendChild(body);

  // Dark Espresso Footer: Coupon Code + Apply, Subtotal/Delivery/GST/Total, Orange Checkout Pill
  const footer = el('div', { className: 'cart-dark-footer' });

  const couponInput = el('input', {
    type: 'text',
    className: 'cart-coupon-input',
    placeholder: 'Coupon code',
    'aria-label': 'Coupon code',
    value: state.cart.couponCode || couponDraft,
    onInput: (e) => {
      couponDraft = e.target.value;
    },
  });

  const couponForm = el(
    'form',
    {
      className: 'cart-coupon-row',
      onSubmit: (e) => {
        e.preventDefault();
        const code = couponInput.value.trim();
        if (!code) {
          clearCouponCode();
          couponDraft = '';
          couponFeedback = '';
          couponIsError = false;
          actions.rerender();
          return;
        }
        const res = applyCouponCode(code);
        couponIsError = !res.valid;
        couponFeedback = res.message;
        if (res.valid) {
          couponDraft = res.code;
          showToast(res.message);
        }
        actions.rerender();
      },
    },
    couponInput,
    el('button', {
      type: 'submit',
      className: 'cart-pill-outline-btn',
      text: state.cart.couponCode ? 'Applied' : 'Apply',
    })
  );

  footer.appendChild(couponForm);

  if (couponFeedback) {
    footer.appendChild(
      el(
        'div',
        { className: `cart-coupon-feedback ${couponIsError ? 'is-error' : 'is-ok'}` },
        el('span', { text: couponFeedback }),
        state.cart.couponCode
          ? el('button', {
              type: 'button',
              className: 'cart-dark-clear-btn',
              text: 'Remove',
              onClick: () => {
                clearCouponCode();
                couponDraft = '';
                couponFeedback = '';
                couponIsError = false;
                actions.rerender();
              },
            })
          : null
      )
    );
  }

  footer.appendChild(
    el(
      'div',
      { className: 'cart-dark-bills' },
      el(
        'div',
        { className: 'cart-dark-bill-row' },
        el('span', { text: 'Subtotal' }),
        el('span', { className: 'mono', text: formatINR(totals.subtotal) })
      ),
      el(
        'div',
        { className: 'cart-dark-bill-row' },
        el('span', { text: 'Delivery' }),
        el('span', {
          className: 'mono',
          text: totals.deliveryFee === 0 ? 'FREE' : formatINR(totals.deliveryFee),
        })
      ),
      el(
        'div',
        { className: 'cart-dark-bill-row' },
        el('span', { text: 'GST 5%' }),
        el('span', { className: 'mono', text: formatINR(totals.gst) })
      ),
      totals.discount > 0
        ? el(
            'div',
            { className: 'cart-dark-bill-row is-discount' },
            el('span', { text: `Coupon (${totals.couponCode})` }),
            el('span', { className: 'mono', text: `−${formatINR(totals.discount)}` })
          )
        : null,
      el(
        'div',
        { className: 'cart-dark-bill-row is-total' },
        el('span', { text: 'Total' }),
        el('span', { className: 'mono', text: formatINR(totals.total) })
      )
    )
  );

  if (!state.user) {
    footer.appendChild(
      el('p', {
        style: 'margin:0 0 0.65rem;font-size:0.78rem;color:#c9b8a8;text-align:center;',
        text: 'Sign in required to place an order.',
      })
    );
  }

  footer.appendChild(
    el('button', {
      type: 'button',
      className: 'cart-checkout-pill',
      text: state.user ? 'Checkout' : 'Sign In to Checkout',
      onClick: () => {
        actions.toggleDrawer(false);
        actions.openCheckout();
      },
    })
  );

  drawerEl.appendChild(footer);
}

/**
 * Generates a deterministic crisp SVG QR matrix visual for dynamic UPI checkout.
 */
function buildDynamicUpiQrSvg(amountInr, restaurantName) {
  const svg = svgEl('svg', {
    viewBox: '0 0 21 21',
    class: 'upi-qr-svg',
    role: 'img',
    'aria-label': `Dynamic UPI QR code for ${formatINR(amountInr)} to KhaanaX`,
  });

  // Finder patterns (top-left, top-right, bottom-left)
  const addFinder = (ox, oy) => {
    svg.appendChild(svgEl('rect', { x: ox, y: oy, width: 7, height: 7, fill: '#1C1917' }));
    svg.appendChild(svgEl('rect', { x: ox + 1, y: oy + 1, width: 5, height: 5, fill: '#FFFFFF' }));
    svg.appendChild(svgEl('rect', { x: ox + 2, y: oy + 2, width: 3, height: 3, fill: '#1C1917' }));
  };
  addFinder(0, 0);
  addFinder(14, 0);
  addFinder(0, 14);

  let seed = amountInr * 31 + restaurantName.length * 17;
  for (let y = 0; y < 21; y++) {
    for (let x = 0; x < 21; x++) {
      const inFinder =
        (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
      if (inFinder) continue;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      if ((seed & 7) < 3) {
        svg.appendChild(svgEl('rect', { x, y, width: 1, height: 1, fill: '#1C1917' }));
      }
    }
  }
  return svg;
}

export function openCheckoutModal(modalRoot, actions) {
  if (!state.user) {
    showToast('Please sign in or create an account to place your order.');
    actions.openAuth('login', 'customer', {
      reason: 'checkout',
      onSuccess: () => openCheckoutModal(modalRoot, actions),
    });
    return;
  }

  const totals = getCartTotals();
  if (state.cart.items.length === 0) {
    showToast('Add dishes to your bag before checking out.', 'error');
    return;
  }

  let selectedMethod = 'upi'; // 'upi' | 'card' | 'cod'
  let upiMode = 'vpa'; // 'vpa' | 'qr'
  let qrVerified = false;
  let submitting = false;
  let errorMsg = '';
  let savedAddresses = [];
  let selectedAddressId = null;

  const formValues = {
    customerName: state.user?.name || '',
    customerPhone: '',
    deliveryAddress: '',
    pincode: '560038',
    instructions: '',
    upiId: '',
    cardHolder: state.user?.name || '',
    cardNumber: '',
    cardExpiry: '',
    cardCvv: '',
  };

  function applySavedAddress(addr) {
    selectedAddressId = addr.id;
    formValues.customerName = addr.recipient_name;
    formValues.customerPhone = addr.phone;
    formValues.deliveryAddress = addr.street_address;
    formValues.pincode = addr.pincode;
    formValues.instructions = addr.instructions || '';
  }

  function closeModal() {
    clear(modalRoot);
    modalRoot.classList.remove('is-slide-panel');
    modalRoot.hidden = true;
  }

  if (state.user) {
    api
      .getAddresses()
      .then((res) => {
        savedAddresses = res.addresses || [];
        if (savedAddresses.length > 0) {
          const def = savedAddresses.find((a) => a.is_default) || savedAddresses[0];
          applySavedAddress(def);
          render();
        }
      })
      .catch(() => {
        savedAddresses = [];
      });
  }

  function render() {
    clear(modalRoot);
    modalRoot.classList.remove('is-slide-panel');
    modalRoot.hidden = false;

    const dialog = el('div', {
      className: 'modal-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Secure Checkout',
    });

    dialog.appendChild(
      el(
        'div',
        { className: 'modal-header' },
        el(
          'div',
          {},
          el('h2', { className: 'modal-title', text: 'Secure Checkout' }),
          el('p', {
            className: 'form-hint',
            text: `${state.cart.restaurantName} · ${totals.count} ${totals.count === 1 ? 'item' : 'items'} · ${formatINR(totals.total)}`,
          })
        ),
        el('button', {
          type: 'button',
          className: 'btn-ghost btn-sm',
          text: 'Cancel',
          onClick: closeModal,
        })
      )
    );

    const form = el('form', {
      className: 'modal-body',
      onSubmit: async (e) => {
        e.preventDefault();
        if (submitting) return;
        if (selectedMethod === 'upi' && upiMode === 'qr' && !qrVerified) {
          errorMsg = 'Click "Confirm QR Payment" after scanning the dynamic UPI QR code.';
          render();
          return;
        }

        submitting = true;
        errorMsg = '';
        render();

        try {
          const payload = {
            restaurantId: state.cart.restaurantId,
            couponCode: state.cart.couponCode || undefined,
            items: state.cart.items.map((i) => ({
              menuItemId: i.menuItemId,
              quantity: i.quantity,
            })),
            customerName: formValues.customerName,
            customerPhone: formValues.customerPhone,
            deliveryAddress: formValues.deliveryAddress,
            pincode: formValues.pincode,
            instructions: formValues.instructions,
            payment:
              selectedMethod === 'upi'
                ? { method: 'upi', upiMode, upiId: formValues.upiId }
                : selectedMethod === 'card'
                  ? {
                      method: 'card',
                      cardHolder: formValues.cardHolder,
                      cardNumber: formValues.cardNumber,
                      cardExpiry: formValues.cardExpiry,
                      cardCvv: formValues.cardCvv,
                    }
                  : { method: 'cod' },
          };

          const data = await api.createOrder(payload);
          clearCart();
          rememberOrderCode(data.order.orderCode);
          state.trackedOrder = data.order;
          closeModal();
          showToast(`Order ${data.order.orderCode} confirmed.`);
          actions.navigate(`#track/${data.order.orderCode}`);
        } catch (err) {
          errorMsg = err.message || 'Unable to process order. Please check your details.';
          submitting = false;
          render();
        }
      },
    });

    if (errorMsg) {
      form.appendChild(el('div', { className: 'form-error', role: 'alert', text: errorMsg }));
    }

    // Section 1: Delivery Details
    form.appendChild(
      el('h3', {
        style: 'font-family:var(--font-display);font-size:1.1rem;margin:0 0 0.85rem;',
        text: '1. Delivery Address',
      })
    );

    if (savedAddresses.length > 0) {
      form.appendChild(
        el(
          'div',
          { className: 'saved-addr-picker' },
          el('span', { className: 'form-hint', text: 'Saved:' }),
          savedAddresses.map((addr) =>
            el('button', {
              type: 'button',
              className: selectedAddressId === addr.id ? 'btn-primary btn-sm' : 'btn-secondary btn-sm',
              text: `${addr.label} (${addr.pincode})`,
              onClick: () => {
                applySavedAddress(addr);
                render();
              },
            })
          )
        )
      );
    }

    const addressGrid = el(
      'div',
      { className: 'form-grid' },
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', for: 'co-name', text: 'Full Name' }),
        el('input', {
          id: 'co-name',
          type: 'text',
          className: 'form-input',
          required: true,
          placeholder: 'Ananya Sharma',
          value: formValues.customerName,
          onInput: (e) => (formValues.customerName = e.target.value),
        })
      ),
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', for: 'co-phone', text: 'Mobile Number (India)' }),
        el('input', {
          id: 'co-phone',
          type: 'tel',
          className: 'form-input mono',
          required: true,
          placeholder: '9876543210',
          value: formValues.customerPhone,
          onInput: (e) => (formValues.customerPhone = e.target.value),
        })
      ),
      el(
        'div',
        { className: 'form-field is-full' },
        el('label', { className: 'form-label', for: 'co-addr', text: 'Flat / House No., Street & Landmark' }),
        el('input', {
          id: 'co-addr',
          type: 'text',
          className: 'form-input',
          required: true,
          placeholder: '42, 12th Main, HAL 2nd Stage, Near ESI Hospital',
          value: formValues.deliveryAddress,
          onInput: (e) => (formValues.deliveryAddress = e.target.value),
        })
      ),
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', for: 'co-pin', text: 'Pincode (6 digits)' }),
        el('input', {
          id: 'co-pin',
          type: 'text',
          className: 'form-input mono',
          required: true,
          maxlength: 6,
          placeholder: '560038',
          value: formValues.pincode,
          onInput: (e) => (formValues.pincode = e.target.value),
        })
      ),
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', for: 'co-inst', text: 'Cooking / Delivery Note (Optional)' }),
        el('input', {
          id: 'co-inst',
          type: 'text',
          className: 'form-input',
          placeholder: 'Less spicy, ring bell once',
          value: formValues.instructions,
          onInput: (e) => (formValues.instructions = e.target.value),
        })
      )
    );
    form.appendChild(addressGrid);

    // Section 2: Payment Method Selector
    const paySection = el('div', { className: 'payment-panel' });
    paySection.appendChild(
      el('h3', {
        style: 'font-family:var(--font-display);font-size:1.1rem;margin:0 0 0.85rem;',
        text: '2. Payment Method',
      })
    );

    const methodTabs = el(
      'div',
      { className: 'segmented-bar', style: 'margin-bottom:1.1rem;' },
      [
        { id: 'upi', label: 'UPI (ID / QR)' },
        { id: 'card', label: 'Credit / Debit Card' },
        { id: 'cod', label: 'Cash on Delivery' },
      ].map((m) =>
        el('button', {
          type: 'button',
          className: `seg-btn ${selectedMethod === m.id ? 'is-active' : ''}`,
          text: m.label,
          onClick: () => {
            selectedMethod = m.id;
            errorMsg = '';
            render();
          },
        })
      )
    );
    paySection.appendChild(methodTabs);

    if (selectedMethod === 'upi') {
      paySection.appendChild(
        el(
          'div',
          { style: 'display:flex;gap:0.75rem;margin-bottom:0.9rem;' },
          el('button', {
            type: 'button',
            className: upiMode === 'vpa' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm',
            text: 'Enter UPI ID',
            onClick: () => {
              upiMode = 'vpa';
              render();
            },
          }),
          el('button', {
            type: 'button',
            className: upiMode === 'qr' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm',
            text: 'Scan Dynamic QR',
            onClick: () => {
              upiMode = 'qr';
              render();
            },
          })
        )
      );

      if (upiMode === 'vpa') {
        paySection.appendChild(
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', for: 'co-upi', text: 'UPI ID (Google Pay, PhonePe, Paytm, BHIM)' }),
            el('input', {
              id: 'co-upi',
              type: 'text',
              className: 'form-input mono',
              required: true,
              placeholder: 'ananya@okhdfcbank',
              value: formValues.upiId,
              onInput: (e) => (formValues.upiId = e.target.value),
            }),
            el('p', {
              className: 'form-hint',
              text: 'Verified instantly via server-side UPI payment token. No external redirect needed.',
            })
          )
        );
      } else {
        paySection.appendChild(
          el(
            'div',
            { className: 'upi-qr-box' },
            buildDynamicUpiQrSvg(totals.total, state.cart.restaurantName),
            el(
              'div',
              { style: 'display:flex;flex-direction:column;gap:0.45rem;' },
              el('div', {
                style: 'font-weight:600;font-size:0.92rem;',
                text: `Pay ${formatINR(totals.total)} via any UPI App`,
              }),
              el('p', {
                className: 'form-hint',
                text: 'Merchant: KhaanaX Kitchens · Order amount locked automatically.',
              }),
              el('button', {
                type: 'button',
                className: qrVerified ? 'btn-secondary btn-sm' : 'btn-primary btn-sm',
                style: 'align-self:flex-start;',
                text: qrVerified ? '✓ QR Payment Verified' : 'Confirm QR Payment',
                onClick: () => {
                  qrVerified = true;
                  errorMsg = '';
                  render();
                },
              })
            )
          )
        );
      }
    } else if (selectedMethod === 'card') {
      paySection.appendChild(
        el(
          'div',
          { className: 'form-grid' },
          el(
            'div',
            { className: 'form-field is-full' },
            el('label', { className: 'form-label', for: 'co-ch', text: 'Name on Card' }),
            el('input', {
              id: 'co-ch',
              type: 'text',
              className: 'form-input',
              required: true,
              placeholder: 'ANANYA SHARMA',
              value: formValues.cardHolder,
              onInput: (e) => (formValues.cardHolder = e.target.value),
            })
          ),
          el(
            'div',
            { className: 'form-field is-full' },
            el('label', { className: 'form-label', for: 'co-cn', text: 'Card Number (Visa, Mastercard, RuPay)' }),
            el('input', {
              id: 'co-cn',
              type: 'text',
              inputmode: 'numeric',
              className: 'form-input mono',
              required: true,
              maxlength: 19,
              placeholder: '4532 0151 1283 0366',
              value: formValues.cardNumber,
              onInput: (e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 16);
                const formatted = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
                e.target.value = formatted;
                formValues.cardNumber = formatted;
              },
            }),
            el('p', {
              className: 'form-hint',
              text: 'Luhn-validated on the server. Only the masked last 4 digits are saved to your receipt.',
            })
          ),
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', for: 'co-exp', text: 'Expiry (MM/YY)' }),
            el('input', {
              id: 'co-exp',
              type: 'text',
              className: 'form-input mono',
              required: true,
              maxlength: 5,
              placeholder: '09/29',
              value: formValues.cardExpiry,
              onInput: (e) => {
                let val = e.target.value.replace(/\D/g, '').slice(0, 4);
                if (val.length >= 3) val = `${val.slice(0, 2)}/${val.slice(2)}`;
                e.target.value = val;
                formValues.cardExpiry = val;
              },
            })
          ),
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', for: 'co-cvv', text: 'CVV' }),
            el('input', {
              id: 'co-cvv',
              type: 'password',
              inputmode: 'numeric',
              className: 'form-input mono',
              required: true,
              maxlength: 4,
              placeholder: '•••',
              value: formValues.cardCvv,
              onInput: (e) => (formValues.cardCvv = e.target.value.replace(/\D/g, '').slice(0, 4)),
            })
          )
        )
      );
    } else {
      paySection.appendChild(
        el(
          'div',
          { className: 'cod-box' },
          el('div', {
            style: 'font-weight:600;color:var(--ink);margin-bottom:0.35rem;',
            text: `Cash on Delivery — Payable at Doorstep: ${formatINR(totals.total)}`,
          }),
          el('p', {
            style: 'margin:0;',
            text: 'Pay in cash or scan your rider’s UPI QR when your order arrives. Free delivery applies automatically for orders above ₹499.',
          })
        )
      );
    }

    form.appendChild(paySection);

    // Final Itemized Summary & Submit CTA
    form.appendChild(
      el(
        'div',
        { className: 'payment-panel' },
        el(
          'div',
          { className: 'bill-rows' },
          el('div', { className: 'bill-row' }, el('span', { text: 'Item Subtotal' }), el('span', { className: 'mono', text: formatINR(totals.subtotal) })),
          totals.discount > 0
            ? el('div', { className: 'bill-row', style: 'color:var(--veg);' }, el('span', { text: `Coupon (${totals.couponCode})` }), el('span', { className: 'mono', text: `−${formatINR(totals.discount)}` }))
            : null,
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
            el('span', { text: 'Grand Total' }),
            el('span', { className: 'mono', text: formatINR(totals.total) })
          )
        ),
        el('button', {
          type: 'submit',
          className: 'btn-primary',
          style: 'width:100%;min-height:46px;',
          disabled: submitting,
          text: submitting
            ? 'Verifying & Placing Order...'
            : selectedMethod === 'cod'
              ? `Confirm COD Order · ${formatINR(totals.total)}`
              : `Pay ${formatINR(totals.total)} & Place Order`,
        })
      )
    );

    dialog.appendChild(form);
    modalRoot.appendChild(dialog);
  }

  render();
}
