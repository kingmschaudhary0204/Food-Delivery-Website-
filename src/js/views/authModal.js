import { el, clear, formatINR, formatClock, ORDER_STATUS_META, showToast } from '../dom.js';
import { api, setAuthToken } from '../api.js';
import { state } from '../store.js';

/**
 * Slide-in 'User Profile' modal triggered by clicking #nav-auth-btn (Sign In / User).
 * When signed out: lets users Sign In or Create Account (Customer or Owner) while previewing
 * Order History & Saved Addresses benefits.
 * When signed in: displays live Order History and full Saved Addresses management.
 */
export async function openAuthModal(modalRoot, initialMode, initialRole, actions) {
  let mode = initialMode === 'register' ? 'register' : 'login';
  let role = initialRole === 'owner' ? 'owner' : 'customer';
  let activeProfileTab = 'orders'; // 'orders' | 'addresses'

  let unclaimed = [];
  let errorMsg = '';
  let submitting = false;

  // Profile data state (loaded when authenticated)
  let orders = [];
  let addresses = [];
  let loadingProfileData = false;
  let showAddAddressForm = false;
  let savingAddress = false;
  let addressError = '';

  const authVals = {
    name: '',
    email: '',
    password: '',
    claimRestaurantId: '',
  };

  const addrVals = {
    label: 'Home',
    recipientName: '',
    phone: '',
    streetAddress: '',
    pincode: '',
    instructions: '',
    isDefault: false,
  };

  function close() {
    clear(modalRoot);
    modalRoot.classList.remove('is-slide-panel');
    modalRoot.hidden = true;
  }

  async function loadProfileData() {
    if (!state.user) return;
    loadingProfileData = true;
    render();
    try {
      const [ordersRes, addrRes] = await Promise.all([
        api.getMyOrders(),
        api.getAddresses(),
      ]);
      orders = ordersRes.orders || [];
      addresses = addrRes.addresses || [];
      addrVals.recipientName = state.user.name || '';
    } catch (err) {
      showToast(err.message || 'Could not load profile details.', 'error');
    } finally {
      loadingProfileData = false;
      render();
    }
  }

  if (!state.user) {
    try {
      const res = await api.getUnclaimedRestaurants();
      unclaimed = res.restaurants || [];
      if (unclaimed.length > 0) {
        authVals.claimRestaurantId = String(unclaimed[0].id);
      }
    } catch {
      unclaimed = [];
    }
  }

  function render() {
    clear(modalRoot);
    modalRoot.classList.add('is-slide-panel');
    modalRoot.hidden = false;

    const panel = el('div', {
      className: 'profile-slide-panel',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'User Profile',
    });

    // Slide-in Modal Header
    panel.appendChild(
      el(
        'div',
        { className: 'modal-header' },
        el(
          'div',
          {},
          el('h2', { className: 'modal-title', text: 'User Profile' }),
          el('p', {
            className: 'form-hint',
            text: state.user
              ? 'Order history, saved delivery addresses & account settings'
              : 'Sign in to view order history and manage saved addresses',
          })
        ),
        el('button', {
          type: 'button',
          className: 'btn-ghost btn-sm',
          text: 'Close',
          onClick: close,
        })
      )
    );

    const body = el('div', { className: 'profile-slide-body' });

    if (!state.user) {
      renderSignedOutAuth(body);
    } else {
      renderSignedInProfile(body);
    }

    panel.appendChild(body);
    modalRoot.appendChild(panel);
  }

  function renderSignedOutAuth(body) {
    // Mode switcher (Sign In vs Create Account)
    body.appendChild(
      el(
        'div',
        { className: 'segmented-bar', style: 'margin-bottom:1.15rem;' },
        el('button', {
          type: 'button',
          className: `seg-btn ${mode === 'login' ? 'is-active' : ''}`,
          style: 'flex:1;',
          text: 'Sign In',
          onClick: () => {
            mode = 'login';
            errorMsg = '';
            render();
          },
        }),
        el('button', {
          type: 'button',
          className: `seg-btn ${mode === 'register' ? 'is-active' : ''}`,
          style: 'flex:1;',
          text: 'Create Account',
          onClick: () => {
            mode = 'register';
            errorMsg = '';
            render();
          },
        })
      )
    );

    const form = el('form', {
      onSubmit: async (e) => {
        e.preventDefault();
        if (submitting) return;
        submitting = true;
        errorMsg = '';
        render();

        try {
          let data;
          if (mode === 'login') {
            data = await api.login({ email: authVals.email, password: authVals.password });
          } else {
            data = await api.register({
              name: authVals.name,
              email: authVals.email,
              password: authVals.password,
              role,
              claimRestaurantId:
                role === 'owner' && authVals.claimRestaurantId
                  ? Number(authVals.claimRestaurantId)
                  : undefined,
            });
          }

          setAuthToken(data.token);
          state.user = data.user;
          submitting = false;
          showToast(`Welcome, ${data.user.name}.`);
          actions.updateTopbar();

          if (data.user.role === 'owner' && initialRole === 'owner') {
            close();
            actions.navigate('#partner');
          } else {
            actions.rerender();
            await loadProfileData();
          }
        } catch (err) {
          errorMsg = err.message || 'Authentication failed.';
          submitting = false;
          render();
        }
      },
    });

    if (errorMsg) {
      form.appendChild(el('div', { className: 'form-error', role: 'alert', text: errorMsg }));
    }

    if (mode === 'register') {
      form.appendChild(
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', text: 'Account Type' }),
          el(
            'div',
            { className: 'segmented-bar' },
            el('button', {
              type: 'button',
              className: `seg-btn ${role === 'customer' ? 'is-active' : ''}`,
              style: 'flex:1;',
              text: 'Diner / Customer',
              onClick: () => {
                role = 'customer';
                render();
              },
            }),
            el('button', {
              type: 'button',
              className: `seg-btn ${role === 'owner' ? 'is-active' : ''}`,
              style: 'flex:1;',
              text: 'Restaurant Owner',
              onClick: () => {
                role = 'owner';
                render();
              },
            })
          )
        )
      );

      form.appendChild(
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', for: 'auth-name', text: 'Full Name' }),
          el('input', {
            id: 'auth-name',
            type: 'text',
            className: 'form-input',
            required: true,
            placeholder: role === 'owner' ? 'Chef Vikramjit Singh' : 'Priya Menon',
            value: authVals.name,
            onInput: (e) => (authVals.name = e.target.value),
          })
        )
      );
    }

    form.appendChild(
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', for: 'auth-email', text: 'Email Address' }),
        el('input', {
          id: 'auth-email',
          type: 'email',
          className: 'form-input',
          required: true,
          placeholder: 'you@example.com',
          value: authVals.email,
          onInput: (e) => (authVals.email = e.target.value),
        })
      )
    );

    form.appendChild(
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', for: 'auth-pw', text: 'Password' }),
        el('input', {
          id: 'auth-pw',
          type: 'password',
          className: 'form-input',
          required: true,
          minlength: 6,
          placeholder: 'Minimum 6 characters',
          value: authVals.password,
          onInput: (e) => (authVals.password = e.target.value),
        })
      )
    );

    if (mode === 'register' && role === 'owner' && unclaimed.length > 0) {
      form.appendChild(
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', for: 'auth-claim', text: 'Assign Seeded Kitchen (Optional)' }),
          el(
            'select',
            {
              id: 'auth-claim',
              className: 'form-select',
              onChange: (e) => (authVals.claimRestaurantId = e.target.value),
            },
            el('option', { value: '', selected: authVals.claimRestaurantId === '', text: 'Launch my own new kitchen later' }),
            unclaimed.map((r) =>
              el('option', {
                value: String(r.id),
                selected: authVals.claimRestaurantId === String(r.id),
                text: `${r.name} · ${r.cuisine} (${r.city_area})`,
              })
            )
          )
        )
      );
    }

    form.appendChild(
      el('button', {
        type: 'submit',
        className: 'btn-primary',
        style: 'width:100%;margin-top:0.5rem;',
        disabled: submitting,
        text: submitting
          ? 'Please wait...'
          : mode === 'login'
            ? 'Sign In & Open Profile'
            : role === 'owner'
              ? 'Create Partner Account'
              : 'Create Account & Open Profile',
      })
    );

    body.appendChild(form);

    // Profile benefits preview + any guest session orders
    body.appendChild(
      el(
        'div',
        {
          style:
            'margin-top:1.75rem;padding-top:1.25rem;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:0.65rem;',
        },
        el('div', {
          style: 'font-family:var(--font-display);font-size:1.05rem;font-weight:600;',
          text: 'Inside your KhaanaX Profile',
        }),
        el('p', {
          className: 'form-hint',
          text: 'Order History — Access every past order, payment receipt, and live street-map tracker in one place.',
        }),
        el('p', {
          className: 'form-hint',
          text: 'Saved Addresses — Save Home, Work, and family addresses for one-tap autofill at checkout.',
        })
      )
    );

    if (state.recentOrderCodes.length > 0) {
      body.appendChild(
        el(
          'div',
          { style: 'margin-top:1.25rem;padding-top:1rem;border-top:1px solid var(--border);' },
          el('div', {
            className: 'form-label',
            style: 'margin-bottom:0.5rem;',
            text: 'Recent Orders in This Session',
          }),
          el(
            'div',
            { style: 'display:flex;gap:0.5rem;flex-wrap:wrap;' },
            state.recentOrderCodes.map((code) =>
              el('button', {
                type: 'button',
                className: 'btn-secondary btn-sm mono',
                text: `Track ${code}`,
                onClick: () => {
                  close();
                  actions.navigate(`#track/${code}`);
                },
              })
            )
          )
        )
      );
    }
  }

  function renderSignedInProfile(body) {
    // Identity strip
    body.appendChild(
      el(
        'div',
        { className: 'profile-identity-strip' },
        el(
          'div',
          { style: 'min-width:0;' },
          el('div', { style: 'font-weight:700;font-size:1rem;', text: state.user.name }),
          el('div', {
            className: 'form-hint',
            text: `${state.user.email} · ${state.user.role === 'owner' ? 'Restaurant Owner' : 'Diner'}`,
          })
        ),
        el(
          'div',
          { style: 'display:flex;gap:0.45rem;flex-shrink:0;' },
          state.user.role === 'owner'
            ? el('button', {
                type: 'button',
                className: 'btn-secondary btn-sm',
                text: 'Kitchen',
                onClick: () => {
                  close();
                  actions.navigate('#partner');
                },
              })
            : null,
          el('button', {
            type: 'button',
            className: 'btn-danger btn-sm',
            text: 'Sign Out',
            onClick: async () => {
              await actions.logout();
              orders = [];
              addresses = [];
              render();
            },
          })
        )
      )
    );

    // Profile Tabs: Order History | Saved Addresses
    body.appendChild(
      el(
        'div',
        { className: 'segmented-bar', role: 'tablist', style: 'margin-bottom:1.25rem;' },
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': activeProfileTab === 'orders' ? 'true' : 'false',
          className: `seg-btn ${activeProfileTab === 'orders' ? 'is-active' : ''}`,
          style: 'flex:1;',
          text: `Order History (${orders.length})`,
          onClick: () => {
            activeProfileTab = 'orders';
            render();
          },
        }),
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': activeProfileTab === 'addresses' ? 'true' : 'false',
          className: `seg-btn ${activeProfileTab === 'addresses' ? 'is-active' : ''}`,
          style: 'flex:1;',
          text: `Saved Addresses (${addresses.length})`,
          onClick: () => {
            activeProfileTab = 'addresses';
            render();
          },
        })
      )
    );

    if (loadingProfileData) {
      body.appendChild(
        el(
          'div',
          { className: 'empty-state', style: 'padding:2rem 1rem;' },
          el('p', { className: 'empty-state-text', style: 'margin:0;', text: 'Loading your profile...' })
        )
      );
      return;
    }

    if (activeProfileTab === 'orders') {
      renderOrdersTab(body);
    } else {
      renderAddressesTab(body);
    }
  }

  function renderOrdersTab(body) {
    if (orders.length === 0) {
      body.appendChild(
        el(
          'div',
          { className: 'empty-state', style: 'padding:2rem 1rem;' },
          el('h3', { className: 'empty-state-title', style: 'font-size:1.15rem;', text: 'No orders placed yet' }),
          el('p', {
            className: 'empty-state-text',
            text: 'Once you order from a local Indian kitchen while signed in, your complete order history and receipts will appear here.',
          }),
          el('button', {
            type: 'button',
            className: 'btn-primary btn-sm',
            text: 'Browse Local Kitchens',
            onClick: () => {
              close();
              actions.navigate('#home');
            },
          })
        )
      );
      return;
    }

    for (const order of orders) {
      const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.placed;
      const itemsLine = (order.items || [])
        .map((it) => `${it.quantity}× ${it.item_name}`)
        .join(' · ');

      body.appendChild(
        el(
          'article',
          { className: 'profile-order-card' },
          el(
            'div',
            { className: 'profile-order-top' },
            el(
              'div',
              {},
              el('strong', { style: 'font-size:0.96rem;', text: order.restaurantName }),
              el('div', {
                className: 'form-hint mono',
                text: `${order.orderCode} · ${formatClock(order.createdAt)}`,
              })
            ),
            el('span', { className: `status-text is-${order.status}`, text: meta.label })
          ),
          el('p', {
            style: 'font-size:0.86rem;color:var(--ink-secondary);margin:0.35rem 0;',
            text: itemsLine,
          }),
          el('p', {
            className: 'form-hint',
            text: `${order.deliveryAddress}, ${order.pincode}`,
          }),
          el(
            'div',
            { className: 'profile-order-footer' },
            el(
              'div',
              {},
              el('strong', { className: 'mono', text: formatINR(order.totalInr) }),
              el('span', { className: 'meta-sep', style: 'margin:0 0.4rem;', text: '·' }),
              el('span', { className: 'form-hint', text: order.payment?.maskedDetail || '' })
            ),
            el('button', {
              type: 'button',
              className: 'btn-secondary btn-sm',
              text: order.status === 'delivered' || order.status === 'declined' ? 'View Receipt' : 'Track Live',
              onClick: () => {
                close();
                actions.navigate(`#track/${order.orderCode}`);
              },
            })
          )
        )
      );
    }
  }

  function renderAddressesTab(body) {
    body.appendChild(
      el(
        'div',
        {
          style:
            'display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;gap:0.75rem;',
        },
        el('span', { className: 'form-hint', text: 'Saved addresses autofill during checkout.' }),
        el('button', {
          type: 'button',
          className: showAddAddressForm ? 'btn-ghost btn-sm' : 'btn-primary btn-sm',
          text: showAddAddressForm ? 'Cancel' : '+ Add Address',
          onClick: () => {
            showAddAddressForm = !showAddAddressForm;
            addressError = '';
            render();
          },
        })
      )
    );

    if (showAddAddressForm) {
      const form = el(
        'form',
        {
          className: 'saved-address-card',
          style: 'background-color:var(--bg);margin-bottom:1.25rem;',
          onSubmit: async (e) => {
            e.preventDefault();
            if (savingAddress) return;
            savingAddress = true;
            addressError = '';
            render();
            try {
              await api.createAddress(addrVals);
              const res = await api.getAddresses();
              addresses = res.addresses || [];
              showAddAddressForm = false;
              savingAddress = false;
              addrVals.streetAddress = '';
              addrVals.instructions = '';
              addrVals.isDefault = false;
              showToast('Delivery address saved.');
              render();
            } catch (err) {
              addressError = err.message || 'Unable to save address.';
              savingAddress = false;
              render();
            }
          },
        },
        addressError ? el('div', { className: 'form-error', role: 'alert', text: addressError }) : null,
        el(
          'div',
          { className: 'form-grid' },
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', text: 'Label' }),
            el(
              'select',
              {
                className: 'form-select',
                onChange: (e) => (addrVals.label = e.target.value),
              },
              ['Home', 'Work', 'Family', 'Other'].map((lbl) =>
                el('option', { value: lbl, selected: addrVals.label === lbl, text: lbl })
              )
            )
          ),
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', text: 'Pincode' }),
            el('input', {
              type: 'text',
              className: 'form-input mono',
              required: true,
              maxlength: 6,
              placeholder: '560038',
              value: addrVals.pincode,
              onInput: (e) => (addrVals.pincode = e.target.value),
            })
          ),
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', text: 'Recipient Name' }),
            el('input', {
              type: 'text',
              className: 'form-input',
              required: true,
              value: addrVals.recipientName,
              onInput: (e) => (addrVals.recipientName = e.target.value),
            })
          ),
          el(
            'div',
            { className: 'form-field' },
            el('label', { className: 'form-label', text: 'Mobile Number' }),
            el('input', {
              type: 'tel',
              className: 'form-input mono',
              required: true,
              placeholder: '9876543210',
              value: addrVals.phone,
              onInput: (e) => (addrVals.phone = e.target.value),
            })
          ),
          el(
            'div',
            { className: 'form-field is-full' },
            el('label', { className: 'form-label', text: 'Flat / House No., Street & Landmark' }),
            el('input', {
              type: 'text',
              className: 'form-input',
              required: true,
              placeholder: '42, 12th Main, Indiranagar',
              value: addrVals.streetAddress,
              onInput: (e) => (addrVals.streetAddress = e.target.value),
            })
          ),
          el(
            'div',
            { className: 'form-field is-full' },
            el('label', { className: 'form-label', text: 'Delivery Note (Optional)' }),
            el('input', {
              type: 'text',
              className: 'form-input',
              placeholder: 'Leave with security gate',
              value: addrVals.instructions,
              onInput: (e) => (addrVals.instructions = e.target.value),
            })
          )
        ),
        el(
          'label',
          { className: 'veg-toggle', style: 'margin-bottom:0.9rem;' },
          el('input', {
            type: 'checkbox',
            checked: addrVals.isDefault,
            onChange: (e) => (addrVals.isDefault = e.target.checked),
          }),
          el('span', { text: 'Set as default delivery address' })
        ),
        el('button', {
          type: 'submit',
          className: 'btn-primary btn-sm',
          style: 'width:100%;',
          disabled: savingAddress,
          text: savingAddress ? 'Saving...' : 'Save Delivery Address',
        })
      );
      body.appendChild(form);
    }

    if (addresses.length === 0 && !showAddAddressForm) {
      body.appendChild(
        el(
          'div',
          { className: 'empty-state', style: 'padding:2rem 1rem;' },
          el('h3', { className: 'empty-state-title', style: 'font-size:1.15rem;', text: 'No saved addresses yet' }),
          el('p', {
            className: 'empty-state-text',
            text: 'Save your Home or Work delivery address so checkout fills in automatically.',
          }),
          el('button', {
            type: 'button',
            className: 'btn-primary btn-sm',
            text: '+ Add Your First Address',
            onClick: () => {
              showAddAddressForm = true;
              render();
            },
          })
        )
      );
      return;
    }

    for (const addr of addresses) {
      body.appendChild(
        el(
          'article',
          { className: 'saved-address-card' },
          el(
            'div',
            { className: 'saved-address-top' },
            el(
              'div',
              { style: 'display:flex;align-items:center;gap:0.5rem;' },
              el('strong', { style: 'font-size:0.95rem;', text: addr.label }),
              addr.is_default
                ? [
                    el('span', { className: 'meta-sep', text: '·' }),
                    el('span', { style: 'font-size:0.78rem;font-weight:600;color:var(--veg);', text: 'Default' }),
                  ]
                : null
            ),
            el('span', { className: 'mono form-hint', text: addr.pincode })
          ),
          el('div', {
            style: 'font-size:0.875rem;color:var(--ink);margin-bottom:0.2rem;',
            text: `${addr.recipient_name} · ${addr.phone}`,
          }),
          el('div', {
            style: 'font-size:0.86rem;color:var(--ink-secondary);',
            text: addr.street_address,
          }),
          addr.instructions
            ? el('div', { className: 'form-hint', style: 'margin-top:0.25rem;', text: `Note: ${addr.instructions}` })
            : null,
          el(
            'div',
            { className: 'saved-address-actions' },
            !addr.is_default
              ? el('button', {
                  type: 'button',
                  className: 'btn-secondary btn-sm',
                  text: 'Set as Default',
                  onClick: async () => {
                    try {
                      await api.setDefaultAddress(addr.id);
                      const res = await api.getAddresses();
                      addresses = res.addresses || [];
                      showToast(`${addr.label} set as default address.`);
                      render();
                    } catch (err) {
                      showToast(err.message, 'error');
                    }
                  },
                })
              : el('span', { className: 'form-hint', text: 'Selected automatically at checkout' }),
            el('button', {
              type: 'button',
              className: 'btn-danger btn-sm',
              text: 'Remove',
              onClick: async () => {
                try {
                  await api.deleteAddress(addr.id);
                  const res = await api.getAddresses();
                  addresses = res.addresses || [];
                  showToast('Saved address removed.');
                  render();
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            })
          )
        )
      );
    }
  }

  render();
  if (state.user) {
    await loadProfileData();
  }
}
