import { openAccessDeniedModal, openAddMemberModal } from '../components/modals.js';
import { icon } from '../icons.js';
import {
  apiPost,
  appState,
  canEditDepartmentField,
  escapeHtml,
  getCurrentUser,
  getDepartment,
  getMember,
  isOrgLeader,
  renderAvatar,
  renderPresenceBadge,
  showToast
} from '../state.js';

export function renderAdmin() {
  const user = getCurrentUser();
  const data = appState.data;
  const isExecom = isOrgLeader(user);
  const isDeptPres = user.role === 'dept_president';

  if (!isExecom && !isDeptPres) {
    return `
      <div class="card card-body locked-card" style="text-align:center;padding:48px 24px;">
        <div style="width:52px;height:52px;margin:0 auto 14px;border-radius:12px;background:var(--danger-soft);color:var(--danger);border:1px solid var(--danger-border);display:flex;align-items:center;justify-content:center;">
          ${icon('shield', 24)}
        </div>
        <h2 class="text-lg font-bold" style="margin:0 0 6px;">Access Restricted: You do not have permission to view this resource</h2>
        <p class="text-sm text-secondary" style="max-width:480px;margin:0 auto 16px;">
          Admin Controls (member roster transfers, offboarding toggles, and system audit logs) are restricted to the <strong>President</strong> and <strong>Assistant Vice Presidents</strong>.
        </p>
        <button class="btn btn-primary" id="btn-request-admin-access">${icon('send', 14)} Request Access</button>
      </div>
    `;
  }

  const pendingRequests = (data.accessRequests || []).filter((r) => {
    if (isExecom) return true;
    return r.targetDepartmentId === user.departmentId;
  });

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <h1 class="text-xl font-bold" style="margin:0;">Admin Controls, RBAC &amp; Alumni Offboarding</h1>
        <div class="text-xs text-muted">Manage roles (President, Assistant Vice Presidents, Members), department transfers, and alumni offboarding</div>
      </div>
      ${isExecom ? `<button class="btn btn-sm" id="btn-reset-demo">${icon('refresh', 13)} Reset Demo Data</button>` : ''}
    </div>

    <div class="card mb-6">
      <div class="card-header">
        <div>
          <h3 class="text-base font-bold" style="margin:0;">Member Roster, Roles &amp; Department Assignments</h3>
          <div class="text-xs text-muted">
            ${isExecom
              ? 'The President oversees all departments and can manage roles, department transfers, and alumni offboarding.'
              : `Assistant Vice Presidents can manage transfers involving ${escapeHtml(getDepartment(user.departmentId)?.name)}. Only the President can change roles or offboard accounts.`}
          </div>
        </div>
        <div class="flex items-center gap-2" style="flex-wrap:wrap;">
          <span class="badge badge-accent">${data.members.filter((m) => !m.isOffboarded).length} active · ${data.members.filter((m) => m.isOffboarded).length} offboarded</span>
          <button class="btn btn-primary btn-sm" id="btn-add-member">${icon('plus', 14)} Add Member (UP Mail)</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Role</th>
              <th>Role Title</th>
              <th>Assigned Department</th>
              <th>Historical Logs</th>
              <th>Offboarded (Revoke Access)</th>
            </tr>
          </thead>
          <tbody>
            ${data.members.map((m) => {
              const isPres = m.role === 'president';
              const canTransfer = !isPres && canEditDepartmentField(user, m);
              const canChangeRole = isExecom && !m.isOffboarded;
              const taskCount = data.tasks.filter((t) => t.assigneeId === m.id).length;
              const partnerLogCount = data.partners.reduce((acc, p) => acc + p.history.filter((h) => h.pocId === m.id).length, 0);
              return `
                <tr style="${m.isOffboarded ? 'background:#fef2f260;' : ''}">
                  <td>
                    <div class="flex items-center gap-2">
                      ${renderAvatar(m)}
                      <div>
                        <div class="font-semibold">${escapeHtml(m.name)}</div>
                        <div class="text-xs text-muted">${escapeHtml(m.email)}</div>
                        ${!m.isOffboarded ? `<div class="mt-1">${renderPresenceBadge(m, true)}</div>` : ''}
                      </div>
                    </div>
                  </td>
                  <td>
                    <select class="select" style="width:190px;" data-role-member="${m.id}" ${canChangeRole ? '' : 'disabled'}>
                      <option value="president" ${m.role === 'president' ? 'selected' : ''}>President (1 max)</option>
                      <option value="dept_president" ${m.role === 'dept_president' ? 'selected' : ''}>Assistant Vice President</option>
                      <option value="member" ${m.role === 'member' ? 'selected' : ''}>General Member</option>
                    </select>
                  </td>
                  <td>
                    <div class="text-sm">${escapeHtml(m.roleTitle)}</div>
                    <div class="text-xs text-muted">${escapeHtml(m.batch)}</div>
                  </td>
                  <td>
                    ${isPres
                      ? `<span class="badge badge-accent">${icon('shield', 12)} All Departments</span>`
                      : `<div class="flex items-center gap-2">
                          <select class="select" style="width:180px;" data-transfer-member="${m.id}" ${canTransfer && !m.isOffboarded ? '' : 'disabled'}>
                            ${data.departments.map((d) => `<option value="${d.id}" ${d.id === m.departmentId ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
                          </select>
                          ${!canTransfer ? `<span title="Locked for your scope">${icon('lock', 13)}</span>` : ''}
                        </div>`}
                  </td>
                  <td class="text-xs text-secondary tabular">
                    ${taskCount} tasks · ${partnerLogCount} partner logs
                    ${m.isOffboarded ? `<div class="text-xs" style="color:var(--success);">Preserved after offboarding (${escapeHtml(m.offboardedAt || '')})</div>` : ''}
                  </td>
                  <td>
                    <div class="flex items-center gap-2">
                      <label class="switch" title="${isExecom ? 'Toggle one-click offboarding' : 'President only'}">
                        <input type="checkbox" data-offboard-toggle="${m.id}" ${m.isOffboarded ? 'checked' : ''} ${isExecom && m.id !== user.id && !isPres ? '' : 'disabled'} />
                        <span class="switch-slider"></span>
                      </label>
                      <span class="badge ${m.isOffboarded ? 'badge-danger' : 'badge-success'}">
                        ${m.isOffboarded ? 'Access Revoked' : 'Active'}
                      </span>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="text-base font-bold" style="margin:0;">Restricted Resource Access Requests</h3>
          <span class="badge">${pendingRequests.filter((r) => r.status === 'Pending').length} pending</span>
        </div>
        <div class="card-body flex-col gap-3">
          ${pendingRequests.length === 0 ? `<div class="text-sm text-muted">No access requests in queue.</div>` : pendingRequests.map((ar) => {
            const requester = getMember(ar.requesterId);
            return `
              <div class="card" style="padding:12px;background:var(--bg-hover);">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-semibold text-sm">${escapeHtml(ar.resourceName)}</span>
                  <span class="badge ${ar.status === 'Approved' ? 'badge-success' : ar.status === 'Declined' ? 'badge-danger' : 'badge-warning'}">${escapeHtml(ar.status)}</span>
                </div>
                <div class="text-xs text-muted mt-1">Requested by <strong>${escapeHtml(requester?.name || '')}</strong> · "${escapeHtml(ar.reason)}"</div>
                ${ar.status === 'Pending' ? `
                  <div class="flex justify-end gap-2 mt-2">
                    <button class="btn btn-sm" data-resolve-ar="${ar.id}" data-decision="Declined">Decline</button>
                    <button class="btn btn-primary btn-sm" data-resolve-ar="${ar.id}" data-decision="Approved">${icon('check', 13)} Approve Access</button>
                  </div>
                ` : `<div class="text-xs text-muted mt-1">Resolved by ${escapeHtml(ar.resolvedBy || 'Officer')}</div>`}
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="text-base font-bold" style="margin:0;">RBAC &amp; Turnover Audit Log</h3>
          <span class="badge">${data.auditLogs.length} events</span>
        </div>
        <div class="card-body flex-col gap-2" style="max-height:360px;overflow-y:auto;">
          ${data.auditLogs.map((log) => `
            <div class="flex items-start justify-between gap-2 text-xs" style="padding:8px 0;border-bottom:1px solid var(--border);">
              <div>
                <span class="font-semibold">${escapeHtml(log.actorName)}</span>
                <span class="text-secondary"> · ${escapeHtml(log.action)}: </span>
                <span class="font-medium">${escapeHtml(log.target)}</span>
              </div>
              <span class="badge">${escapeHtml(log.category)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    ${isExecom ? `
      <div class="card mt-6">
        <div class="card-header">
          <div>
            <h3 class="text-base font-bold" style="margin:0;">Organization Access Applications</h3>
            <div class="text-xs text-muted">Organizations applying for IskOrg dashboard access</div>
          </div>
          <span class="badge">${(data.orgApplications || []).filter((a) => a.status === 'Pending Review').length} pending</span>
        </div>
        <div class="card-body flex-col gap-3">
          ${(data.orgApplications || []).length === 0 ? `<div class="text-sm text-muted">No organization applications submitted yet.</div>` : (data.orgApplications || []).map((app) => `
            <div class="card" style="padding:12px;background:var(--bg-hover);">
              <div class="flex items-center justify-between gap-2" style="flex-wrap:wrap;">
                <div>
                  <span class="font-semibold text-sm">${escapeHtml(app.orgName)}</span>
                  <span class="badge">${escapeHtml(app.shortName)}</span>
                  <span class="badge">${escapeHtml(app.category)}</span>
                </div>
                <span class="badge ${app.status === 'Approved' ? 'badge-success' : app.status === 'Declined' ? 'badge-danger' : 'badge-warning'}">${escapeHtml(app.status)}</span>
              </div>
              <div class="text-xs text-muted mt-1">
                President: <strong>${escapeHtml(app.presidentName)}</strong> (<code>${escapeHtml(app.presidentEmail)}</code>) · ${escapeHtml(app.campus)} · ${escapeHtml(app.academicYear)}
              </div>
              ${app.purpose ? `<div class="text-xs text-secondary mt-1">"${escapeHtml(app.purpose)}"</div>` : ''}
              ${app.status === 'Pending Review' ? `
                <div class="flex justify-end gap-2 mt-2">
                  <button class="btn btn-sm" data-resolve-org-app="${app.id}" data-decision="Declined">Decline</button>
                  <button class="btn btn-primary btn-sm" data-resolve-org-app="${app.id}" data-decision="Approved">${icon('check', 13)} Approve Org Access</button>
                </div>
              ` : `<div class="text-xs text-muted mt-1">Reviewed by ${escapeHtml(app.resolvedBy || 'President')}</div>`}
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

export function bindAdminEvents() {
  document.getElementById('btn-add-member')?.addEventListener('click', openAddMemberModal);

  document.querySelectorAll('[data-resolve-org-app]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const applicationId = btn.getAttribute('data-resolve-org-app');
      const decision = btn.getAttribute('data-decision');
      try {
        await apiPost('/api/org-applications/resolve', { applicationId, decision });
        showToast(`Organization application ${decision.toLowerCase()}.`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('btn-request-admin-access')?.addEventListener('click', () => {
    openAccessDeniedModal({
      resourceType: 'admin_panel',
      resourceId: 'admin',
      resourceName: 'Admin Controls & Roster Management',
      targetDepartmentId: getCurrentUser().departmentId,
      detail: 'Administrative controls are locked to the President and Assistant Vice Presidents.'
    });
  });

  document.querySelectorAll('[data-role-member]').forEach((sel) => {
    sel.addEventListener('change', async (e) => {
      const memberId = sel.getAttribute('data-role-member');
      const role = e.target.value;
      const member = getMember(memberId);
      const departmentId = role === 'president' ? '' : (member?.departmentId || 'operations');
      try {
        await apiPost('/api/members/transfer', { memberId, role, departmentId });
        showToast('Member role updated.');
      } catch (err) {
        showToast(err.message, 'error');
        if (member) e.target.value = member.role;
      }
    });
  });

  document.querySelectorAll('[data-transfer-member]').forEach((sel) => {
    sel.addEventListener('change', async (e) => {
      const memberId = sel.getAttribute('data-transfer-member');
      const departmentId = e.target.value;
      try {
        await apiPost('/api/members/transfer', { memberId, departmentId });
        showToast(`Member transferred to ${getDepartment(departmentId)?.name}.`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-offboard-toggle]').forEach((chk) => {
    chk.addEventListener('change', async (e) => {
      const memberId = chk.getAttribute('data-offboard-toggle');
      const isOffboarded = e.target.checked;
      try {
        await apiPost('/api/members/offboard', { memberId, isOffboarded });
        showToast(isOffboarded ? 'Member offboarded: access revoked & historical logs preserved.' : 'Member account reactivated.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-resolve-ar]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const requestId = btn.getAttribute('data-resolve-ar');
      const decision = btn.getAttribute('data-decision');
      try {
        await apiPost('/api/access-requests/resolve', { requestId, decision });
        showToast(`Access request ${decision.toLowerCase()}.`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('btn-reset-demo')?.addEventListener('click', async () => {
    try {
      await apiPost('/api/reset', {});
      showToast('Demo dataset restored to initial state.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
