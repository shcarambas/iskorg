import { openResetPasswordModal } from '../components/modals.js';
import { icon } from '../icons.js';
import { appState, escapeHtml, getMemberScopeLabel, getRoleBadgeLabel, getRoleLabel, isOrgLeader, notify, parseJsonResponse, renderAvatar, showToast } from '../state.js';

export function renderLanding() {
  const members = appState.data?.members || [];
  const activeDemos = members.filter((m) => !m.isOffboarded).slice(0, 6);

  return `
    <div class="landing-page">
      <header class="landing-nav">
        <div class="flex items-center gap-2">
          <img src="/assets/logo-icon.png" alt="IskOrg" class="brand-logo-img" />
          <div>
            <div class="font-bold text-base" style="line-height:1.1;">IskOrg</div>
            <div class="text-xs text-muted">Student Organization OS</div>
          </div>
        </div>
        <div class="flex items-center gap-3">
          <span class="badge badge-accent">AY 2026–2027 · UP Diliman</span>
          <button class="btn" id="btn-go-register">
            Register Organization
          </button>
          <button class="btn btn-primary" id="landing-quick-enter">
            Open Workspace ${icon('arrowRight', 14)}
          </button>
        </div>
      </header>

      <main class="landing-hero-centered">
        <div class="landing-brand-lockup">
          <img src="/assets/logo-full.png" alt="iskOrg" class="landing-logo-full" />
          <p class="landing-sub" style="font-size:15px;margin:10px 0 0;">
            Your best friend for getting your whole organization on track!
          </p>
        </div>

        <div class="login-card" style="width:100%;">
          <div class="flex items-center justify-between mb-3">
            <div>
              <h2 class="text-lg font-bold" style="margin:0;">IskOrg Member Portal</h2>
              <div class="text-xs text-muted">Association of Business Administration Majors (ABAM)</div>
            </div>
            <span class="badge">${icon('lock', 12)} RBAC Protected</span>
          </div>

          <div id="login-error-box" style="display:none;" class="badge badge-danger mb-3 w-full"></div>

          <form id="login-form" class="flex-col gap-3">
            <div>
              <label class="text-xs font-semibold text-secondary" for="login-email">UP Mail (@up.edu.ph)</label>
              <input id="login-email" type="email" class="input mt-1" value="olivia.rodrigo@up.edu.ph" placeholder="name@up.edu.ph" required />
            </div>
            <div>
              <div class="flex items-center justify-between">
                <label class="text-xs font-semibold text-secondary" for="login-password">Password</label>
                <button type="button" id="btn-forgot-password" class="btn btn-ghost btn-sm" style="padding:2px 4px;font-size:11.5px;color:var(--accent-text);">
                  Forgot password?
                </button>
              </div>
              <input id="login-password" type="password" class="input mt-1" value="upd-2027" placeholder="••••••••" required />
            </div>
            <button type="submit" class="btn btn-primary w-full" style="padding:9px 14px;">
              Sign In with Email
            </button>
          </form>

          <button id="btn-sso-login" class="btn w-full mt-2" style="padding:9px 14px;">
            ${icon('shield', 15)} Continue with UP Diliman SSO (@up.edu.ph)
          </button>

          <div class="divider-text">Instant Demo Role Access</div>

          <div class="flex-col gap-2">
            ${activeDemos.map((m) => {
              const scope = getMemberScopeLabel(m);
              return `
                <button class="btn w-full justify-between" data-demo-user="${m.id}" style="padding:7px 10px;">
                  <span class="flex items-center gap-2 truncate">
                    ${renderAvatar(m, '', 'width:24px;height:24px;font-size:10px;')}
                    <span class="text-xs font-semibold">${escapeHtml(m.name)}</span>
                    ${scope ? `<span class="text-xs text-muted truncate">· ${escapeHtml(scope)}</span>` : ''}
                  </span>
                  <span class="badge" style="font-size:10.5px;">${escapeHtml(getRoleBadgeLabel(m))}</span>
                </button>
              `;
            }).join('')}
          </div>
          <div class="text-xs text-muted mt-3">
            Tip: Try logging in as offboarded alumni <code>taylor.swift@up.edu.ph</code> to test immediate access revocation.
          </div>
          <div class="mt-3" style="padding-top:10px;border-top:1px solid var(--border);text-align:center;">
            <button class="btn btn-ghost btn-sm w-full" id="btn-card-register">
              New organization? Apply for dashboard access ${icon('arrowRight', 13)}
            </button>
          </div>
        </div>
      </main>
    </div>
  `;
}

export function bindLandingEvents() {
  async function performLogin(payload) {
    const errBox = document.getElementById('login-error-box');
    if (errBox) errBox.style.display = 'none';
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await parseJsonResponse(res, '/api/login');
      if (!res.ok) {
        if (errBox) {
          errBox.style.display = 'flex';
          errBox.style.padding = '8px 10px';
          errBox.style.borderRadius = '8px';
          errBox.style.whiteSpace = 'normal';
          errBox.innerHTML = `${icon('lock', 14)} <span>${escapeHtml(json.error)}</span>`;
        }
        return;
      }
      appState.currentUserId = json.member.id;
      appState.execomView = isOrgLeader(json.member) ? 'master' : (json.member.departmentId || 'master');
      appState.screen = 'app';
      appState.route = 'dashboard';
      showToast(`Signed in as ${json.member.name} (${getRoleLabel(json.member.role)}).`);
      notify();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  document.getElementById('login-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email')?.value || '';
    const password = document.getElementById('login-password')?.value || '';
    performLogin({ email, password });
  });

  document.getElementById('btn-forgot-password')?.addEventListener('click', () => {
    const email = document.getElementById('login-email')?.value || '';
    openResetPasswordModal(email);
  });

  document.getElementById('btn-sso-login')?.addEventListener('click', () => {
    const email = document.getElementById('login-email')?.value || 'olivia.rodrigo@up.edu.ph';
    performLogin({ email, sso: true });
  });

  const openRegister = () => {
    appState.lastOrgApplication = null;
    appState.screen = 'register';
    notify();
  };

  document.getElementById('btn-go-register')?.addEventListener('click', openRegister);
  document.getElementById('btn-card-register')?.addEventListener('click', openRegister);

  document.getElementById('landing-quick-enter')?.addEventListener('click', () => {
    performLogin({ memberId: 'u-maya' });
  });

  document.querySelectorAll('[data-demo-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      performLogin({ memberId: btn.getAttribute('data-demo-user') });
    });
  });
}
