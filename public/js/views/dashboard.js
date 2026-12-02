import { openAccessDeniedModal, openFileVersionModal, openNewTaskModal, openPartnerTimelineModal, openTaskModal } from '../components/modals.js';
import { icon } from '../icons.js';
import {
  appState,
  canNudgeTask,
  canViewEventBudget,
  escapeHtml,
  formatPeso,
  getActiveThemeDeptId,
  getCurrentUser,
  getDepartment,
  getMember,
  getRoleLabel,
  isOrgLeader,
  notify,
  renderAvatar
} from '../state.js';

function renderDepartmentHeroWidget(activeTheme) {
  const data = appState.data;
  const user = getCurrentUser();

  if (activeTheme === 'marketing') {
    const partners = data.partners;
    const confirmedAmt = partners.filter((p) => p.pipelineStage === 'Confirmed').reduce((s, p) => s + p.currentAmount, 0);
    const pipelineAmt = partners.filter((p) => p.pipelineStage !== 'Confirmed').reduce((s, p) => s + p.currentAmount, 0);
    const moaTemplates = data.libraryFiles.filter((f) => f.departmentId === 'marketing');
    return `
      <div class="grid-3 mb-4">
        <div class="card card-body">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Sponsorship Pipeline</span>
            <span class="badge badge-accent">Marketing Focus</span>
          </div>
          <div class="text-2xl font-bold tabular">${formatPeso(confirmedAmt + pipelineAmt)}</div>
          <div class="text-xs text-muted mt-1">${formatPeso(confirmedAmt)} confirmed · ${formatPeso(pipelineAmt)} in active talks</div>
          <button class="btn btn-soft btn-sm mt-3" data-nav="partnerships">Open Sponsorship CRM ${icon('arrowRight', 13)}</button>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Active Partner Follow-Ups</div>
          <div class="flex-col gap-2">
            ${partners.slice(0, 3).map((p) => `
              <div class="flex items-center justify-between text-xs" style="cursor:pointer;padding:4px 6px;border-radius:6px;background:var(--bg-hover);" data-open-partner="${p.id}">
                <span class="font-semibold truncate">${escapeHtml(p.name)}</span>
                <span class="badge">${escapeHtml(p.pipelineStage)} · ${escapeHtml(p.nextFollowUp)}</span>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">MOA Templates &amp; Pitch Decks</div>
          <div class="flex-col gap-2">
            ${moaTemplates.map((f) => `
              <div class="flex items-center justify-between text-xs" style="cursor:pointer;padding:4px 6px;border-radius:6px;background:var(--bg-hover);" data-open-file="${f.id}">
                <span class="font-medium truncate">${icon('file', 12)} ${escapeHtml(f.title)}</span>
                <span class="badge badge-accent">${escapeHtml(f.currentVersion)}</span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  if (activeTheme === 'finance') {
    const overallBudget = Number(data.organization?.overallBudget ?? data.departments.reduce((s, d) => s + (d.allocatedBudget || 0), 0));
    const totalSpent = data.expenses.reduce((s, e) => s + e.amount, 0);
    const pct = overallBudget > 0 ? Math.min(100, Math.round((totalSpent / overallBudget) * 100)) : 0;
    const pendingReimb = data.expenses.filter((e) => e.status !== 'Liquidated');
    return `
      <div class="grid-3 mb-4">
        <div class="card card-body">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Overall Org Budget</span>
            <span class="badge badge-accent">Finance Focus</span>
          </div>
          <div class="text-2xl font-bold tabular">${formatPeso(totalSpent)} <span class="text-sm font-medium text-muted">/ ${formatPeso(overallBudget)}</span></div>
          <div class="progress-track mt-2"><div class="progress-seg-prog" style="width:${pct}%"></div></div>
          <button class="btn btn-soft btn-sm mt-3" data-nav="budgets">Open Treasury &amp; Ledger ${icon('arrowRight', 13)}</button>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Pending Reimbursements &amp; Liquidations</div>
          <div class="flex-col gap-2">
            ${pendingReimb.slice(0, 3).map((e) => `
              <div class="flex items-center justify-between text-xs" style="padding:4px 6px;border-radius:6px;background:var(--bg-hover);">
                <span class="truncate font-medium">${escapeHtml(e.description)}</span>
                <span class="badge badge-warning tabular">${formatPeso(e.amount)}</span>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Liquidation Audit Queue</div>
          <div class="text-2xl font-bold tabular">${pendingReimb.length} items</div>
          <div class="text-xs text-muted mt-1">Requiring OR verification or reimbursement sign-off.</div>
          <button class="btn btn-sm mt-3" data-nav="budgets">Review Expense Logs</button>
        </div>
      </div>
    `;
  }

  if (activeTheme === 'creatives') {
    const creativeTasks = data.tasks.filter((t) => t.departmentId === 'creatives');
    const brandFiles = data.libraryFiles.filter((f) => f.departmentId === 'creatives');
    return `
      <div class="grid-3 mb-4">
        <div class="card card-body">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Pubmat Task Queue</span>
            <span class="badge badge-accent">Creatives Focus</span>
          </div>
          <div class="flex-col gap-2">
            ${creativeTasks.map((t) => `
              <div class="flex items-center justify-between text-xs" style="cursor:pointer;padding:5px 7px;border-radius:6px;background:var(--bg-hover);" data-open-task="${t.id}">
                <span class="font-medium truncate">${escapeHtml(t.title)}</span>
                <span class="badge ${t.status === 'Completed' ? 'badge-success' : 'badge-accent'}">${escapeHtml(t.status)}</span>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Branding Assets &amp; Kits</div>
          <div class="flex-col gap-2">
            ${brandFiles.map((f) => `
              <div class="flex items-center justify-between text-xs" style="cursor:pointer;padding:5px 7px;border-radius:6px;background:var(--bg-hover);" data-open-file="${f.id}">
                <span class="font-medium truncate">${escapeHtml(f.title)}</span>
                <span class="badge">${escapeHtml(f.currentVersion)}</span>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Social Posting Schedule</div>
          <div class="text-xs text-secondary flex-col gap-2">
            <div class="flex justify-between"><span>Dec 04 · UP Fair 2026 Countdown Carousel</span><span class="badge badge-accent">IG / LI</span></div>
            <div class="flex justify-between"><span>Dec 08 · Matcha &amp; Ube Fest Teaser Reel</span><span class="badge badge-success">Posted</span></div>
            <div class="flex justify-between"><span>Dec 14 · BACBACAN 2026 Team Bracket Cards</span><span class="badge">Queued</span></div>
          </div>
        </div>
      </div>
    `;
  }

  if (activeTheme === 'operations') {
    const logTasks = data.tasks.filter((t) => t.departmentId === 'operations');
    const supplierFile = data.libraryFiles.find((f) => f.departmentId === 'operations');
    return `
      <div class="grid-3 mb-4">
        <div class="card card-body">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Venue &amp; Supplier Checklists</span>
            <span class="badge badge-accent">Operations Focus</span>
          </div>
          <div class="flex-col gap-2">
            ${logTasks.map((t) => `
              <div class="flex items-center justify-between text-xs" style="cursor:pointer;padding:5px 7px;border-radius:6px;background:var(--bg-hover);" data-open-task="${t.id}">
                <span class="font-medium truncate">${escapeHtml(t.title)}</span>
                <span class="badge ${t.status === 'Completed' ? 'badge-success' : 'badge-accent'}">${escapeHtml(t.status)}</span>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Upcoming Event Timelines</div>
          <div class="flex-col gap-2 text-xs">
            ${data.events.slice(0, 3).map((ev) => `
              <div class="flex items-center justify-between" style="padding:4px 6px;border-radius:6px;background:var(--bg-hover);">
                <span class="font-semibold truncate">${escapeHtml(ev.title)}</span>
                <span class="tabular text-muted">${escapeHtml(ev.startDate)} · ${escapeHtml(ev.venue)}</span>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Resource Inventory &amp; Vendors</div>
          <div class="text-xs text-secondary">4 Lapel Mics · 2 HDMI Switchers · 30 Hackathon Extension Cords · OSA Permit #2026-881</div>
          ${supplierFile ? `<button class="btn btn-soft btn-sm mt-3" data-open-file="${supplierFile.id}">${icon('folder', 13)} Vetted Suppliers Directory</button>` : ''}
        </div>
      </div>
    `;
  }

  if (activeTheme === 'hr') {
    const pendingApprovals = data.libraryFiles.filter((f) => !f.approved);
    const docFiles = data.libraryFiles.filter((f) => f.departmentId === 'hr');
    return `
      <div class="grid-3 mb-4">
        <div class="card card-body">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Turnover &amp; HR Compendiums</span>
            <span class="badge badge-accent">HR Focus</span>
          </div>
          ${docFiles.map((f) => `
            <div class="text-xs font-semibold" style="cursor:pointer;" data-open-file="${f.id}">${escapeHtml(f.title)} (${escapeHtml(f.currentVersion)})</div>
            <div class="text-xs text-muted mt-1">${escapeHtml(f.handoverNote)}</div>
          `).join('')}
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Files Awaiting Dept Approval</div>
          <div class="text-2xl font-bold tabular">${pendingApprovals.length} drafts</div>
          <div class="text-xs text-muted mt-1">Review and certify templates before turnover.</div>
          <button class="btn btn-soft btn-sm mt-3" data-nav="libraries">Open Shared Libraries</button>
        </div>
        <div class="card card-body">
          <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Alumni Knowledge Preserved</div>
          <div class="text-2xl font-bold tabular">${data.members.filter((m) => m.isOffboarded).length} offboarded</div>
          <div class="text-xs text-muted mt-1">100% of historical tasks and MOAs retained safely.</div>
        </div>
      </div>
    `;
  }

  // Master Org View (Execoms)
  const overdueCount = data.tasks.filter((t) => t.status === 'Overdue').length;
  const completedCount = data.tasks.filter((t) => t.status === 'Completed').length;
  const pendingAR = (data.accessRequests || []).filter((r) => r.status === 'Pending').length;
  const totalSponsorship = data.partners.filter((p) => p.pipelineStage === 'Confirmed' || p.pipelineStage === 'MOA Signing').reduce((s, p) => s + p.currentAmount, 0);
  const overallBudget = Number(data.organization?.overallBudget ?? data.departments.reduce((s, d) => s + (d.allocatedBudget || 0), 0));
  const totalSpent = data.expenses.reduce((s, e) => s + e.amount, 0);
  const budgetPct = overallBudget > 0 ? Math.min(100, Math.round((totalSpent / overallBudget) * 100)) : 0;

  return `
    <div class="grid-4 mb-4">
      <div class="card card-body">
        <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Overall Org Budget</div>
        <div class="text-2xl font-bold tabular mt-1">${formatPeso(overallBudget)}</div>
        <div class="text-xs text-muted mt-1">${formatPeso(totalSpent)} utilized (${budgetPct}%)</div>
      </div>
      <div class="card card-body">
        <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Active Events</div>
        <div class="text-2xl font-bold tabular mt-1">${data.events.length}</div>
        <div class="text-xs text-muted mt-1">${completedCount}/${data.tasks.length} org tasks · ${overdueCount} overdue</div>
      </div>
      <div class="card card-body">
        <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Secured / Signing Grants</div>
        <div class="text-2xl font-bold tabular mt-1">${formatPeso(totalSponsorship)}</div>
        <div class="text-xs text-muted mt-1">Across ${data.partners.length} tracked sponsors</div>
      </div>
      <div class="card card-body">
        <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">RBAC Access Queue</div>
        <div class="text-2xl font-bold tabular mt-1">${pendingAR} pending</div>
        <div class="text-xs text-muted mt-1">${isOrgLeader(user) ? 'Review in Admin Controls' : 'Managed by President & AVPs'}</div>
      </div>
    </div>
  `;
}

export function renderDashboard() {
  const user = getCurrentUser();
  const data = appState.data;
  const activeTheme = getActiveThemeDeptId();
  const activeDept = activeTheme === 'master' ? null : getDepartment(activeTheme);

  const visibleTasks = data.tasks.filter((t) => {
    if (isOrgLeader(user)) {
      return activeTheme === 'master' ? true : t.departmentId === activeTheme;
    }
    if (user.role === 'dept_president') {
      return t.departmentId === user.departmentId || t.assigneeId === user.id;
    }
    return t.assigneeId === user.id || t.departmentId === user.departmentId;
  });

  return `
    <div class="dept-banner mb-4">
      <div>
        <div class="flex items-center gap-2 mb-1">
          <span class="badge badge-accent">
            ${activeDept ? escapeHtml(activeDept.name) : 'All 5 Departments'}
          </span>
          <span class="badge">${escapeHtml(getRoleLabel(user.role))}</span>
        </div>
        <h1 class="text-xl font-bold" style="margin:0;">
          ${activeDept ? `${escapeHtml(activeDept.shortName)} Workspace` : `${escapeHtml(data.organization.name)} Command Center`}
        </h1>
        <div class="text-xs text-secondary mt-1">
          ${activeDept ? escapeHtml(activeDept.tagline) : 'President oversight across events, sponsorship pipelines, budgets, and turnover.'}
        </div>
      </div>

      ${isOrgLeader(user) ? `
        <div class="flex items-center gap-2" style="flex-wrap:wrap;">
          <span class="text-xs font-semibold text-muted">President View:</span>
          <select id="execom-view-select" class="select" style="width:210px;">
            <option value="master" ${appState.execomView === 'master' ? 'selected' : ''}>All Departments</option>
            ${data.departments.map((d) => `<option value="${d.id}" ${appState.execomView === d.id ? 'selected' : ''}>${escapeHtml(d.name)} View</option>`).join('')}
          </select>
        </div>
      ` : ''}
    </div>

    ${renderDepartmentHeroWidget(activeTheme)}

    <div class="flex items-center justify-between mb-3">
      <div>
        <h2 class="text-lg font-bold" style="margin:0;">Project &amp; Event Progress Dashboards</h2>
        <div class="text-xs text-muted">Real-time task completion ratios and allocated vs. actual event budgets</div>
      </div>
      ${(isOrgLeader(user) || user.role === 'dept_president') ? `
        <button class="btn btn-primary btn-sm" id="btn-dash-new-task">${icon('plus', 14)} Delegate Task</button>
      ` : ''}
    </div>

    <div class="grid-2 mb-6">
      ${data.events.map((ev) => {
        const evTasks = data.tasks.filter((t) => t.eventId === ev.id);
        const done = evTasks.filter((t) => t.status === 'Completed').length;
        const prog = evTasks.filter((t) => t.status === 'In-Progress').length;
        const over = evTasks.filter((t) => t.status === 'Overdue').length;
        const total = evTasks.length || 1;
        const donePct = Math.round((done / total) * 100);
        const progPct = Math.round((prog / total) * 100);
        const overPct = Math.max(0, 100 - donePct - progPct);

        const lead = getMember(ev.leadId);
        const dept = getDepartment(ev.departmentId);
        const canSeeBudget = canViewEventBudget(user, ev);
        const budgetPct = Math.min(100, Math.round((ev.actualExpenses / ev.allocatedBudget) * 100));

        return `
          <div class="card card-body">
            <div class="flex items-start justify-between gap-2 mb-2">
              <div>
                <div class="flex items-center gap-2">
                  <h3 class="text-base font-bold" style="margin:0;">${escapeHtml(ev.title)}</h3>
                  <span class="badge ${ev.status === 'Active' ? 'badge-accent' : ''}">${escapeHtml(ev.status)}</span>
                </div>
                <div class="text-xs text-muted mt-1">${escapeHtml(ev.subtitle)} · ${escapeHtml(ev.startDate)}</div>
              </div>
              <span class="badge">${escapeHtml(dept?.shortName || '')}</span>
            </div>

            <div class="flex items-center justify-between text-xs mt-3 mb-1">
              <span class="text-secondary">Event Lead: <strong>${escapeHtml(lead?.name || 'TBA')}</strong></span>
              <span class="tabular font-semibold">${done} Done · ${prog} In-Progress · ${over} Overdue</span>
            </div>
            <div class="progress-track">
              <div class="progress-seg-done" style="width:${donePct}%"></div>
              <div class="progress-seg-prog" style="width:${progPct}%"></div>
              <div class="progress-seg-over" style="width:${overPct}%"></div>
            </div>

            <div class="mt-4" style="padding-top:12px;border-top:1px solid var(--border);">
              ${canSeeBudget ? `
                <div class="flex items-center justify-between text-xs mb-1">
                  <span class="text-secondary font-medium">${icon('wallet', 13)} Budget Tracker (Allocated vs Actual)</span>
                  <span class="tabular font-semibold">${formatPeso(ev.actualExpenses)} / ${formatPeso(ev.allocatedBudget)} (${budgetPct}%)</span>
                </div>
                <div class="progress-track" style="height:6px;">
                  <div class="progress-seg-prog" style="width:${budgetPct}%"></div>
                </div>
              ` : `
                <div class="flex items-center justify-between text-xs">
                  <span class="text-muted">${icon('lock', 13)} Funds &amp; budget restricted to Finance &amp; President</span>
                </div>
              `}
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="text-base font-bold" style="margin:0;">Active Task Accountability Queue</h3>
          <div class="text-xs text-muted">Click any task to inspect progress or send a follow-up nudge</div>
        </div>
        <button class="btn btn-sm" data-nav="calendar">View Master Calendar ${icon('arrowRight', 13)}</button>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Task</th>
              <th>Department</th>
              <th>Assignee</th>
              <th>Due Date</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${visibleTasks.map((t) => {
              const assignee = getMember(t.assigneeId);
              const dept = getDepartment(t.departmentId);
              const statusCls = t.status === 'Completed' ? 'badge-success' : t.status === 'Overdue' ? 'badge-danger' : 'badge-accent';
              const showNudge = canNudgeTask(user, t) && t.status !== 'Completed';
              return `
                <tr class="clickable-row" data-open-task="${t.id}">
                  <td>
                    <div class="font-semibold">${escapeHtml(t.title)}</div>
                    <div class="text-xs text-muted">${escapeHtml(t.notes)}</div>
                  </td>
                  <td><span class="badge">${escapeHtml(dept?.shortName || '')}</span></td>
                  <td>
                    <div class="flex items-center gap-2">
                      ${renderAvatar(assignee, '', 'width:24px;height:24px;font-size:10px;')}
                      <span>${escapeHtml(assignee?.name || 'Unassigned')}</span>
                      ${assignee?.isOffboarded ? '<span class="badge badge-danger">Alumni</span>' : ''}
                    </div>
                  </td>
                  <td class="tabular">${escapeHtml(t.dueDate)}</td>
                  <td>
                    <span class="badge ${statusCls}">${escapeHtml(t.status)}</span>
                    ${t.nudgeCount > 0 ? `<span class="text-xs text-muted">(${t.nudgeCount}x nudged)</span>` : ''}
                  </td>
                  <td>
                    ${showNudge ? `<button class="btn btn-soft btn-sm" data-quick-nudge="${t.id}">${icon('bell', 12)} Nudge</button>` : `<span class="text-xs text-muted">Inspect</span>`}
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

export function bindDashboardEvents() {
  document.getElementById('execom-view-select')?.addEventListener('change', (e) => {
    appState.execomView = e.target.value;
    notify();
  });

  document.getElementById('btn-dash-new-task')?.addEventListener('click', openNewTaskModal);

  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      appState.route = el.getAttribute('data-nav');
      notify();
    });
  });

  document.querySelectorAll('[data-open-task]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-quick-nudge]')) return;
      openTaskModal(el.getAttribute('data-open-task'));
    });
  });

  document.querySelectorAll('[data-quick-nudge]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openTaskModal(btn.getAttribute('data-quick-nudge'));
    });
  });

  document.querySelectorAll('[data-open-partner]').forEach((el) => {
    el.addEventListener('click', () => openPartnerTimelineModal(el.getAttribute('data-open-partner')));
  });

  document.querySelectorAll('[data-open-file]').forEach((el) => {
    el.addEventListener('click', () => openFileVersionModal(el.getAttribute('data-open-file')));
  });

  document.querySelectorAll('[data-request-event-budget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openAccessDeniedModal({
        resourceType: 'event_budget',
        resourceId: btn.getAttribute('data-request-event-budget'),
        resourceName: `${btn.getAttribute('data-event-title')} — Budget Breakdown`,
        targetDepartmentId: btn.getAttribute('data-event-dept'),
        detail: 'Event budget breakdowns are restricted to the President, Finance Officers, and the hosting Assistant Vice President.'
      });
    });
  });
}
