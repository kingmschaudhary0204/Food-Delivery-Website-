import { el, clear, formatINR, formatClock, ORDER_STATUS_META, showToast } from '../dom.js';
import { api, setAuthToken } from '../api.js';
import { state } from '../store.js';

let activeModalGen = 0;

function isValidEmailClient(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Slide-in 'User Profile' & Auth modal triggered by clicking #nav-auth-btn (Sign In / User)
 * or navigating to #login / #signup.
 * Mounts immediately without blocking on network requests, reads live input values on submit
 * (autofill-safe), and validates inline so login and signup always give clear feedback.
 */
export function openAuthModal(modalRoot, initialMode, initialRole, actions, options = {}) {
  if (!modalRoot) return;

  const myGen = ++activeModalGen;
  const isCheckoutGate = options?.reason === 'checkout';
  const onSuccess = typeof options?.onSuccess === 'function' ? options.onSuccess : null;
  let mode = initialMode === 'register' ? 'register' : 'login';
  let role = initialRole === 'owner' ? 'owner' : 'customer';
  let activeProfileTab = 'orders'; // 'orders' | 'addresses'

  let unclaimed = [];
  let errorMsg = '';
  let submitting = false;
  let showPassword = false;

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

  // Mount persistent panel shell once so tab/mode switches never replay the slide-in animation
  clear(modalRoot);
  modalRoot.classList.add('is-slide-panel');
  modalRoot.hidden = false;

  const headerTitle = el('h2', { className: 'modal-title', text: 'User Profile' });
  const headerSubtitle = el('p', { className: 'form-hint', text: '' });
  const body = el('div', { className: 'profile-slide-body' });

  function isAlive() {
    return myGen === activeModalGen && !modalRoot.hidden;
  }

  function close() {
    activeModalGen += 1;
    clear(modalRoot);
    modalRoot.classList.remove('is-slide-panel');
    modalRoot.hidden = true;
    if (window.location.hash === '#login' || window.location.hash === '#signup' || window.location.hash === '#register') {
      actions.navigate('#home');
    }
  }

  const panel = el(
    'div',
    {
      className: 'profile-slide-panel',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'User Profile & Account Access',
    },
    el(
      'div',
      { className: 'modal-header' },
      el('div', {}, headerTitle, headerSubtitle),
      el('button', {
        type: 'button',
        className: 'btn-ghost btn-sm',
        text: 'Close',
        onClick: close,
      })
    ),
    body
  );

  modalRoot.appendChild(panel);

  async function loadProfileData() {
    if (!state.user || !isAlive()) return;
    loadingProfileData = true;
    renderBody();
    try {
      const [ordersRes, addrRes] = await Promise.all([
        api.getMyOrders(),
        api.getAddresses(),
      ]);
      if (!isAlive()) return;
      orders = ordersRes.orders || [];
      addresses = addrRes.addresses || [];
      addrVals.recipientName = state.user?.name || '';
    } catch (err) {
      if (isAlive()) {
        showToast(err.message || 'Could not load profile details.', 'error');
      }
    } finally {
      if (isAlive()) {
        loadingProfileData = false;
        renderBody();
      }
    }
  }

  // Fetch unclaimed kitchens in the background without blocking modal opening
  if (!state.user) {
    api
      .getUnclaimedRestaurants()
      .then((res) => {
        if (!isAlive() || state.user) return;
        unclaimed = res.restaurants || [];
        if (unclaimed.length > 0 && !authVals.claimRestaurantId) {
          authVals.claimRestaurantId = String(unclaimed[0].id);
        }
        // Only refresh DOM if currently viewing the owner registration select
        if (mode === 'register' && role === 'owner' && !submitting) {
          const existingSelect = body.querySelector('#auth-claim');
          if (!existingSelect) {
            renderBody();
          }
        }
      })
      .catch(() => {
        unclaimed = [];
      });
  }

  function renderBody() {
    if (!isAlive()) return;
    clear(body);

    if (!state.user) {
      headerTitle.textContent = isCheckoutGate
        ? mode === 'login'
          ? 'Sign In to Order'
          : 'Create Account to Order'
        : mode === 'login'
          ? 'Sign In to KhaanaX'
          : 'Create Your Account';
      headerSubtitle.textContent = isCheckoutGate
        ? 'Sign in or create an account to complete your order and track delivery live'
        : mode === 'login'
          ? 'Access order history, saved delivery addresses & Partner Kitchen'
          : 'Join as a diner or restaurant owner in seconds';
      renderSignedOutAuth(body);
    } else {
      headerTitle.textContent = 'User Profile';
      headerSubtitle.textContent = 'Order history, saved delivery addresses & account settings';
      renderSignedInProfile(body);
    }
  }

  function renderSignedOutAuth(container) {
    // Mode switcher (Sign In vs Create Account)
    container.appendChild(
      el(
        'div',
        { className: 'segmented-bar', role: 'tablist', style: 'margin-bottom:1.15rem;' },
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': mode === 'login' ? 'true' : 'false',
          className: `seg-btn ${mode === 'login' ? 'is-active' : ''}`,
          style: 'flex:1;',
          text: 'Sign In',
          onClick: () => {
            if (mode === 'login') return;
            mode = 'login';
            errorMsg = '';
            renderBody();
          },
        }),
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': mode === 'register' ? 'true' : 'false',
          className: `seg-btn ${mode === 'register' ? 'is-active' : ''}`,
          style: 'flex:1;',
          text: 'Create Account',
          onClick: () => {
            if (mode === 'register') return;
            mode = 'register';
            errorMsg = '';
            renderBody();
          },
        })
      )
    );

    let nameInput = null;
    let claimSelect = null;

    const emailInput = el('input', {
      id: 'auth-email',
      name: 'email',
      type: 'email',
      autocomplete: 'email',
      className: 'form-input',
      placeholder: 'you@example.com',
      value: authVals.email,
      disabled: submitting,
      onInput: (e) => {
        authVals.email = e.target.value;
      },
      onChange: (e) => {
        authVals.email = e.target.value;
      },
    });

    const passwordInput = el('input', {
      id: 'auth-pw',
      name: 'password',
      type: showPassword ? 'text' : 'password',
      autocomplete: mode === 'login' ? 'current-password' : 'new-password',
      className: 'form-input auth-pw-input',
      placeholder: 'Minimum 6 characters',
      value: authVals.password,
      disabled: submitting,
      onInput: (e) => {
        authVals.password = e.target.value;
      },
      onChange: (e) => {
        authVals.password = e.target.value;
      },
    });

    const togglePwBtn = el('button', {
      type: 'button',
      className: 'auth-pw-toggle',
      text: showPassword ? 'Hide' : 'Show',
      'aria-label': showPassword ? 'Hide password' : 'Show password',
      onClick: () => {
        showPassword = !showPassword;
        passwordInput.type = showPassword ? 'text' : 'password';
        togglePwBtn.textContent = showPassword ? 'Hide' : 'Show';
        togglePwBtn.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
        passwordInput.focus();
      },
    });

    const form = el('form', {
      noValidate: true,
      onSubmit: async (e) => {
        e.preventDefault();
        if (submitting) return;

        // Read live DOM values directly so browser autofill / paste always works
        if (nameInput) authVals.name = nameInput.value;
        authVals.email = emailInput.value;
        authVals.password = passwordInput.value;
        if (claimSelect) authVals.claimRestaurantId = claimSelect.value;

        const cleanName = authVals.name.trim();
        const cleanEmail = authVals.email.trim().toLowerCase();
        const cleanPassword = authVals.password;

        // Explicit inline client-side validation with clear messages
        if (mode === 'register' && (cleanName.length < 2 || cleanName.length > 80)) {
          errorMsg = 'Please enter your full name (at least 2 characters).';
          renderBody();
          body.querySelector('#auth-name')?.focus();
          return;
        }
        if (!cleanEmail || !isValidEmailClient(cleanEmail)) {
          errorMsg = 'Please enter a valid email address (for example, name@example.com).';
          renderBody();
          body.querySelector('#auth-email')?.focus();
          return;
        }
        if (cleanPassword.length < 6) {
          errorMsg = 'Password must be at least 6 characters long.';
          renderBody();
          body.querySelector('#auth-pw')?.focus();
          return;
        }

        submitting = true;
        errorMsg = '';
        renderBody();

        try {
          let data;
          if (mode === 'login') {
            data = await api.login({ email: cleanEmail, password: cleanPassword });
          } else {
            data = await api.register({
              name: cleanName,
              email: cleanEmail,
              password: cleanPassword,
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
          authVals.password = '';
          showToast(
            mode === 'register'
              ? `Account created! Welcome to KhaanaX, ${data.user.name}.`
              : `Welcome back, ${data.user.name}.`
          );
          actions.updateTopbar();

          if (onSuccess) {
            close();
            actions.rerender();
            onSuccess();
          } else if (data.user.role === 'owner' && (initialRole === 'owner' || mode === 'register')) {
            close();
            actions.navigate('#partner');
          } else {
            if (
              window.location.hash === '#login' ||
              window.location.hash === '#signup' ||
              window.location.hash === '#register'
            ) {
              window.location.hash = '#home';
            }
            actions.rerender();
            await loadProfileData();
          }
        } catch (err) {
          errorMsg = err.message || 'Authentication failed. Please try again.';
          submitting = false;
          renderBody();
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
                if (role === 'customer') return;
                if (nameInput) authVals.name = nameInput.value;
                authVals.email = emailInput.value;
                authVals.password = passwordInput.value;
                role = 'customer';
                renderBody();
              },
            }),
            el('button', {
              type: 'button',
              className: `seg-btn ${role === 'owner' ? 'is-active' : ''}`,
              style: 'flex:1;',
              text: 'Restaurant Owner',
              onClick: () => {
                if (role === 'owner') return;
                if (nameInput) authVals.name = nameInput.value;
                authVals.email = emailInput.value;
                authVals.password = passwordInput.value;
                role = 'owner';
                renderBody();
              },
            })
          )
        )
      );

      nameInput = el('input', {
        id: 'auth-name',
        name: 'name',
        type: 'text',
        autocomplete: 'name',
        className: 'form-input',
        placeholder: role === 'owner' ? 'Chef Vikramjit Singh' : 'Priya Menon',
        value: authVals.name,
        disabled: submitting,
        onInput: (e) => {
          authVals.name = e.target.value;
        },
        onChange: (e) => {
          authVals.name = e.target.value;
        },
      });

      form.appendChild(
        el(
          'div',
          { className: 'form-field' },
          el('label', { className: 'form-label', for: 'auth-name', text: 'Full Name' }),
          nameInput
        )
      );
    }

    form.appendChild(
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', for: 'auth-email', text: 'Email Address' }),
        emailInput
      )
    );

    form.appendChild(
      el(
        'div',
        { className: 'form-field' },
        el('label', { className: 'form-label', for: 'auth-pw', text: 'Password' }),
        el('div', { className: 'auth-pw-wrap' }, passwordInput, togglePwBtn),
        mode === 'register'
          ? el('span', { className: 'form-hint', text: 'Use at least 6 characters.' })
          : null
      )
    );

    if (mode === 'register' && role === 'owner' && unclaimed.length > 0) {
      claimSelect = el(
        'select',
        {
          id: 'auth-claim',
          name: 'claimRestaurantId',
          className: 'form-select',
          disabled: submitting,
          onChange: (e) => {
            authVals.claimRestaurantId = e.target.value;
          },
        },
        el('option', {
          value: '',
          selected: authVals.claimRestaurantId === '',
          text: 'Launch my own new kitchen later',
        }),
        unclaimed.map((r) =>
          el('option', {
            value: String(r.id),
            selected: authVals.claimRestaurantId === String(r.id),
            text: `${r.name} · ${r.cuisine} (${r.city_area})`,
          })
        )
      );

      form.appendChild(
        el(
          'div',
          { className: 'form-field' },
          el('label', {
            className: 'form-label',
            for: 'auth-claim',
            text: 'Assign Seeded Kitchen (Optional)',
          }),
          claimSelect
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
          ? mode === 'login'
            ? 'Signing in...'
            : 'Creating account...'
          : isCheckoutGate
            ? mode === 'login'
              ? 'Sign In & Continue to Checkout'
              : 'Create Account & Continue to Checkout'
            : mode === 'login'
              ? 'Sign In & Open Profile'
              : role === 'owner'
                ? 'Create Partner Account'
                : 'Create Account & Open Profile',
      })
    );

    container.appendChild(form);

    // Clear inline switch prompt between Login and Sign Up
    container.appendChild(
      el(
        'div',
        { className: 'auth-switch-prompt' },
        el('span', {
          className: 'form-hint',
          text: mode === 'login' ? 'New to KhaanaX?' : 'Already have an account?',
        }),
        el('button', {
          type: 'button',
          className: 'auth-switch-link',
          text: mode === 'login' ? 'Create an account' : 'Sign in instead',
          onClick: () => {
            mode = mode === 'login' ? 'register' : 'login';
            errorMsg = '';
            renderBody();
          },
        })
      )
    );

    // Profile benefits preview + any guest session orders
    container.appendChild(
      el(
        'div',
        {
          style:
            'margin-top:1.35rem;padding-top:1.15rem;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:0.65rem;',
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
      container.appendChild(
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

  function renderSignedInProfile(container) {
    // Identity strip
    container.appendChild(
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
              mode = 'login';
              errorMsg = '';
              renderBody();
            },
          })
        )
      )
    );

    // Profile Tabs: Order History | Saved Addresses
    container.appendChild(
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
            renderBody();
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
            renderBody();
          },
        })
      )
    );

    if (loadingProfileData) {
      container.appendChild(
        el(
          'div',
          { className: 'empty-state', style: 'padding:2rem 1rem;' },
          el('p', { className: 'empty-state-text', style: 'margin:0;', text: 'Loading your profile...' })
        )
      );
      return;
    }

    if (activeProfileTab === 'orders') {
      renderOrdersTab(container);
    } else {
      renderAddressesTab(container);
    }
  }

  function renderOrdersTab(container) {
    if (orders.length === 0) {
      container.appendChild(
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

      container.appendChild(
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

  function renderAddressesTab(container) {
    container.appendChild(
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
            renderBody();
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
            renderBody();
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
              renderBody();
            } catch (err) {
              addressError = err.message || 'Unable to save address.';
              savingAddress = false;
              renderBody();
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
      container.appendChild(form);
    }

    if (addresses.length === 0 && !showAddAddressForm) {
      container.appendChild(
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
              renderBody();
            },
          })
        )
      );
      return;
    }

    for (const addr of addresses) {
      container.appendChild(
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
                      renderBody();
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
                  renderBody();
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

  renderBody();
  if (state.user) {
    loadProfileData();
  }
}
