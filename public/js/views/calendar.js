import { openAddScheduleModal, openNewTaskModal, openTaskModal } from '../components/modals.js';
import { icon } from '../icons.js';
import { createMeetRoom } from '../modules/meet/api.js';
import {
  apiPost,
  appState,
  canNudgeTask,
  escapeHtml,
  getCurrentUser,
  getDepartment,
  getEvent,
  getMember,
  getPresenceMeta,
  isOrgLeader,
  notify,
  renderAvatar,
  renderPresenceBadge,
  showToast
} from '../state.js';

export function renderCalendar() {
  const user = getCurrentUser();
  const data = appState.data;
  const canCreate = isOrgLeader(user) || user.role === 'dept_president';

  // December 2026 starts on Tuesday (index 2 in Sun..Sat), 31 days
  const days = [];
  for (let i = 0; i < 2; i++) days.push(null);
  for (let d = 1; d <= 31; d++) days.push(d);
  while (days.length % 7 !== 0) days.push(null);

  const taskFilter = (t) => {
    if (isOrgLeader(user)) return true;
    if (user.role === 'dept_president') return t.departmentId === user.departmentId || t.assigneeId === user.id;
    return t.assigneeId === user.id || t.departmentId === user.departmentId;
  };
  const visibleTasks = data.tasks.filter(taskFilter);

  const selectedDeptId = isOrgLeader(user)
    ? (appState.calendarDeptId || data.departments[0]?.id || 'operations')
    : (user.departmentId || data.departments[0]?.id);
  const selectedDept = getDepartment(selectedDeptId);
  const deptMembers = (data.members || []).filter((m) => !m.isOffboarded && m.departmentId === selectedDeptId);
  const validFilter = appState.calendarMemberFilter === 'all' || deptMembers.some((m) => m.id === appState.calendarMemberFilter);
  const memberFilter = validFilter ? appState.calendarMemberFilter : 'all';
  const shownMembers = memberFilter === 'all' ? deptMembers : deptMembers.filter((m) => m.id === memberFilter);
  const deptSchedules = (data.memberSchedules || []).filter((s) => s.departmentId === selectedDeptId);
  const filteredDeptSchedules = (memberFilter === 'all' ? deptSchedules : deptSchedules.filter((s) => s.memberId === memberFilter))
    .slice()
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  const scheduleCategoryClass = (cat) => {
    if (cat === 'Org Meeting') return 'badge-accent';
    if (cat === 'Available') return 'badge-success';
    if (cat === 'Class') return 'badge-warning';
    return '';
  };

  const shortMemberLabel = (m) => m?.nickname || (m?.name || 'Member').split(' ')[0];

  const deptTasks = (data.tasks || []).filter(
    (t) => t.departmentId === selectedDeptId && (memberFilter === 'all' || t.assigneeId === memberFilter)
  );

  const mainVisibleSchedules = (data.memberSchedules || []).filter((s) => {
    if (isOrgLeader(user)) {
      return appState.execomView === 'master' ? true : s.departmentId === appState.execomView;
    }
    return s.departmentId === user.departmentId;
  });

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <h1 class="text-xl font-bold" style="margin:0;">Master Calendar &amp; Department Schedules</h1>
        <div class="text-xs text-muted">Org events, delegated deadlines, and shared department calendars showing each member's individual schedule</div>
      </div>
      <div class="flex items-center gap-2" style="flex-wrap:wrap;">
        <div class="flex" style="border:1px solid var(--border);border-radius:8px;overflow:hidden;background:var(--bg-surface);">
          <button class="btn btn-sm ${appState.calendarMode === 'month' ? 'btn-soft' : 'btn-ghost'}" id="cal-mode-month" style="border:none;border-radius:0;">Month Grid</button>
          <button class="btn btn-sm ${appState.calendarMode === 'list' ? 'btn-soft' : 'btn-ghost'}" id="cal-mode-list" style="border:none;border-radius:0;">Dual Split List</button>
          <button class="btn btn-sm ${appState.calendarMode === 'dept' ? 'btn-soft' : 'btn-ghost'}" id="cal-mode-dept" style="border:none;border-radius:0;">Dept Shared Calendar</button>
        </div>
        <button class="btn btn-sm" id="btn-cal-add-schedule">${icon('plus', 14)} Add Schedule</button>
        ${canCreate ? `<button class="btn btn-primary btn-sm" id="btn-cal-new-task">${icon('plus', 14)} Delegate Task</button>` : ''}
      </div>
    </div>

    ${appState.calendarMode === 'dept' ? `
      <div class="card mb-4" style="padding:14px 16px;">
        <div class="flex items-center justify-between gap-3" style="flex-wrap:wrap;">
          <div>
            <div class="flex items-center gap-2">
              <span class="badge badge-accent">Shared Calendar</span>
              <h2 class="text-base font-bold" style="margin:0;">${escapeHtml(selectedDept?.name || 'Department')} — Individual Member Schedules</h2>
            </div>
            <div class="text-xs text-muted mt-1">View availability, class blocks, org meetings, and assigned tasks for every member in ${escapeHtml(selectedDept?.shortName || 'the department')}</div>
          </div>
          ${isOrgLeader(user) ? `
            <select id="cal-dept-select" class="select" style="width:220px;">
              ${data.departments.map((d) => `<option value="${d.id}" ${d.id === selectedDeptId ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
            </select>
          ` : ''}
        </div>

        <div class="flex items-center gap-2 mt-3" style="flex-wrap:wrap;">
          <button class="btn btn-sm ${memberFilter === 'all' ? 'btn-primary' : ''}" data-cal-member-filter="all">All Members (${deptMembers.length})</button>
          ${deptMembers.map((m) => `
            <button class="btn btn-sm ${memberFilter === m.id ? 'btn-primary' : ''}" data-cal-member-filter="${m.id}" style="gap:6px;">
              <span class="presence-dot" style="background:${getPresenceMeta(m).color};"></span>
              <span>${escapeHtml(m.nickname || m.name)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="card mb-4" style="padding:12px 16px;">
        <div class="flex items-center justify-between" style="flex-wrap:wrap;gap:8px;">
          <div class="font-bold text-base">December 2026 — ${escapeHtml(selectedDept?.shortName || 'Department')} Shared Calendar</div>
          <div class="flex items-center gap-3 text-xs" style="flex-wrap:wrap;">
            <span class="flex items-center gap-1"><span style="width:10px;height:10px;border-radius:3px;background:var(--success-soft);border:1px solid var(--success-border);display:inline-block;"></span> Member Schedule</span>
            <span class="flex items-center gap-1"><span style="width:10px;height:10px;border-radius:3px;background:var(--bg-subtle);border:1px solid var(--border);display:inline-block;"></span> Dept Task</span>
            <span class="flex items-center gap-1"><span style="width:10px;height:10px;border-radius:3px;background:var(--danger-soft);border:1px solid var(--danger-border);display:inline-block;"></span> Overdue Task</span>
          </div>
        </div>
      </div>

      <div class="calendar-grid mb-6">
        ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="calendar-head-cell">${d}</div>`).join('')}
        ${days.map((day) => {
          if (!day) return `<div class="calendar-cell" style="background:var(--bg-hover);"></div>`;
          const iso = `2026-12-${String(day).padStart(2, '0')}`;
          const daySchedules = filteredDeptSchedules.filter((s) => s.date === iso);
          const dayDeptTasks = deptTasks.filter((t) => t.dueDate === iso);
          const isToday = day === 1;
          return `
            <div class="calendar-cell ${isToday ? 'today' : ''}">
              <div class="calendar-day-num">${day}${isToday ? ' · Today' : ''}</div>
              ${daySchedules.map((s) => {
                const m = getMember(s.memberId);
                return `<div class="cal-chip cal-chip-schedule" title="${escapeHtml(`${m?.name || 'Member'} · ${s.startTime}–${s.endTime} · ${s.title} (${s.category})`)}">${escapeHtml(`${shortMemberLabel(m)} ${s.startTime} · ${s.title}`)}</div>`;
              }).join('')}
              ${dayDeptTasks.map((t) => {
                const cls = t.status === 'Overdue' ? 'overdue' : t.status === 'Completed' ? 'completed' : '';
                return `<div class="cal-chip cal-chip-task ${cls}" data-open-task="${t.id}" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</div>`;
              }).join('')}
            </div>
          `;
        }).join('')}
      </div>

      <div class="grid-2 mb-6">
        ${shownMembers.length === 0 ? `
          <div class="card card-body text-sm text-muted">No active members found in this department.</div>
        ` : shownMembers.map((m) => {
          const memberScheds = deptSchedules
            .filter((s) => s.memberId === m.id)
            .slice()
            .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
          const memberTasks = data.tasks.filter((t) => t.assigneeId === m.id);
          return `
            <div class="card card-body">
              <div class="flex items-start justify-between gap-2 mb-3" style="flex-wrap:wrap;">
                <div class="flex items-center gap-2">
                  ${renderAvatar(m)}
                  <div>
                    <div class="font-bold text-sm">${escapeHtml(m.name)}${m.nickname ? ` <span class="text-xs text-muted font-normal">("${escapeHtml(m.nickname)}")</span>` : ''}</div>
                    <div class="text-xs text-muted">${escapeHtml(m.roleTitle)}</div>
                  </div>
                </div>
                ${renderPresenceBadge(m, true)}
              </div>

              <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Schedule Blocks (${memberScheds.length})</div>
              <div class="flex-col gap-2 mb-3">
                ${memberScheds.length === 0
                  ? `<div class="text-xs text-muted" style="padding:8px;background:var(--bg-hover);border-radius:6px;">No schedule blocks logged yet.</div>`
                  : memberScheds.map((s) => {
                      const canDel = s.memberId === user.id || isOrgLeader(user) || (user.role === 'dept_president' && user.departmentId === s.departmentId);
                      return `
                        <div class="flex items-center justify-between gap-2 text-xs" style="padding:7px 9px;background:var(--bg-hover);border-radius:8px;border:1px solid var(--border);">
                          <div style="min-width:0;">
                            <div class="font-semibold truncate">${escapeHtml(s.title)}</div>
                            <div class="text-muted tabular mt-1">${escapeHtml(s.date)} · ${escapeHtml(s.startTime)}–${escapeHtml(s.endTime)}</div>
                          </div>
                          <div class="flex items-center gap-1" style="flex-shrink:0;">
                            <span class="badge ${scheduleCategoryClass(s.category)}">${escapeHtml(s.category)}</span>
                            ${canDel ? `<button class="btn btn-ghost btn-icon btn-sm" data-delete-schedule="${s.id}" title="Remove schedule" style="width:22px;height:22px;padding:0;">${icon('x', 12)}</button>` : ''}
                          </div>
                        </div>
                      `;
                    }).join('')}
              </div>

              <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Upcoming Assigned Tasks (${memberTasks.length})</div>
              <div class="flex-col gap-1">
                ${memberTasks.length === 0
                  ? `<div class="text-xs text-muted">No tasks assigned.</div>`
                  : memberTasks.map((t) => `
                    <div class="flex items-center justify-between text-xs clickable-row" data-open-task="${t.id}" style="padding:5px 7px;border-radius:6px;background:var(--bg-subtle);">
                      <span class="truncate font-medium">${escapeHtml(t.title)}</span>
                      <span class="badge ${t.status === 'Overdue' ? 'badge-danger' : t.status === 'Completed' ? 'badge-success' : ''}">${escapeHtml(t.dueDate)}</span>
                    </div>
                  `).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="card mb-6">
        <div class="card-header">
          <div>
            <h3 class="text-base font-bold" style="margin:0;">Combined ${escapeHtml(selectedDept?.shortName || '')} Department Timeline</h3>
            <div class="text-xs text-muted">Chronological view across ${memberFilter === 'all' ? 'all department members' : escapeHtml(getMember(memberFilter)?.name || 'selected member')}</div>
          </div>
          <span class="badge badge-accent">${filteredDeptSchedules.length} entries</span>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Time</th>
                <th>Member</th>
                <th>Activity / Schedule</th>
                <th>Category</th>
              </tr>
            </thead>
            <tbody>
              ${filteredDeptSchedules.length === 0 ? `
                <tr><td colspan="5" class="text-xs text-muted" style="text-align:center;padding:20px;">No scheduled blocks for this filter.</td></tr>
              ` : filteredDeptSchedules.map((s) => {
                const m = getMember(s.memberId);
                return `
                  <tr>
                    <td class="tabular font-medium">${escapeHtml(s.date)}</td>
                    <td class="tabular text-xs">${escapeHtml(s.startTime)}–${escapeHtml(s.endTime)}</td>
                    <td>
                      <div class="flex items-center gap-2">
                        ${renderAvatar(m, '', 'width:22px;height:22px;font-size:9px;')}
                        <span class="text-xs font-semibold">${escapeHtml(m?.name || 'Member')}</span>
                      </div>
                    </td>
                    <td class="font-medium">${escapeHtml(s.title)}</td>
                    <td><span class="badge ${scheduleCategoryClass(s.category)}">${escapeHtml(s.category)}</span></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}

    ${appState.calendarMode === 'month' ? `
      <div class="card mb-4" style="padding:12px 16px;">
        <div class="flex items-center justify-between" style="flex-wrap:wrap;gap:8px;">
          <div class="font-bold text-base">December 2026</div>
          <div class="flex items-center gap-3 text-xs" style="flex-wrap:wrap;">
            <span class="flex items-center gap-1"><span style="width:10px;height:10px;border-radius:3px;background:var(--accent);display:inline-block;"></span> Org Event / Milestone</span>
            <span class="flex items-center gap-1"><span style="width:10px;height:10px;border-radius:3px;background:var(--success-soft);border:1px solid var(--success-border);display:inline-block;"></span> Member Schedule (Dept Only)</span>
            <span class="flex items-center gap-1"><span style="width:10px;height:10px;border-radius:3px;background:var(--bg-subtle);border:1px solid var(--border);display:inline-block;"></span> Task Deadline</span>
            <span class="flex items-center gap-1"><span style="width:10px;height:10px;border-radius:3px;background:var(--danger-soft);border:1px solid var(--danger-border);display:inline-block;"></span> Overdue Task</span>
          </div>
        </div>
      </div>

      <div class="calendar-grid mb-6">
        ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="calendar-head-cell">${d}</div>`).join('')}
        ${days.map((day) => {
          if (!day) return `<div class="calendar-cell" style="background:var(--bg-hover);"></div>`;
          const iso = `2026-12-${String(day).padStart(2, '0')}`;
          const dayEvents = data.events.filter((ev) => ev.startDate === iso || ev.endDate === iso);
          const daySchedules = mainVisibleSchedules.filter((s) => s.date === iso);
          const dayTasks = visibleTasks.filter((t) => t.dueDate === iso);
          const isToday = day === 1;
          return `
            <div class="calendar-cell ${isToday ? 'today' : ''}">
              <div class="calendar-day-num">${day}${isToday ? ' · Today' : ''}</div>
              ${dayEvents.map((ev) => `<div class="cal-chip cal-chip-event" title="${escapeHtml(ev.title)}">${escapeHtml(ev.title)}</div>`).join('')}
              ${daySchedules.map((s) => {
                const m = getMember(s.memberId);
                return `<div class="cal-chip cal-chip-schedule" title="${escapeHtml(`${m?.name || 'Member'} · ${s.startTime}–${s.endTime} · ${s.title} (${s.category})`)}">${escapeHtml(`${shortMemberLabel(m)} ${s.startTime} · ${s.title}`)}</div>`;
              }).join('')}
              ${dayTasks.map((t) => {
                const cls = t.status === 'Overdue' ? 'overdue' : t.status === 'Completed' ? 'completed' : '';
                return `<div class="cal-chip cal-chip-task ${cls}" data-open-task="${t.id}" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</div>`;
              }).join('')}
            </div>
          `;
        }).join('')}
      </div>
    ` : ''}

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="text-base font-bold" style="margin:0;">(a) Upcoming Org Events &amp; Milestones</h3>
          <span class="badge badge-accent">${data.events.length} scheduled</span>
        </div>
        <div class="card-body flex-col gap-3">
          ${data.events.map((ev) => {
            const lead = getMember(ev.leadId);
            return `
              <div class="card" style="padding:12px 14px;background:var(--bg-hover);">
                <div class="flex items-center justify-between">
                  <span class="font-semibold text-sm">${escapeHtml(ev.title)}</span>
                  <div class="flex items-center gap-2">
                    <span class="badge badge-accent tabular">${escapeHtml(ev.startDate)}</span>
                    <button class="btn btn-soft btn-sm" data-cal-start-meet="${ev.id}">${icon('meet', 12)} Meet</button>
                  </div>
                </div>
                <div class="text-xs text-muted mt-1">${escapeHtml(ev.venue)} · Lead: ${escapeHtml(lead?.name || '')}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="text-base font-bold" style="margin:0;">(b) Delegated Task Deadlines</h3>
          <span class="badge">${visibleTasks.length} visible</span>
        </div>
        <div class="card-body flex-col gap-2">
          ${visibleTasks.map((t) => {
            const assignee = getMember(t.assigneeId);
            const dept = getDepartment(t.departmentId);
            const ev = getEvent(t.eventId);
            const statusCls = t.status === 'Completed' ? 'badge-success' : t.status === 'Overdue' ? 'badge-danger' : 'badge-accent';
            const showNudge = canNudgeTask(user, t) && t.status !== 'Completed';
            return `
              <div class="card" style="padding:10px 12px;cursor:pointer;" data-open-task="${t.id}">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="font-semibold text-sm">${escapeHtml(t.title)}</div>
                    <div class="text-xs text-muted mt-1">
                      ${escapeHtml(assignee?.name || '')} · ${escapeHtml(dept?.shortName || '')} · ${escapeHtml(ev?.title || '')}
                    </div>
                  </div>
                  <div class="flex items-center gap-2" style="flex-shrink:0;">
                    <span class="badge ${statusCls}">${escapeHtml(t.status)}</span>
                    ${showNudge ? `<button class="btn btn-soft btn-sm" data-quick-nudge="${t.id}">${icon('bell', 12)} Nudge</button>` : ''}
                  </div>
                </div>
                <div class="flex items-center justify-between text-xs text-muted mt-2">
                  <span class="tabular">Due: <strong>${escapeHtml(t.dueDate)}</strong></span>
                  <span>${t.stagnantDays >= 3 && t.status !== 'Completed' ? `Stagnant ${t.stagnantDays}d` : ''} · Nudges: ${t.nudgeCount || 0}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

export function bindCalendarEvents() {
  document.getElementById('cal-mode-month')?.addEventListener('click', () => {
    appState.calendarMode = 'month';
    notify();
  });
  document.getElementById('cal-mode-list')?.addEventListener('click', () => {
    appState.calendarMode = 'list';
    notify();
  });
  document.getElementById('cal-mode-dept')?.addEventListener('click', () => {
    appState.calendarMode = 'dept';
    notify();
  });
  document.getElementById('btn-cal-add-schedule')?.addEventListener('click', () => {
    const user = getCurrentUser();
    const defaultDept = isOrgLeader(user)
      ? (appState.calendarDeptId || appState.data?.departments?.[0]?.id)
      : user?.departmentId;
    openAddScheduleModal(defaultDept);
  });
  document.getElementById('cal-dept-select')?.addEventListener('change', (e) => {
    appState.calendarDeptId = e.target.value;
    appState.calendarMemberFilter = 'all';
    notify();
  });
  document.querySelectorAll('[data-cal-member-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.calendarMemberFilter = btn.getAttribute('data-cal-member-filter') || 'all';
      notify();
    });
  });
  document.querySelectorAll('[data-delete-schedule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiPost('/api/schedules/delete', { scheduleId: btn.getAttribute('data-delete-schedule') });
        showToast('Schedule entry removed.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
  document.getElementById('btn-cal-new-task')?.addEventListener('click', openNewTaskModal);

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

  document.querySelectorAll('[data-cal-start-meet]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await createMeetRoom({ eventId: btn.getAttribute('data-cal-start-meet') });
        appState.route = 'meet';
        notify();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}
