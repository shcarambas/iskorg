import { icon } from '../icons.js';
import { appState, escapeHtml, notify, parseJsonResponse, showToast } from '../state.js';

export function renderRegistration() {
  const submittedApp = appState.lastOrgApplication || null;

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
        <div class="flex items-center gap-3 landing-nav-actions">
          <span class="badge badge-accent">AY 2026–2027 · UP Diliman</span>
          <button class="btn" id="btn-reg-back-login">
            ${icon('arrowLeft', 14)} Back to Sign In
          </button>
        </div>
      </header>

      <main class="landing-hero" style="align-items:flex-start;">
        <div>
          <span class="badge badge-accent mb-3">${icon('shield', 12)} Organization Onboarding</span>
          <h1 class="landing-headline" style="margin-top:8px;">Apply for Dashboard Access</h1>
          <p class="landing-sub" style="font-size:16px;margin-bottom:18px;">
            Register your student organization to get a dedicated IskOrg workspace. Once approved, your <strong>President</strong> and <strong>Assistant Vice Presidents (AVPs)</strong> can add members directly by linking their <code>@up.edu.ph</code> UP Mail.
          </p>
          <div class="card card-body" style="max-width:460px;">
            <div class="text-xs font-bold text-muted mb-2" style="text-transform:uppercase;">How Onboarding Works</div>
            <div class="flex-col gap-2 text-sm text-secondary">
              <div><strong>1. Submit Org Application:</strong> Provide your organization details and President's UP Mail.</div>
              <div><strong>2. Dashboard Approval:</strong> Your organization workspace and departments are provisioned.</div>
              <div><strong>3. Add Members via UP Mail:</strong> The President and AVPs invite and assign members in <strong>Admin Controls</strong> using their <code>@up.edu.ph</code> email.</div>
            </div>
          </div>
        </div>

        <div class="login-card" style="max-width:480px;width:100%;">
          ${submittedApp ? `
            <div class="flex items-center gap-2 mb-3">
              <span class="badge badge-success">${icon('check', 12)} Application Submitted</span>
              <span class="badge mono">${escapeHtml(submittedApp.id)}</span>
            </div>
            <h2 class="text-lg font-bold" style="margin:0 0 6px;">${escapeHtml(submittedApp.orgName)}</h2>
            <p class="text-sm text-secondary mb-4">
              Your application for dashboard access is now <strong>${escapeHtml(submittedApp.status)}</strong>. Once approved, <strong>${escapeHtml(submittedApp.presidentName)}</strong> (<code>${escapeHtml(submittedApp.presidentEmail)}</code>) and department AVPs can add members linked to their UP Mail inside Admin Controls.
            </p>
            <div class="flex gap-2" style="flex-wrap:wrap;">
              <button class="btn btn-primary" id="btn-reg-done-login">Return to Sign In</button>
              <button class="btn" id="btn-reg-another">Submit Another Application</button>
            </div>
          ` : `
            <div class="flex items-center justify-between mb-3">
              <div>
                <h2 class="text-lg font-bold" style="margin:0;">Organization Registration</h2>
                <div class="text-xs text-muted">Apply for IskOrg dashboard access</div>
              </div>
              <span class="badge">${icon('lock', 12)} UP Mail Verified</span>
            </div>

            <div id="reg-error-box" style="display:none;" class="badge badge-danger mb-3 w-full"></div>

            <form id="org-register-form" class="flex-col gap-3">
              <div>
                <label class="text-xs font-semibold text-secondary" for="reg-org-name">Organization Name</label>
                <input id="reg-org-name" class="input mt-1" placeholder="e.g., UP Diliman Junior Marketing Association" required />
              </div>

              <div class="grid-2">
                <div>
                  <label class="text-xs font-semibold text-secondary" for="reg-short-name">Acronym / Short Name</label>
                  <input id="reg-short-name" class="input mt-1" placeholder="e.g., UP BAC" />
                </div>
                <div>
                  <label class="text-xs font-semibold text-secondary" for="reg-category">Category</label>
                  <select id="reg-category" class="select mt-1">
                    <option value="Academic">Academic</option>
                    <option value="Business & Finance">Business &amp; Finance</option>
                    <option value="Technology">Technology</option>
                    <option value="Socio-Civic">Socio-Civic</option>
                    <option value="Special Interest">Special Interest</option>
                  </select>
                </div>
              </div>

              <div class="grid-2">
                <div>
                  <label class="text-xs font-semibold text-secondary" for="reg-campus">Campus / Unit</label>
                  <input id="reg-campus" class="input mt-1" value="UP Diliman" />
                </div>
                <div>
                  <label class="text-xs font-semibold text-secondary" for="reg-ay">Academic Year</label>
                  <input id="reg-ay" class="input mt-1" value="AY 2026–2027" />
                </div>
              </div>

              <div>
                <label class="text-xs font-semibold text-secondary" for="reg-pres-name">Organization President Name</label>
                <input id="reg-pres-name" class="input mt-1" placeholder="e.g., Juan Dela Cruz" required />
              </div>

              <div>
                <label class="text-xs font-semibold text-secondary" for="reg-pres-email">President UP Mail (@up.edu.ph)</label>
                <input id="reg-pres-email" type="email" class="input mt-1" placeholder="jdelacruz@up.edu.ph" required />
              </div>

              <div>
                <label class="text-xs font-semibold text-secondary" for="reg-purpose">Purpose / Notes (Optional)</label>
                <textarea id="reg-purpose" class="textarea mt-1" rows="2" placeholder="Briefly describe your departments and dashboard needs..."></textarea>
              </div>

              <button type="submit" class="btn btn-primary w-full" style="padding:9px 14px;">
                ${icon('send', 14)} Submit Organization Application
              </button>
            </form>
          `}
        </div>
      </main>
    </div>
  `;
}

export function bindRegistrationEvents() {
  const goLogin = () => {
    appState.lastOrgApplication = null;
    appState.screen = 'landing';
    notify();
  };

  document.getElementById('btn-reg-back-login')?.addEventListener('click', goLogin);
  document.getElementById('btn-reg-done-login')?.addEventListener('click', goLogin);

  document.getElementById('btn-reg-another')?.addEventListener('click', () => {
    appState.lastOrgApplication = null;
    notify();
  });

  document.getElementById('org-register-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('reg-error-box');
    if (errBox) errBox.style.display = 'none';

    const payload = {
      orgName: document.getElementById('reg-org-name')?.value || '',
      shortName: document.getElementById('reg-short-name')?.value || '',
      category: document.getElementById('reg-category')?.value || 'Academic',
      campus: document.getElementById('reg-campus')?.value || 'UP Diliman',
      academicYear: document.getElementById('reg-ay')?.value || 'AY 2026–2027',
      presidentName: document.getElementById('reg-pres-name')?.value || '',
      presidentEmail: document.getElementById('reg-pres-email')?.value || '',
      purpose: document.getElementById('reg-purpose')?.value || ''
    };

    try {
      const res = await fetch('/api/org-applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await parseJsonResponse(res, '/api/org-applications');
      if (!res.ok) {
        if (errBox) {
          errBox.style.display = 'flex';
          errBox.style.padding = '8px 10px';
          errBox.style.borderRadius = '8px';
          errBox.style.whiteSpace = 'normal';
          errBox.innerHTML = `${icon('lock', 14)} <span>${escapeHtml(json.error || 'Failed to submit application.')}</span>`;
        }
        return;
      }
      if (json.state) appState.data = json.state;
      appState.lastOrgApplication = json.application;
      showToast('Organization application submitted!');
      notify();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
