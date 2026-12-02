import { openAddMemberModal } from '../components/modals.js';
import { icon } from '../icons.js';
import {
  appState,
  escapeHtml,
  getCurrentUser,
  getDepartment,
  getPresenceMeta,
  getRoleBadgeLabel,
  isOrgLeader,
  notify,
  PRESENCE_OPTIONS,
  renderAvatar,
  renderPresenceBadge
} from '../state.js';

export function renderMembers() {
  const user = getCurrentUser();
  const data = appState.data;
  const members = data.members || [];
  const departments = data.departments || [];
  const canAddMember = !user.isOffboarded && (isOrgLeader(user) || user.role === 'dept_president');

  const search = (appState.memberSearch || '').toLowerCase();
  const deptFilter = appState.memberDeptFilter || 'All';
  const statusFilter = appState.memberStatusFilter || 'All';

  const activeMembers = members.filter((m) => !m.isOffboarded);
  const activeNowCount = activeMembers.filter((m) => getPresenceMeta(m).key === 'active').length;
  const offboardedCount = members.filter((m) => m.isOffboarded).length;

  const filtered = members.filter((m) => {
    const matchText =
      !search ||
      (m.name || '').toLowerCase().includes(search) ||
      (m.nickname || '').toLowerCase().includes(search) ||
      (m.email || '').toLowerCase().includes(search) ||
      (m.roleTitle || '').toLowerCase().includes(search) ||
      (m.customStatus || '').toLowerCase().includes(search);

    const matchDept =
      deptFilter === 'All' ||
      (deptFilter === 'executive' ? m.role === 'president' : m.departmentId === deptFilter);

    const matchStatus =
      statusFilter === 'All' ||
      (statusFilter === 'alumni'
        ? Boolean(m.isOffboarded)
        : !m.isOffboarded && getPresenceMeta(m).key === statusFilter);

    return matchText && matchDept && matchStatus;
  });

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <h1 class="text-xl font-bold" style="margin:0;">Organization Members Directory</h1>
        <div class="text-xs text-muted">Browse all members, departments, roles, UP Mail accounts, and live availability statuses</div>
      </div>
      ${canAddMember ? `<button class="btn btn-primary btn-sm" id="btn-dir-add-member">${icon('plus', 14)} Add Member (UP Mail)</button>` : ''}
    </div>

    <div class="grid-4 mb-4">
      <div class="card card-body">
        <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Active Members</div>
        <div class="text-2xl font-bold tabular mt-1">${activeMembers.length}</div>
      </div>
      <div class="card card-body">
        <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Active Now</div>
        <div class="text-2xl font-bold tabular mt-1" style="color:var(--success);">${activeNowCount}</div>
      </div>
      <div class="card card-body">
        <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Departments</div>
        <div class="text-2xl font-bold tabular mt-1">${departments.length}</div>
      </div>
      <div class="card card-body">
        <div class="text-xs font-semibold text-muted" style="text-transform:uppercase;">Offboarded Alumni</div>
        <div class="text-2xl font-bold tabular mt-1">${offboardedCount}</div>
      </div>
    </div>

    <div class="card mb-4" style="padding:12px 16px;">
      <div class="flex items-center justify-between gap-3" style="flex-wrap:wrap;">
        <div style="position:relative;flex:1;min-width:220px;">
          <input id="member-dir-search" class="input" value="${escapeHtml(appState.memberSearch)}" placeholder="Search by name, nickname, UP Mail, role, or status..." />
        </div>
        <select id="member-dir-dept" class="select" style="width:210px;">
          <option value="All" ${deptFilter === 'All' ? 'selected' : ''}>Dept: All Departments</option>
          <option value="executive" ${deptFilter === 'executive' ? 'selected' : ''}>President / Executive</option>
          ${departments.map((d) => `<option value="${d.id}" ${deptFilter === d.id ? 'selected' : ''}>Dept: ${escapeHtml(d.name)}</option>`).join('')}
        </select>
        <select id="member-dir-status" class="select" style="width:185px;">
          <option value="All" ${statusFilter === 'All' ? 'selected' : ''}>Status: All Statuses</option>
          ${PRESENCE_OPTIONS.map((opt) => `<option value="${opt.key}" ${statusFilter === opt.key ? 'selected' : ''}>Status: ${escapeHtml(opt.label)}</option>`).join('')}
          <option value="alumni" ${statusFilter === 'alumni' ? 'selected' : ''}>Status: Offboarded Alumni</option>
        </select>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="text-base font-bold" style="margin:0;">All Members</h3>
          <div class="text-xs text-muted">Showing ${filtered.length} of ${members.length} total accounts</div>
        </div>
        <span class="badge badge-accent">${filtered.length} listed</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Role &amp; Title</th>
              <th>Department</th>
              <th>Batch &amp; Course</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length === 0 ? `
              <tr>
                <td colspan="5" style="text-align:center;padding:28px;" class="text-sm text-muted">
                  No members match your current search or filters.
                </td>
              </tr>
            ` : filtered.map((m) => {
              const dept = getDepartment(m.departmentId);
              const isPres = m.role === 'president';
              return `
                <tr style="${m.isOffboarded ? 'opacity:0.78;' : ''}">
                  <td>
                    <div class="flex items-center gap-2">
                      ${renderAvatar(m)}
                      <div>
                        <div class="font-semibold">
                          ${escapeHtml(m.name)}
                          ${m.nickname ? `<span class="badge" style="margin-left:4px;">"${escapeHtml(m.nickname)}"</span>` : ''}
                        </div>
                        <div class="text-xs text-muted">${escapeHtml(m.email)}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="badge badge-accent">${escapeHtml(getRoleBadgeLabel(m))}</span>
                    <div class="text-xs text-secondary mt-1">${escapeHtml(m.roleTitle)}</div>
                  </td>
                  <td>
                    ${isPres
                      ? `<span class="badge badge-accent">${icon('shield', 12)} All Departments</span>`
                      : `<span class="badge">${escapeHtml(dept?.name || 'Unassigned')}</span>`}
                  </td>
                  <td>
                    <div class="text-xs font-medium">${escapeHtml(m.batch)}</div>
                    <div class="text-xs text-muted">Joined ${escapeHtml(m.joinedYear || '')}</div>
                  </td>
                  <td>
                    ${m.isOffboarded
                      ? `<span class="badge badge-danger">${icon('lock', 12)} Offboarded Alumni</span>`
                      : renderPresenceBadge(m, true)}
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

export function bindMembersEvents() {
  document.getElementById('btn-dir-add-member')?.addEventListener('click', openAddMemberModal);

  document.getElementById('member-dir-search')?.addEventListener('input', (e) => {
    appState.memberSearch = e.target.value;
    notify();
    const el = document.getElementById('member-dir-search');
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  });

  document.getElementById('member-dir-dept')?.addEventListener('change', (e) => {
    appState.memberDeptFilter = e.target.value;
    notify();
  });

  document.getElementById('member-dir-status')?.addEventListener('change', (e) => {
    appState.memberStatusFilter = e.target.value;
    notify();
  });
}
