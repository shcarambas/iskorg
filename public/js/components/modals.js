import { icon } from '../icons.js';
import {
  appState,
  apiPost,
  canAccessBudgets,
  canAccessPartnerships,
  canNudgeTask,
  canViewPartnerMoa,
  escapeHtml,
  formatPeso,
  getCurrentUser,
  getDepartment,
  getEvent,
  getMember,
  getPartnerProjects,
  isOrgLeader,
  parseJsonResponse,
  showToast
} from '../state.js';

function getModalRoot() {
  return document.getElementById('modal-root');
}

export function closeModal() {
  const root = getModalRoot();
  if (root) root.innerHTML = '';
}

function renderModal(html, large = false) {
  const root = getModalRoot();
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel ${large ? 'modal-lg' : ''}" role="dialog" aria-modal="true">
        ${html}
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });
}

// 1. Access Restricted Modal with Request Access
export function openAccessDeniedModal({ resourceType, resourceId, resourceName, targetDepartmentId, detail }) {
  const targetDept = getDepartment(targetDepartmentId);
  const user = getCurrentUser();
  const alreadyRequested = (appState.data?.accessRequests || []).some(
    (r) => r.requesterId === user?.id && r.resourceId === resourceId && r.status === 'Pending'
  );

  renderModal(`
    <div class="modal-header">
      <div class="flex items-center gap-2">
        <span class="badge badge-danger">${icon('lock', 13)} Access Restricted</span>
      </div>
      <button class="btn btn-ghost btn-icon" data-close-modal aria-label="Close">${icon('x', 16)}</button>
    </div>
    <div class="modal-body">
      <div class="flex items-start gap-3 mb-4">
        <div style="width:44px;height:44px;border-radius:10px;background:var(--danger-soft);color:var(--danger);border:1px solid var(--danger-border);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
          ${icon('shield', 22)}
        </div>
        <div>
          <h3 class="text-lg font-semibold" style="margin:0 0 4px;">Access Restricted: You do not have permission to view this resource</h3>
          <p class="text-sm text-secondary" style="margin:0;">
            ${escapeHtml(detail || `This resource (${resourceName}) is protected under ABAM role-based access control.`)}
          </p>
        </div>
      </div>

      <div class="card" style="background:var(--bg-hover);padding:12px 14px;margin-bottom:14px;">
        <div class="text-xs text-muted font-semibold" style="text-transform:uppercase;letter-spacing:0.04em;">Protected Resource</div>
        <div class="text-sm font-semibold mt-1">${escapeHtml(resourceName)}</div>
        <div class="text-xs text-muted mt-1">
          Clearance required: <strong>President</strong>${targetDept ? ` or <strong>${escapeHtml(targetDept.name)}</strong> Assistant Vice President` : ''}.
        </div>
      </div>

      ${alreadyRequested ? `
        <div class="badge badge-warning" style="padding:8px 12px;border-radius:8px;width:100%;justify-content:flex-start;">
          ${icon('clock', 14)} You already have a pending access request for this resource. The President has been notified.
        </div>
      ` : `
        <div>
          <label class="text-xs font-semibold text-secondary" for="ar-reason">Justification for President / Assistant Vice President</label>
          <textarea id="ar-reason" class="textarea mt-1" rows="3" placeholder="e.g., Coordinating logistics alignment for UP Fair 2026..."></textarea>
        </div>
      `}
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Close</button>
      ${alreadyRequested ? '' : `
        <button class="btn btn-primary" id="btn-request-access">
          ${icon('send', 14)} Request Access
        </button>
      `}
    </div>
  `);

  document.getElementById('btn-request-access')?.addEventListener('click', async () => {
    const reason = document.getElementById('ar-reason')?.value || '';
    try {
      await apiPost('/api/access-requests', {
        resourceType,
        resourceId,
        resourceName,
        targetDepartmentId,
        reason
      });
      closeModal();
      showToast(`Access request sent to President${targetDept ? ` & ${targetDept.shortName} AVP` : ''}.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// 2. Task Detail + Progress & Nudge Modal
export function openTaskModal(taskId) {
  const task = appState.data?.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const user = getCurrentUser();
  const assignee = getMember(task.assigneeId);
  const assigner = getMember(task.assignedById);
  const dept = getDepartment(task.departmentId);
  const ev = getEvent(task.eventId);
  const allowNudge = canNudgeTask(user, task);
  const canUpdateStatus =
    !user.isOffboarded &&
    (isOrgLeader(user) ||
      (user.role === 'dept_president' && user.departmentId === task.departmentId) ||
      task.assigneeId === user.id);

  const statusBadge =
    task.status === 'Completed'
      ? 'badge-success'
      : task.status === 'Overdue'
      ? 'badge-danger'
      : 'badge-accent';

  renderModal(`
    <div class="modal-header">
      <div class="flex items-center gap-2">
        <span class="badge ${statusBadge}">${escapeHtml(task.status)}</span>
        <span class="badge">${escapeHtml(dept?.shortName || task.departmentId)}</span>
        ${task.stagnantDays >= 3 && task.status !== 'Completed' ? `<span class="badge badge-warning">${icon('clock', 12)} Stagnant ${task.stagnantDays}d</span>` : ''}
      </div>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body">
      <h3 class="text-lg font-semibold" style="margin:0 0 6px;">${escapeHtml(task.title)}</h3>
      <p class="text-sm text-secondary" style="margin:0 0 16px;">${escapeHtml(task.notes || 'No additional notes.')}</p>

      <div class="grid-2" style="gap:12px;margin-bottom:16px;">
        <div class="card" style="padding:12px;background:var(--bg-hover);">
          <div class="text-xs text-muted">Assigned To</div>
          <div class="flex items-center gap-2 mt-1">
            <span class="avatar">${escapeHtml(assignee?.avatarInitials || '?')}</span>
            <div>
              <div class="text-sm font-semibold">${escapeHtml(assignee?.name || 'Unknown')}${assignee?.isOffboarded ? ' <span class="badge badge-danger">Alumni</span>' : ''}</div>
              <div class="text-xs text-muted">${escapeHtml(assignee?.roleTitle || '')}</div>
            </div>
          </div>
        </div>
        <div class="card" style="padding:12px;background:var(--bg-hover);">
          <div class="text-xs text-muted">Event & Deadline</div>
          <div class="text-sm font-semibold mt-1">${escapeHtml(ev?.title || 'General Org')}</div>
          <div class="text-xs text-muted mt-1">Due: <strong class="tabular">${escapeHtml(task.dueDate)}</strong> · Priority: ${escapeHtml(task.priority)}</div>
        </div>
      </div>

      <div class="card" style="padding:12px;margin-bottom:16px;">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Task Progress Status</div>
            <div class="text-xs text-muted mt-1">Delegated by ${escapeHtml(assigner?.name || 'Officer')} · Nudges sent: <strong class="tabular">${task.nudgeCount || 0}</strong></div>
          </div>
          <select id="task-status-select" class="select" style="width:160px;" ${canUpdateStatus ? '' : 'disabled'}>
            <option value="In-Progress" ${task.status === 'In-Progress' ? 'selected' : ''}>In-Progress</option>
            <option value="Completed" ${task.status === 'Completed' ? 'selected' : ''}>Completed</option>
            <option value="Overdue" ${task.status === 'Overdue' ? 'selected' : ''}>Overdue</option>
          </select>
        </div>
      </div>

      ${allowNudge && task.status !== 'Completed' ? `
        <div class="card" style="padding:14px;border-color:var(--accent-border);background:var(--accent-soft);">
          <div class="flex items-center justify-between mb-2">
            <div class="text-sm font-semibold text-accent">${icon('bell', 14)} Accountability Follow-Up</div>
            <span class="text-xs text-muted">Triggers in-app & email alert</span>
          </div>
          <input id="nudge-msg" class="input" placeholder="Optional custom reminder message to ${escapeHtml(assignee?.name || 'member')}..." />
          <div class="flex justify-end mt-2">
            <button class="btn btn-primary btn-sm" id="btn-send-nudge">
              ${icon('send', 13)} Send Nudge / Follow-Up
            </button>
          </div>
        </div>
      ` : ''}
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Close</button>
      ${canUpdateStatus ? `<button class="btn btn-primary" id="btn-save-task">Save Status</button>` : ''}
    </div>
  `);

  document.getElementById('btn-save-task')?.addEventListener('click', async () => {
    const status = document.getElementById('task-status-select')?.value;
    try {
      await apiPost('/api/tasks/update', { taskId: task.id, status });
      closeModal();
      showToast(`Task marked as ${status}.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-send-nudge')?.addEventListener('click', async () => {
    const message = document.getElementById('nudge-msg')?.value || '';
    try {
      await apiPost('/api/tasks/nudge', { taskId: task.id, message });
      showToast(`Follow-up nudge sent to ${assignee?.name} (in-app & email notification queued).`);
      openTaskModal(task.id);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function renderPartnerProjectSelector(selectedIds, customProject, prefix) {
  const events = appState.data?.events || [];
  const selectedSet = new Set(selectedIds || []);
  return `
    <div>
      <label class="text-xs font-semibold text-secondary">Sponsored Project(s) / Events</label>
      <div class="flex gap-2 mt-1" style="flex-wrap:wrap;">
        ${events.map((ev) => `
          <label class="flex items-center gap-1 text-xs" style="padding:5px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-surface);cursor:pointer;">
            <input type="checkbox" data-proj-check="${prefix}" value="${ev.id}" ${selectedSet.has(ev.id) ? 'checked' : ''} />
            <span>${escapeHtml(ev.title)}</span>
          </label>
        `).join('')}
      </div>
      <input id="${prefix}-custom-project" class="input mt-2" value="${escapeHtml(customProject || '')}" placeholder="Optional custom project or specific track (e.g., API Prize Track, UX Workshop)..." />
    </div>
  `;
}

function readPartnerProjectSelection(prefix) {
  const projectIds = Array.from(document.querySelectorAll(`[data-proj-check="${prefix}"]:checked`)).map((el) => el.value);
  const customProject = document.getElementById(`${prefix}-custom-project`)?.value.trim() || '';
  return { projectIds, customProject };
}

// 3. Partner Historical Timeline Modal
export function openPartnerTimelineModal(partnerId) {
  const partner = appState.data?.partners.find((p) => p.id === partnerId);
  if (!partner) return;

  const user = getCurrentUser();
  if (!canAccessPartnerships(user)) {
    showToast('Sponsorship & Partnership access is restricted to Marketing and the President.', 'error');
    return;
  }

  const owner = getMember(partner.ownerId);
  const projects = getPartnerProjects(partner);
  const canSeeMoa = canViewPartnerMoa(user, partner);
  const canLogUpdate = canAccessPartnerships(user);

  renderModal(`
    <div class="modal-header">
      <div class="flex items-center gap-2">
        <span class="badge badge-accent">${escapeHtml(partner.tier)} Partner</span>
        <span class="badge">${escapeHtml(partner.pipelineStage)}</span>
      </div>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body">
      <div class="flex items-start justify-between gap-4 mb-4">
        <div>
          <h3 class="text-xl font-bold" style="margin:0;">${escapeHtml(partner.name)}</h3>
          <div class="text-sm text-secondary mt-1">${escapeHtml(partner.industry)} · Point of Contact: <strong>${escapeHtml(partner.contactName)}</strong> (${escapeHtml(partner.contactEmail)})</div>
          <div class="text-xs text-muted mt-1">Org Owner: ${escapeHtml(owner?.name || 'Externals')} · Next Follow-Up: <strong class="tabular">${escapeHtml(partner.nextFollowUp)}</strong></div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div class="text-xs text-muted">Current Commitment</div>
          <div class="text-xl font-bold tabular text-accent">${formatPeso(partner.currentAmount)}</div>
        </div>
      </div>

      <div class="card mb-3" style="padding:10px 12px;background:var(--bg-hover);">
        <div class="flex items-center justify-between gap-2" style="flex-wrap:wrap;">
          <div class="flex items-center gap-2" style="flex-wrap:wrap;">
            <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Sponsored Project(s):</span>
            ${projects.labels.length === 0
              ? `<span class="badge text-muted">General Org Support</span>`
              : `${projects.events.map((ev) => `<span class="badge badge-accent">${escapeHtml(ev.title)}</span>`).join('')}
                 ${projects.customProject ? `<span class="badge">${escapeHtml(projects.customProject)}</span>` : ''}`}
          </div>
          ${canLogUpdate ? `<button class="btn btn-ghost btn-sm" id="btn-toggle-proj-edit">Edit Projects</button>` : ''}
        </div>
        ${canLogUpdate ? `
          <div id="partner-proj-editor" class="hidden mt-3" style="border-top:1px solid var(--border);padding-top:10px;">
            ${renderPartnerProjectSelector(projects.eventIds, projects.customProject, 'pe')}
            <div class="flex justify-end gap-2 mt-2">
              <button class="btn btn-sm" id="btn-cancel-proj-edit">Cancel</button>
              <button class="btn btn-primary btn-sm" id="btn-save-partner-projects">Save Projects</button>
            </div>
          </div>
        ` : ''}
      </div>

      <p class="text-sm text-secondary mb-4" style="padding:10px 12px;background:var(--bg-hover);border-radius:8px;border:1px solid var(--border);">
        ${escapeHtml(partner.summary)}
      </p>

      <div class="flex items-center justify-between mb-3">
        <h4 class="text-sm font-semibold" style="margin:0;">${icon('history', 15)} Multi-Year Partnership & Turnover Timeline</h4>
        <span class="text-xs text-muted">${partner.history.length} historical logs preserved</span>
      </div>

      <div class="timeline mb-4">
        ${partner.history.map((h) => `
          <div class="timeline-item card" style="padding:12px 14px;">
            <span class="timeline-dot"></span>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="badge badge-accent">${escapeHtml(h.academicYear)}</span>
                <span class="text-sm font-semibold">${escapeHtml(h.status)}</span>
                <span class="badge">${escapeHtml(h.tier)} · ${formatPeso(h.amount)}</span>
              </div>
              <span class="text-xs text-muted tabular">${escapeHtml(h.date)}</span>
            </div>
            <div class="text-xs text-muted mt-1">Org POC: <strong>${escapeHtml(h.pocName)}</strong></div>
            <p class="text-sm mt-2 mb-0">${escapeHtml(h.note)}</p>
            ${h.attachment ? `
              <div class="mt-2">
                <button class="btn btn-sm ${canSeeMoa ? '' : 'btn-danger-soft'}" data-moa-btn="${escapeHtml(h.attachment)}">
                  ${icon(canSeeMoa ? 'file' : 'lock', 13)} ${escapeHtml(h.attachment)}
                  ${canSeeMoa ? '' : ' (Restricted)'}
                </button>
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>

      ${canLogUpdate ? `
        <div class="card" style="padding:14px;background:var(--bg-hover);">
          <div class="text-sm font-semibold mb-2">Log New Follow-Up / Status Update</div>
          <div class="grid-3" style="gap:10px;margin-bottom:10px;">
            <div>
              <label class="text-xs text-muted">Stage</label>
              <select id="pl-stage" class="select mt-1">
                ${['Outreach', 'Proposal Sent', 'Negotiating', 'MOA Signing', 'Confirmed'].map((s) => `<option ${partner.pipelineStage === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="text-xs text-muted">Tier</label>
              <select id="pl-tier" class="select mt-1">
                ${['Platinum', 'Gold', 'Silver', 'Community', 'In-Kind'].map((t) => `<option ${partner.tier === t ? 'selected' : ''}>${t}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="text-xs text-muted">Amount (₱)</label>
              <input id="pl-amount" type="number" class="input mt-1" value="${partner.currentAmount}" />
            </div>
          </div>
          <textarea id="pl-note" class="textarea" rows="2" placeholder="Record call notes, deliverables agreed, or turnover remarks..."></textarea>
          <div class="flex justify-end mt-2">
            <button class="btn btn-primary btn-sm" id="btn-add-partner-log">${icon('plus', 14)} Add Timeline Entry</button>
          </div>
        </div>
      ` : ''}
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Done</button>
    </div>
  `, true);

  document.querySelectorAll('[data-moa-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const filename = btn.getAttribute('data-moa-btn');
      if (canSeeMoa) {
        showToast(`Opened protected contract preview: ${filename}`);
      } else {
        openAccessDeniedModal({
          resourceType: 'partner_moa',
          resourceId: partner.id,
          resourceName: `${partner.name} — ${filename}`,
          targetDepartmentId: 'marketing',
          detail: 'Sponsorship MOAs and financial terms are restricted to Marketing, Finance, and the President.'
        });
      }
    });
  });

  document.getElementById('btn-toggle-proj-edit')?.addEventListener('click', () => {
    document.getElementById('partner-proj-editor')?.classList.toggle('hidden');
  });

  document.getElementById('btn-cancel-proj-edit')?.addEventListener('click', () => {
    document.getElementById('partner-proj-editor')?.classList.add('hidden');
  });

  document.getElementById('btn-save-partner-projects')?.addEventListener('click', async () => {
    const { projectIds, customProject } = readPartnerProjectSelection('pe');
    try {
      await apiPost('/api/partners/projects', {
        partnerId: partner.id,
        projectIds,
        customProject
      });
      showToast('Sponsored projects updated.');
      openPartnerTimelineModal(partner.id);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-add-partner-log')?.addEventListener('click', async () => {
    const note = document.getElementById('pl-note')?.value.trim();
    if (!note) {
      showToast('Please enter a follow-up note.', 'warning');
      return;
    }
    try {
      await apiPost('/api/partners/logs', {
        partnerId: partner.id,
        status: document.getElementById('pl-stage').value,
        tier: document.getElementById('pl-tier').value,
        amount: Number(document.getElementById('pl-amount').value || 0),
        note
      });
      showToast('Partnership timeline updated.');
      openPartnerTimelineModal(partner.id);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// 4. Shared Library File Version History & Handover Notes Modal
export function openFileVersionModal(fileId) {
  const file = appState.data?.libraryFiles.find((f) => f.id === fileId);
  if (!file) return;

  const user = getCurrentUser();
  const dept = getDepartment(file.departmentId);
  const canApprove = !user.isOffboarded && (isOrgLeader(user) || (user.role === 'dept_president' && user.departmentId === file.departmentId));
  const canUploadVersion = !user.isOffboarded && (isOrgLeader(user) || user.departmentId === file.departmentId);

  renderModal(`
    <div class="modal-header">
      <div class="flex items-center gap-2">
        <span class="badge badge-accent">${escapeHtml(file.currentVersion)}</span>
        <span class="badge">${escapeHtml(dept?.shortName || '')}</span>
        ${file.approved ? `<span class="badge badge-success">${icon('check', 12)} Approved</span>` : `<span class="badge badge-warning">Pending Dept Approval</span>`}
      </div>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body">
      <h3 class="text-lg font-semibold" style="margin:0 0 4px;">${escapeHtml(file.title)}</h3>
      <div class="text-xs text-muted mb-4">${escapeHtml(file.category)} · Format: ${escapeHtml(file.fileType)} ${file.approvedBy ? `· Approved by ${escapeHtml(file.approvedBy)}` : ''}</div>

      <div class="card mb-4" style="padding:12px 14px;background:var(--accent-soft);border-color:var(--accent-border);">
        <div class="text-xs font-semibold text-accent" style="text-transform:uppercase;">Officer Turnover & Handover Note</div>
        <p class="text-sm mt-1 mb-0">${escapeHtml(file.handoverNote)}</p>
      </div>

      <h4 class="text-sm font-semibold mb-2">${icon('history', 14)} Version History</h4>
      <div class="timeline mb-4">
        ${file.versions.map((v, idx) => `
          <div class="timeline-item card" style="padding:10px 12px;">
            <span class="timeline-dot"></span>
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="badge ${idx === 0 ? 'badge-accent' : ''}">${escapeHtml(v.version)}</span>
                <strong class="text-sm">${escapeHtml(v.author)}</strong>
              </div>
              <span class="text-xs text-muted tabular">${escapeHtml(v.date)}</span>
            </div>
            <p class="text-xs text-secondary mt-1 mb-0">${escapeHtml(v.note)}</p>
          </div>
        `).join('')}
      </div>

      ${canUploadVersion ? `
        <div class="card" style="padding:14px;background:var(--bg-hover);">
          <div class="text-sm font-semibold mb-2">Publish New Version / Update Handover Note</div>
          <div class="grid-2" style="gap:10px;margin-bottom:8px;">
            <input id="fv-tag" class="input" placeholder="e.g., v2.4" />
            <input id="fv-note" class="input" placeholder="Changelog summary..." />
          </div>
          <input id="fv-handover" class="input" placeholder="Optional updated handover note for next term officers..." />
          <div class="flex justify-end mt-2">
            <button class="btn btn-primary btn-sm" id="btn-publish-version">${icon('plus', 14)} Publish Version</button>
          </div>
        </div>
      ` : ''}
    </div>
    <div class="modal-footer">
      ${!file.approved && canApprove ? `<button class="btn btn-soft" id="btn-approve-file">${icon('check', 14)} Approve File</button>` : ''}
      <button class="btn" data-close-modal>Close</button>
    </div>
  `, true);

  document.getElementById('btn-approve-file')?.addEventListener('click', async () => {
    try {
      await apiPost('/api/library/approve', { fileId: file.id });
      showToast(`Approved "${file.title}".`);
      openFileVersionModal(file.id);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-publish-version')?.addEventListener('click', async () => {
    const version = document.getElementById('fv-tag')?.value.trim();
    const note = document.getElementById('fv-note')?.value.trim();
    const handoverNote = document.getElementById('fv-handover')?.value.trim();
    if (!version || !note) {
      showToast('Enter both a version tag and changelog note.', 'warning');
      return;
    }
    try {
      await apiPost('/api/library/versions', { fileId: file.id, version, note, handoverNote });
      showToast(`Published ${version} for "${file.title}".`);
      openFileVersionModal(file.id);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// 5. New Task Delegation Modal
export function openNewTaskModal() {
  const user = getCurrentUser();
  const depts = isOrgLeader(user) ? appState.data.departments : appState.data.departments.filter((d) => d.id === user.departmentId);
  const eligibleMembers = appState.data.members.filter((m) => !m.isOffboarded && (isOrgLeader(user) || m.departmentId === user.departmentId));

  renderModal(`
    <div class="modal-header">
      <h3 class="text-base font-semibold" style="margin:0;">Delegate New Task</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body flex-col gap-3">
      <div>
        <label class="text-xs font-semibold text-secondary">Task Title</label>
        <input id="nt-title" class="input mt-1" placeholder="e.g., Confirm speaker shuttle van reservation" />
      </div>
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary">Event / Project</label>
          <select id="nt-event" class="select mt-1">
            ${appState.data.events.map((e) => `<option value="${e.id}">${escapeHtml(e.title)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Department</label>
          <select id="nt-dept" class="select mt-1">
            ${depts.map((d) => `<option value="${d.id}">${escapeHtml(d.shortName)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary">Assign To</label>
          <select id="nt-assignee" class="select mt-1">
            ${eligibleMembers.map((m) => `<option value="${m.id}">${escapeHtml(m.name)} (${escapeHtml(getDepartment(m.departmentId)?.shortName)})</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Due Date</label>
          <input id="nt-due" type="date" class="input mt-1" value="2026-12-10" />
        </div>
      </div>
      <div>
        <label class="text-xs font-semibold text-secondary">Priority & Notes</label>
        <div class="flex gap-2 mt-1">
          <select id="nt-priority" class="select" style="width:140px;">
            <option>High</option>
            <option selected>Medium</option>
            <option>Low</option>
          </select>
          <input id="nt-notes" class="input" placeholder="Deliverable expectations..." />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-create-task">${icon('plus', 14)} Assign Task</button>
    </div>
  `);

  document.getElementById('btn-create-task')?.addEventListener('click', async () => {
    try {
      await apiPost('/api/tasks', {
        title: document.getElementById('nt-title').value,
        eventId: document.getElementById('nt-event').value,
        departmentId: document.getElementById('nt-dept').value,
        assigneeId: document.getElementById('nt-assignee').value,
        dueDate: document.getElementById('nt-due').value,
        priority: document.getElementById('nt-priority').value,
        notes: document.getElementById('nt-notes').value
      });
      closeModal();
      showToast('Task delegated and assignee notified.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// 6. New Partner Modal
export function openNewPartnerModal() {
  const user = getCurrentUser();
  if (!canAccessPartnerships(user)) {
    showToast('Only Marketing and the President can add partners.', 'error');
    return;
  }
  renderModal(`
    <div class="modal-header">
      <h3 class="text-base font-semibold" style="margin:0;">Add Sponsor / Partner</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body flex-col gap-3">
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary">Organization Name</label>
          <input id="np-name" class="input mt-1" placeholder="e.g., NovaPay Corp" />
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Industry</label>
          <input id="np-industry" class="input mt-1" placeholder="e.g., FinTech / SaaS" />
        </div>
      </div>
      <div class="grid-3">
        <div>
          <label class="text-xs font-semibold text-secondary">Tier</label>
          <select id="np-tier" class="select mt-1">
            <option>Platinum</option>
            <option>Gold</option>
            <option selected>Silver</option>
            <option>Community</option>
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Stage</label>
          <select id="np-stage" class="select mt-1">
            <option selected>Outreach</option>
            <option>Proposal Sent</option>
            <option>Negotiating</option>
            <option>MOA Signing</option>
            <option>Confirmed</option>
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Target Grant (₱)</label>
          <input id="np-amount" type="number" class="input mt-1" value="25000" />
        </div>
      </div>
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary">External Contact</label>
          <input id="np-contact" class="input mt-1" placeholder="Name & Title" />
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Contact Email</label>
          <input id="np-email" class="input mt-1" placeholder="partner@company.com" />
        </div>
      </div>
      <div>
        <label class="text-xs font-semibold text-secondary">Context / Turnover Summary</label>
        <textarea id="np-summary" class="textarea mt-1" rows="2" placeholder="How we connected and target event deliverables..."></textarea>
      </div>
      ${renderPartnerProjectSelector([], '', 'np')}
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-create-partner">${icon('plus', 14)} Save Partner</button>
    </div>
  `);

  document.getElementById('btn-create-partner')?.addEventListener('click', async () => {
    const { projectIds, customProject } = readPartnerProjectSelection('np');
    try {
      await apiPost('/api/partners', {
        name: document.getElementById('np-name').value,
        industry: document.getElementById('np-industry').value,
        tier: document.getElementById('np-tier').value,
        pipelineStage: document.getElementById('np-stage').value,
        currentAmount: Number(document.getElementById('np-amount').value || 0),
        contactName: document.getElementById('np-contact').value,
        contactEmail: document.getElementById('np-email').value,
        summary: document.getElementById('np-summary').value,
        projectIds,
        customProject
      });
      closeModal();
      showToast('Partner added to Sponsorship CRM.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// 7. New Expense / Reimbursement Modal
export function openNewExpenseModal() {
  const user = getCurrentUser();
  if (!canAccessBudgets(user)) {
    showToast('Only Finance and the President have access to organization funds.', 'error');
    return;
  }
  renderModal(`
    <div class="modal-header">
      <h3 class="text-base font-semibold" style="margin:0;">Log Expense / Reimbursement</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body flex-col gap-3">
      <div>
        <label class="text-xs font-semibold text-secondary">Expense Description</label>
        <input id="ne-desc" class="input mt-1" placeholder="e.g., Stage banner tarpaulin printing" />
      </div>
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary">Department</label>
          <select id="ne-dept" class="select mt-1">
            ${appState.data.departments.map((d) => `<option value="${d.id}" ${d.id === user.departmentId ? 'selected' : ''}>${escapeHtml(d.shortName)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Event</label>
          <select id="ne-event" class="select mt-1">
            ${appState.data.events.map((e) => `<option value="${e.id}">${escapeHtml(e.title)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary">Amount (₱)</label>
          <input id="ne-amount" type="number" class="input mt-1" placeholder="5000" />
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Receipt / OR #</label>
          <input id="ne-receipt" class="input mt-1" placeholder="OR-10294" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-create-expense">${icon('plus', 14)} Submit Expense</button>
    </div>
  `);

  document.getElementById('btn-create-expense')?.addEventListener('click', async () => {
    try {
      await apiPost('/api/budgets/expenses', {
        description: document.getElementById('ne-desc').value,
        departmentId: document.getElementById('ne-dept').value,
        eventId: document.getElementById('ne-event').value,
        amount: Number(document.getElementById('ne-amount').value || 0),
        receiptRef: document.getElementById('ne-receipt').value
      });
      closeModal();
      showToast('Expense entry recorded in Org Ledger.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// 8. Edit Overall Organization Budget Modal
export function openEditOverallBudgetModal() {
  const user = getCurrentUser();
  if (!canAccessBudgets(user)) {
    showToast('Only Finance and the President can modify the organization budget.', 'error');
    return;
  }

  const currentBudget = Number(appState.data?.organization?.overallBudget ?? 300000);
  renderModal(`
    <div class="modal-header">
      <h3 class="text-lg font-semibold" style="margin:0;">Update Overall Organization Budget</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body flex-col gap-3">
      <div class="text-xs text-muted">
        Set the total approved funds for <strong>${escapeHtml(appState.data?.organization?.name || 'the organization')}</strong> (${escapeHtml(appState.data?.organization?.academicYear || '')}).
      </div>
      <div>
        <label class="text-xs font-semibold text-secondary">Overall Organization Budget (₱)</label>
        <input id="ob-amount" type="number" min="1" class="input mt-1" value="${currentBudget}" />
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-save-overall-budget">${icon('check', 14)} Save Budget</button>
    </div>
  `);

  document.getElementById('btn-save-overall-budget')?.addEventListener('click', async () => {
    try {
      const overallBudget = Number(document.getElementById('ob-amount').value || 0);
      await apiPost('/api/budgets/overall', { overallBudget });
      closeModal();
      showToast('Overall organization budget updated.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// 9. Add Member via UP Mail Modal (President & AVPs)
export function openAddMemberModal() {
  const user = getCurrentUser();
  const isPres = isOrgLeader(user);
  const isAvp = user?.role === 'dept_president';
  if (!user || user.isOffboarded || (!isPres && !isAvp)) {
    showToast('Only the President and Assistant Vice Presidents can add members.', 'error');
    return;
  }

  const depts = appState.data?.departments || [];
  const defaultDept = isPres ? (depts[0]?.id || 'hr') : user.departmentId;

  renderModal(`
    <div class="modal-header">
      <h3 class="text-lg font-semibold" style="margin:0;">Add Member via UP Mail</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body flex-col gap-3">
      <div class="text-xs text-muted">
        Link a member's <code>@up.edu.ph</code> UP Mail to grant them access to the organization workspace.
      </div>
      <div>
        <label class="text-xs font-semibold text-secondary">Full Name</label>
        <input id="am-name" class="input mt-1" placeholder="e.g., Sofia Garcia" />
      </div>
      <div>
        <label class="text-xs font-semibold text-secondary">UP Mail (@up.edu.ph)</label>
        <input id="am-email" type="email" class="input mt-1" placeholder="sgarcia@up.edu.ph" />
      </div>
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary">Role</label>
          <select id="am-role" class="select mt-1" ${isPres ? '' : 'disabled'}>
            <option value="member" selected>General Member</option>
            ${isPres ? `<option value="dept_president">Assistant Vice President (AVP)</option>` : ''}
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Department</label>
          <select id="am-dept" class="select mt-1" ${isPres ? '' : 'disabled'}>
            ${depts.map((d) => `<option value="${d.id}" ${d.id === defaultDept ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary">Role Title</label>
          <input id="am-title" class="input mt-1" placeholder="e.g., Marketing Associate" />
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary">Batch / Program</label>
          <input id="am-batch" class="input mt-1" placeholder="Batch 2028 · BS Business Administration" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-create-member">${icon('plus', 14)} Add Member</button>
    </div>
  `);

  document.getElementById('btn-create-member')?.addEventListener('click', async () => {
    try {
      await apiPost('/api/members', {
        name: document.getElementById('am-name').value,
        email: document.getElementById('am-email').value,
        role: document.getElementById('am-role').value,
        departmentId: document.getElementById('am-dept').value,
        roleTitle: document.getElementById('am-title').value,
        batch: document.getElementById('am-batch').value
      });
      closeModal();
      showToast('Member added and linked to their UP Mail.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// 10. Reset Password Modal (2-step UP Mail verification)
export function openResetPasswordModal(initialEmail = '') {
  let step = 1;
  let targetEmail = String(initialEmail || '').trim();
  let demoCode = '';
  let errorMsg = '';

  function draw() {
    renderModal(`
      <div class="modal-header">
        <div class="flex items-center gap-2">
          ${icon('lock', 16)}
          <h3 class="text-lg font-semibold" style="margin:0;">Reset Account Password</h3>
        </div>
        <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
      </div>
      <div class="modal-body flex-col gap-3">
        ${errorMsg ? `<div class="badge badge-danger w-full" style="padding:8px 10px;border-radius:8px;white-space:normal;">${escapeHtml(errorMsg)}</div>` : ''}
        ${step === 1 ? `
          <div class="text-xs text-muted">
            Enter your registered <code>@up.edu.ph</code> UP Mail to receive a 6-digit password reset code.
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary" for="rp-email">UP Mail (@up.edu.ph)</label>
            <input id="rp-email" type="email" class="input mt-1" value="${escapeHtml(targetEmail)}" placeholder="name@up.edu.ph" />
          </div>
        ` : `
          <div class="card" style="padding:10px 12px;background:var(--accent-soft);border-color:var(--accent-border);">
            <div class="text-xs font-semibold">Reset code sent to <code>${escapeHtml(targetEmail)}</code></div>
            <div class="text-xs text-muted mt-1">Demo verification code: <strong class="mono">${escapeHtml(demoCode)}</strong> (valid for 15 minutes)</div>
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary" for="rp-code">6-Digit Reset Code</label>
            <input id="rp-code" class="input mt-1 mono" placeholder="123456" maxlength="6" />
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary" for="rp-new-pass">New Password (min 6 characters)</label>
            <input id="rp-new-pass" type="password" class="input mt-1" placeholder="••••••••" />
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary" for="rp-confirm-pass">Confirm New Password</label>
            <input id="rp-confirm-pass" type="password" class="input mt-1" placeholder="••••••••" />
          </div>
        `}
      </div>
      <div class="modal-footer">
        ${step === 1 ? `
          <button class="btn" data-close-modal>Cancel</button>
          <button class="btn btn-primary" id="btn-rp-send">${icon('send', 14)} Send Reset Code</button>
        ` : `
          <button class="btn" id="btn-rp-back">Back</button>
          <button class="btn btn-primary" id="btn-rp-confirm">${icon('check', 14)} Reset Password</button>
        `}
      </div>
    `);

    if (step === 1) {
      document.getElementById('btn-rp-send')?.addEventListener('click', async () => {
        const email = document.getElementById('rp-email')?.value.trim() || '';
        errorMsg = '';
        if (!email) {
          errorMsg = 'Please enter your UP Mail address.';
          draw();
          return;
        }
        try {
          const res = await fetch('/api/password-reset/request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email })
          });
          const json = await parseJsonResponse(res, '/api/password-reset/request');
          if (!res.ok) {
            errorMsg = json.error || 'Could not request reset code.';
            draw();
            return;
          }
          targetEmail = json.email || email;
          demoCode = json.demoCode || '';
          step = 2;
          draw();
        } catch (err) {
          errorMsg = err.message;
          draw();
        }
      });
    } else {
      document.getElementById('btn-rp-back')?.addEventListener('click', () => {
        step = 1;
        errorMsg = '';
        draw();
      });

      document.getElementById('btn-rp-confirm')?.addEventListener('click', async () => {
        const code = document.getElementById('rp-code')?.value.trim() || '';
        const newPassword = document.getElementById('rp-new-pass')?.value || '';
        const confirmPassword = document.getElementById('rp-confirm-pass')?.value || '';
        errorMsg = '';

        if (!code || !newPassword) {
          errorMsg = 'Please enter the reset code and a new password.';
          draw();
          return;
        }
        if (newPassword.length < 6) {
          errorMsg = 'New password must be at least 6 characters.';
          draw();
          return;
        }
        if (newPassword !== confirmPassword) {
          errorMsg = 'Passwords do not match.';
          draw();
          return;
        }

        try {
          const res = await fetch('/api/password-reset/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: targetEmail, code, newPassword })
          });
          const json = await parseJsonResponse(res, '/api/password-reset/confirm');
          if (!res.ok) {
            errorMsg = json.error || 'Failed to reset password.';
            draw();
            return;
          }
          closeModal();
          const emailInput = document.getElementById('login-email');
          const passInput = document.getElementById('login-password');
          if (emailInput) emailInput.value = targetEmail;
          if (passInput) {
            passInput.value = '';
            passInput.focus();
          }
          showToast(json.message || 'Password reset successfully!');
        } catch (err) {
          errorMsg = err.message;
          draw();
        }
      });
    }
  }

  draw();
}

// 11. Add Schedule Block Modal (Department Shared Calendar)
export function openAddScheduleModal(defaultDeptId = null) {
  const user = getCurrentUser();
  if (!user || user.isOffboarded) return;

  const isPres = isOrgLeader(user);
  const isAvp = user.role === 'dept_president';
  const targetDeptId = defaultDeptId || user.departmentId || appState.data?.departments?.[0]?.id || 'operations';
  const activeMembers = (appState.data?.members || []).filter((m) => !m.isOffboarded);
  const selectableMembers = isPres
    ? activeMembers.filter((m) => !m.departmentId || m.departmentId === targetDeptId)
    : isAvp
    ? activeMembers.filter((m) => m.departmentId === user.departmentId)
    : [user];

  renderModal(`
    <div class="modal-header">
      <h3 class="text-lg font-semibold" style="margin:0;">Add Member Schedule Block</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body flex-col gap-3">
      <div>
        <label class="text-xs font-semibold text-secondary" for="sch-title">Activity / Class / Shift Title</label>
        <input id="sch-title" class="input mt-1" placeholder="e.g., BA 115 Class, Booth Setup, Available for Sync" />
      </div>
      ${(isPres || isAvp) ? `
        <div>
          <label class="text-xs font-semibold text-secondary" for="sch-member">Member</label>
          <select id="sch-member" class="select mt-1">
            ${selectableMembers.map((m) => `<option value="${m.id}" ${m.id === user.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`).join('')}
          </select>
        </div>
      ` : ''}
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary" for="sch-date">Date</label>
          <input id="sch-date" type="date" class="input mt-1" value="2026-12-03" />
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary" for="sch-cat">Category</label>
          <select id="sch-cat" class="select mt-1">
            <option value="Org Meeting">Org Meeting</option>
            <option value="Class">Class</option>
            <option value="Task Focus">Task Focus</option>
            <option value="Event Shift">Event Shift</option>
            <option value="Available">Available</option>
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div>
          <label class="text-xs font-semibold text-secondary" for="sch-start">Start Time</label>
          <input id="sch-start" type="time" class="input mt-1" value="10:00" />
        </div>
        <div>
          <label class="text-xs font-semibold text-secondary" for="sch-end">End Time</label>
          <input id="sch-end" type="time" class="input mt-1" value="11:30" />
        </div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-create-schedule">${icon('plus', 14)} Save Schedule</button>
    </div>
  `);

  document.getElementById('btn-create-schedule')?.addEventListener('click', async () => {
    try {
      await apiPost('/api/schedules', {
        memberId: document.getElementById('sch-member')?.value || user.id,
        departmentId: targetDeptId,
        title: document.getElementById('sch-title')?.value || '',
        date: document.getElementById('sch-date')?.value || '',
        startTime: document.getElementById('sch-start')?.value || '09:00',
        endTime: document.getElementById('sch-end')?.value || '10:00',
        category: document.getElementById('sch-cat')?.value || 'Available'
      });
      closeModal();
      showToast('Schedule added to Department Shared Calendar.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
