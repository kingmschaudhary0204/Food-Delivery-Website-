import { el, svgEl, clear, formatINR, dietMarkerEl, showToast } from '../dom.js';
import { api } from '../api.js';
import {
  state,
  getCartTotals,
  confirmKitchenSwitch,
  cancelKitchenSwitch,
  clearCart,
  rememberOrderCode,
} from '../store.js';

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

  drawerEl.appendChild(
    el(
      'div',
      { className: 'drawer-header' },
      el('h2', { className: 'drawer-title', text: 'Your Food Bag' }),
      el('button', {
        type: 'button',
        className: 'btn-ghost btn-sm',
        text: 'Close',
        onClick: () => actions.toggleDrawer(false),
      })
    )
  );

  const body = el('div', { className: 'drawer-body' });

  // Single-Kitchen Switch Confirmation Banner
  if (state.cart.pendingSwitch) {
    const { restaurant, dish } = state.cart.pendingSwitch;
    body.appendChild(
      el(
        'div',
        {
          style:
            'padding:1rem;background:var(--surface-subtle);border:1px solid var(--border-strong);border-radius:var(--radius-md);margin-bottom:1.25rem;',
        },
        el('div', {
          style: 'font-weight:700;font-size:0.9rem;margin-bottom:0.35rem;',
          text: 'Switch kitchen to add this dish?',
        }),
        el('p', {
          className: 'form-hint',
          style: 'margin-bottom:0.85rem;color:var(--ink-secondary);',
          text: `Your bag currently has dishes from ${state.cart.restaurantName}. Starting an order from ${restaurant.name} (${dish.name}) will replace your current bag.`,
        }),
        el(
          'div',
          { style: 'display:flex;gap:0.5rem;' },
          el('button', {
            type: 'button',
            className: 'btn-primary btn-sm',
            text: `Switch to ${restaurant.name}`,
            onClick: () => {
              confirmKitchenSwitch();
              showToast(`Bag switched to ${restaurant.name}`);
              actions.rerender();
            },
          }),
          el('button', {
            type: 'button',
            className: 'btn-secondary btn-sm',
            text: 'Keep Current Bag',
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
        { className: 'empty-state', style: 'border:none;padding:2rem 0.5rem;' },
        el('h3', { className: 'empty-state-title', text: 'Your bag is empty' }),
        el('p', {
          className: 'empty-state-text',
          text: 'Explore local regional Indian kitchens and add your favorite curries, dosas, or biryanis.',
        }),
        el('button', {
          type: 'button',
          className: 'btn-primary',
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

  body.appendChild(
    el(
      'div',
      {
        style:
          'display:flex;align-items:center;justify-content:space-between;margin-bottom:0.85rem;',
      },
      el('div', { style: 'font-weight:600;font-size:0.95rem;', text: state.cart.restaurantName }),
      el('button', {
        type: 'button',
        className: 'btn-ghost btn-sm',
        text: 'Clear Bag',
        onClick: () => {
          clearCart();
          actions.rerender();
        },
      })
    )
  );

  for (const item of state.cart.items) {
    body.appendChild(
      el(
        'div',
        { className: 'cart-item-row' },
        el(
          'div',
          { style: 'min-width:0;display:flex;flex-direction:column;gap:0.2rem;' },
          dietMarkerEl(item.isVeg),
          el('div', { style: 'font-weight:600;font-size:0.92rem;', text: item.name }),
          el('div', { className: 'mono form-hint', text: formatINR(item.priceInr) })
        ),
        el(
          'div',
          { style: 'display:flex;align-items:center;gap:0.75rem;' },
          el(
            'div',
            { className: 'qty-stepper' },
            el('button', {
              type: 'button',
              className: 'qty-btn',
              'aria-label': `Decrease ${item.name}`,
              text: '−',
              onClick: () => actions.updateCart(item.menuItemId, -1),
            }),
            el('span', { className: 'qty-val', text: String(item.quantity) }),
            el('button', {
              type: 'button',
              className: 'qty-btn',
              'aria-label': `Increase ${item.name}`,
              text: '+',
              onClick: () => actions.updateCart(item.menuItemId, 1),
            })
          ),
          el('span', {
            className: 'mono',
            style: 'min-width:58px;text-align:right;font-size:0.875rem;font-weight:600;',
            text: formatINR(item.priceInr * item.quantity),
          })
        )
      )
    );
  }

  drawerEl.appendChild(body);

  const footer = el('div', { className: 'drawer-footer' });

  if (totals.subtotal < 499) {
    footer.appendChild(
      el('div', {
        className: 'free-delivery-note',
        text: `Add ${formatINR(499 - totals.subtotal)} more to unlock free delivery`,
      })
    );
  } else {
    footer.appendChild(
      el('div', {
        className: 'free-delivery-note',
        text: 'Free delivery unlocked on this order',
      })
    );
  }

  footer.appendChild(
    el(
      'div',
      { className: 'bill-rows' },
      el('div', { className: 'bill-row' }, el('span', { text: 'Item Subtotal' }), el('span', { className: 'mono', text: formatINR(totals.subtotal) })),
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
        el('span', { text: 'To Pay' }),
        el('span', { className: 'mono', text: formatINR(totals.total) })
      )
    )
  );

  footer.appendChild(
    el('button', {
      type: 'button',
      className: 'btn-primary',
      style: 'width:100%;',
      text: `Checkout & Pay ${formatINR(totals.total)}`,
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

  function closeModal() {
    clear(modalRoot);
    modalRoot.hidden = true;
  }

  function render() {
    clear(modalRoot);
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
