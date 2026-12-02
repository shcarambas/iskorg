import { openNewPartnerModal, openPartnerTimelineModal } from '../components/modals.js';
import { icon } from '../icons.js';
import {
  appState,
  canAccessPartnerships,
  canViewPartnerMoa,
  escapeHtml,
  formatPeso,
  getCurrentUser,
  getMember,
  getPartnerProjects,
  notify
} from '../state.js';

export function renderPartnerships() {
  const user = getCurrentUser();

  if (!canAccessPartnerships(user)) {
    return `
      <div class="card card-body locked-card" style="text-align:center;padding:48px 24px;">
        <div style="width:52px;height:52px;margin:0 auto 14px;border-radius:12px;background:var(--danger-soft);color:var(--danger);border:1px solid var(--danger-border);display:flex;align-items:center;justify-content:center;">
          ${icon('lock', 24)}
        </div>
        <h2 class="text-lg font-bold" style="margin:0 0 6px;">Access Restricted: Sponsorships &amp; Partnerships</h2>
        <p class="text-sm text-secondary" style="max-width:480px;margin:0 auto;">
          Access to sponsorship pipelines, partner contacts, and MOAs is restricted exclusively to <strong>Marketing</strong> and the <strong>President</strong>.
        </p>
      </div>
    `;
  }

  const partners = appState.data.partners;
  const events = appState.data.events || [];
  const search = appState.partnerSearch.toLowerCase();
  const stage = appState.partnerStageFilter;
  const projectFilter = appState.partnerProjectFilter || 'All';

  const filtered = partners.filter((p) => {
    const proj = getPartnerProjects(p);
    const matchText =
      !search ||
      p.name.toLowerCase().includes(search) ||
      p.industry.toLowerCase().includes(search) ||
      p.contactName.toLowerCase().includes(search) ||
      proj.labels.some((label) => label.toLowerCase().includes(search));
    const matchStage = stage === 'All' || p.pipelineStage === stage;
    const matchProject =
      projectFilter === 'All' ||
      (projectFilter === 'custom'
        ? Boolean(proj.customProject) || proj.events.length === 0
        : proj.eventIds.includes(projectFilter));
    return matchText && matchStage && matchProject;
  });

  const confirmedTotal = partners.filter((p) => p.pipelineStage === 'Confirmed').reduce((s, p) => s + p.currentAmount, 0);
  const pipelineTotal = partners.filter((p) => p.pipelineStage !== 'Confirmed').reduce((s, p) => s + p.currentAmount, 0);
  const canAdd = canAccessPartnerships(user);

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <h1 class="text-xl font-bold" style="margin:0;">Partnerships &amp; Sponsorships CRM</h1>
        <div class="text-xs text-muted">Multi-year sponsor directory with preserved alumni POC logs, tiers, and MOAs</div>
      </div>
      ${canAdd ? `<button class="btn btn-primary btn-sm" id="btn-new-partner">${icon('plus', 14)} Add Sponsor</button>` : ''}
    </div>

    <div class="grid-3 mb-4">
      <div class="card card-body">
        <div class="text-xs text-muted font-semibold" style="text-transform:uppercase;">Confirmed Grants</div>
        <div class="text-2xl font-bold tabular mt-1">${formatPeso(confirmedTotal)}</div>
      </div>
      <div class="card card-body">
        <div class="text-xs text-muted font-semibold" style="text-transform:uppercase;">Active Pipeline</div>
        <div class="text-2xl font-bold tabular mt-1">${formatPeso(pipelineTotal)}</div>
      </div>
      <div class="card card-body">
        <div class="text-xs text-muted font-semibold" style="text-transform:uppercase;">MOA Clearance Status</div>
        <div class="text-sm font-semibold mt-2">
          ${canAccessPartnerships(user)
            ? `<span class="badge badge-success">${icon('unlock', 12)} Full Contract &amp; MOA Access</span>`
            : `<span class="badge badge-warning">${icon('lock', 12)} Confidential MOAs Masked (View-Only Summary)</span>`}
        </div>
      </div>
    </div>

    <div class="card mb-4" style="padding:12px 16px;">
      <div class="flex items-center justify-between gap-3" style="flex-wrap:wrap;">
        <div style="position:relative;flex:1;min-width:220px;">
          <input id="partner-search" class="input" value="${escapeHtml(appState.partnerSearch)}" placeholder="Search sponsors, projects, industries, or external contacts..." />
        </div>
        <select id="partner-project" class="select" style="width:230px;">
          <option value="All" ${projectFilter === 'All' ? 'selected' : ''}>Project: All Projects</option>
          ${events.map((ev) => `<option value="${ev.id}" ${projectFilter === ev.id ? 'selected' : ''}>Project: ${escapeHtml(ev.title)}</option>`).join('')}
          <option value="custom" ${projectFilter === 'custom' ? 'selected' : ''}>Project: Custom / Other</option>
        </select>
        <select id="partner-stage" class="select" style="width:190px;">
          ${['All', 'Confirmed', 'MOA Signing', 'Negotiating', 'Proposal Sent', 'Outreach'].map((s) => `<option value="${s}" ${stage === s ? 'selected' : ''}>Stage: ${s}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Sponsor / Partner</th>
              <th>Sponsored Project(s)</th>
              <th>Tier</th>
              <th>Pipeline Stage</th>
              <th>Current Amount</th>
              <th>Org Owner &amp; History</th>
              <th>Next Follow-Up</th>
              <th>MOA</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length === 0 ? `
              <tr>
                <td colspan="8" style="text-align:center;padding:28px;" class="text-sm text-muted">
                  No sponsors match the selected search or project filter.
                </td>
              </tr>
            ` : filtered.map((p) => {
              const owner = getMember(p.ownerId);
              const proj = getPartnerProjects(p);
              const moaClearance = canViewPartnerMoa(user, p);
              const stageCls = p.pipelineStage === 'Confirmed' ? 'badge-success' : p.pipelineStage === 'MOA Signing' ? 'badge-accent' : '';
              return `
                <tr class="clickable-row" data-open-partner="${p.id}">
                  <td>
                    <div class="font-semibold">${escapeHtml(p.name)}</div>
                    <div class="text-xs text-muted">${escapeHtml(p.industry)} · ${escapeHtml(p.contactName)}</div>
                  </td>
                  <td>
                    ${proj.labels.length === 0
                      ? `<span class="badge text-muted">General Org Support</span>`
                      : `<div class="flex gap-1" style="flex-wrap:wrap;max-width:240px;">
                          ${proj.events.map((ev) => `<span class="badge badge-accent">${escapeHtml(ev.title)}</span>`).join('')}
                          ${proj.customProject ? `<span class="badge">${escapeHtml(proj.customProject)}</span>` : ''}
                        </div>`}
                  </td>
                  <td><span class="badge badge-accent">${escapeHtml(p.tier)}</span></td>
                  <td><span class="badge ${stageCls}">${escapeHtml(p.pipelineStage)}</span></td>
                  <td class="tabular font-semibold">${formatPeso(p.currentAmount)}</td>
                  <td>
                    <div class="text-sm">${escapeHtml(owner?.name || 'Externals')}</div>
                    <div class="text-xs text-muted">${p.history.length} academic-year logs</div>
                  </td>
                  <td class="tabular text-xs">${escapeHtml(p.nextFollowUp)}</td>
                  <td>
                    ${moaClearance
                      ? `<span class="badge badge-success">${icon('file', 12)} Accessible</span>`
                      : `<span class="badge badge-danger">${icon('lock', 12)} Restricted</span>`}
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function bindPartnershipsEvents() {
  document.getElementById('btn-new-partner')?.addEventListener('click', openNewPartnerModal);

  document.getElementById('partner-search')?.addEventListener('input', (e) => {
    appState.partnerSearch = e.target.value;
    notify();
    const el = document.getElementById('partner-search');
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  });

  document.getElementById('partner-project')?.addEventListener('change', (e) => {
    appState.partnerProjectFilter = e.target.value;
    notify();
  });

  document.getElementById('partner-stage')?.addEventListener('change', (e) => {
    appState.partnerStageFilter = e.target.value;
    notify();
  });

  document.querySelectorAll('[data-open-partner]').forEach((row) => {
    row.addEventListener('click', () => {
      openPartnerTimelineModal(row.getAttribute('data-open-partner'));
    });
  });
}
