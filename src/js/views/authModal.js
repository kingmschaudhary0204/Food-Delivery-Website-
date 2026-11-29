import { el, clear, showToast } from '../dom.js';
import { api, setAuthToken } from '../api.js';
import { state } from '../store.js';

export async function openAuthModal(modalRoot, initialMode, initialRole, actions) {
  if (state.user) {
    renderAccountModal(modalRoot, actions);
    return;
  }

  let mode = initialMode === 'register' ? 'register' : 'login';
  let role = initialRole === 'owner' ? 'owner' : 'customer';
  let unclaimed = [];
  let errorMsg = '';
  let submitting = false;

  const vals = {
    name: '',
    email: '',
    password: '',
    claimRestaurantId: '',
  };

  try {
    const res = await api.getUnclaimedRestaurants();
    unclaimed = res.restaurants || [];
    if (unclaimed.length > 0) {
      vals.claimRestaurantId = String(unclaimed[0].id);
    }
  } catch {
    unclaimed = [];
  }

  function close() {
    clear(modalRoot);
    modalRoot.hidden = true;
  }

  function render() {
    clear(modalRoot);
    modalRoot.hidden = false;

    const dialog = el('div', {
      className: 'modal-dialog is-compact',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': mode === 'login' ? 'Sign In' : 'Create KhaanaX Account',
    });

    dialog.appendChild(
      el(
        'div',
        { className: 'modal-header' },
        el('h2', { className: 'modal-title', text: mode === 'login' ? 'Sign In to KhaanaX' : 'Create Account' }),
        el('button', { type: 'button', className: 'btn-ghost btn-sm', text: 'Close', onClick: close })
      )
    );

    const form = el('form', {
      className: 'modal-body',
      onSubmit: async (e) => {
        e.preventDefault();
        if (submitting) return;
        submitting = true;
        errorMsg = '';
        render();

        try {
          let data;
          if (mode === 'login') {
            data = await api.login({ email: vals.email, password: vals.password });
          } else {
            data = await api.register({
              name: vals.name,
              email: vals.email,
              password: vals.password,
              role,
              claimRestaurantId:
                role === 'owner' && vals.claimRestaurantId ? Number(vals.claimRestaurantId) : undefined,
            });
          }

          setAuthToken(data.token);
          state.user = data.user;
          close();
          showToast(`Welcome, ${data.user.name}.`);
          actions.updateTopbar();

          if (data.user.role === 'owner') {
            actions.navigate('#partner');
          } else {
            actions.rerender();
          }
        } catch (err) {
          errorMsg = err.message || 'Authentication failed.';
          submitting = false;
          render();
        }
      },
    });

    // Mode switcher
    form.appendChild(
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
            value: vals.name,
            onInput: (e) => (vals.name = e.target.value),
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
          value: vals.email,
          onInput: (e) => (vals.email = e.target.value),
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
          value: vals.password,
          onInput: (e) => (vals.password = e.target.value),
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
              onChange: (e) => (vals.claimRestaurantId = e.target.value),
            },
            el('option', { value: '', selected: vals.claimRestaurantId === '', text: 'Launch my own new kitchen later' }),
            unclaimed.map((r) =>
              el('option', {
                value: String(r.id),
                selected: vals.claimRestaurantId === String(r.id),
                text: `${r.name} · ${r.cuisine} (${r.city_area})`,
              })
            )
          ),
          el('p', {
            className: 'form-hint',
            text: 'Claim a seeded Indian kitchen to manage its live menu and incoming orders immediately.',
          })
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
            ? 'Sign In'
            : role === 'owner'
              ? 'Create Partner Account'
              : 'Create Customer Account',
      })
    );

    dialog.appendChild(form);
    modalRoot.appendChild(dialog);
  }

  render();
}

function renderAccountModal(modalRoot, actions) {
  clear(modalRoot);
  modalRoot.hidden = false;

  function close() {
    clear(modalRoot);
    modalRoot.hidden = true;
  }

  modalRoot.appendChild(
    el(
      'div',
      { className: 'modal-dialog is-compact', role: 'dialog', 'aria-modal': 'true' },
      el(
        'div',
        { className: 'modal-header' },
        el('h2', { className: 'modal-title', text: 'Account' }),
        el('button', { type: 'button', className: 'btn-ghost btn-sm', text: 'Close', onClick: close })
      ),
      el(
        'div',
        { className: 'modal-body' },
        el('div', { style: 'font-weight:700;font-size:1.05rem;', text: state.user.name }),
        el('div', { className: 'form-hint', style: 'margin:0.2rem 0 1.25rem;', text: `${state.user.email} · ${state.user.role === 'owner' ? 'Restaurant Owner' : 'Diner Account'}` }),
        el(
          'div',
          { style: 'display:flex;gap:0.75rem;flex-wrap:wrap;' },
          state.user.role === 'owner'
            ? el('button', {
                type: 'button',
                className: 'btn-primary',
                text: 'Open Partner Kitchen',
                onClick: () => {
                  close();
                  actions.navigate('#partner');
                },
              })
            : null,
          el('button', {
            type: 'button',
            className: 'btn-danger',
            text: 'Sign Out',
            onClick: async () => {
              await actions.logout();
              close();
            },
          })
        )
      )
    )
  );
}
