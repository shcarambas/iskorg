import { openTaskModal } from '../components/modals.js';
import { icon } from '../icons.js';
import {
  apiPost,
  appState,
  canEditDepartmentField,
  escapeHtml,
  getCurrentUser,
  getDepartment,
  getRoleLabel,
  isOverallPresident,
  PRESENCE_OPTIONS,
  getPresenceMeta,
  renderAvatar,
  renderPresenceBadge,
  saveProfilePreferences,
  showToast
} from '../state.js';

const BG_PRESETS = [
  { label: 'Warm Cream', color: '#fdf8f3' },
  { label: 'Soft Rose', color: '#fff1f2' },
  { label: 'Mint Mist', color: '#f0fdf4' },
  { label: 'Sky Tint', color: '#eff6ff' },
  { label: 'Lavender', color: '#f5f3ff' },
  { label: 'Midnight', color: '#0f172a' },
  { label: 'Charcoal', color: '#18181b' }
];

function resizeImageToDataUrl(file, maxDim = 256) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('Could not read image file.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Failed to load file.'));
    reader.readAsDataURL(file);
  });
}

export function renderProfile() {
  const user = getCurrentUser();
  const isPres = isOverallPresident(user);
  const dept = getDepartment(user.departmentId);
  const canEditDept = canEditDepartmentField(user, user) && !isPres;
  const myTasks = appState.data.tasks.filter((t) => t.assigneeId === user.id);
  const myPartnerLogs = appState.data.partners.flatMap((p) =>
    p.history.filter((h) => h.pocId === user.id).map((h) => ({ ...h, partnerName: p.name }))
  );

  return `
    <div class="mb-4">
      <h1 class="text-xl font-bold" style="margin:0;">Member Profile &amp; Department Assignment</h1>
      <div class="text-xs text-muted">Role permissions, locked department controls, and personal contribution history</div>
    </div>

    <div class="grid-2 mb-6" style="grid-template-columns: 1.1fr 0.9fr;">
      <div class="card card-body">
        <div class="flex items-center gap-4 mb-4" style="flex-wrap:wrap;">
          ${renderAvatar(user, 'avatar-lg')}
          <div style="flex:1;min-width:200px;">
            <div class="flex items-center gap-2" style="flex-wrap:wrap;">
              <h2 class="text-lg font-bold" style="margin:0;">${escapeHtml(user.name)}</h2>
              ${user.nickname ? `<span class="badge">"${escapeHtml(user.nickname)}"</span>` : ''}
              <span class="badge badge-accent">${escapeHtml(getRoleLabel(user.role))}</span>
            </div>
            <div class="text-sm text-secondary mt-1">${escapeHtml(user.roleTitle)}</div>
            <div class="text-xs text-muted mt-1">${escapeHtml(user.email)} · ${escapeHtml(user.batch)}</div>
            <div class="mt-2">${renderPresenceBadge(user, true)}</div>
            <div class="flex items-center gap-2 mt-2" style="flex-wrap:wrap;">
              <input type="file" id="profile-photo-input" accept="image/*" style="display:none;" />
              <button class="btn btn-sm" id="btn-upload-photo">${icon('image', 13)} Upload Photo</button>
              ${user.avatarUrl ? `<button class="btn btn-ghost btn-sm" id="btn-remove-photo">Remove Photo</button>` : ''}
            </div>
          </div>
        </div>

        <div class="card mb-4" style="padding:14px;background:var(--bg-hover);">
          <div class="text-xs font-semibold text-secondary mb-2" style="text-transform:uppercase;">Personalization &amp; Appearance (Saved per Account)</div>

          <div class="flex items-center gap-2 mb-3">
            <div style="flex:1;">
              <label class="text-xs font-semibold text-secondary" for="profile-nickname">Nickname</label>
              <input id="profile-nickname" class="input mt-1" value="${escapeHtml(user.nickname || '')}" placeholder="e.g., Liv, Sab, Oli..." maxlength="32" />
            </div>
            <button class="btn btn-primary btn-sm" id="btn-save-nickname" style="margin-top:18px;">Save</button>
          </div>

          <div style="border-top:1px solid var(--border);padding-top:10px;margin-bottom:10px;">
            <div class="text-sm font-semibold mb-1">Availability &amp; Custom Status</div>
            <div class="text-xs text-muted mb-2">Let your department know if you are active now, busy, away, or offline</div>
            <div class="flex items-center gap-2 mb-2" style="flex-wrap:wrap;">
              ${PRESENCE_OPTIONS.map((opt) => {
                const active = getPresenceMeta(user).key === opt.key;
                return `
                  <button type="button" class="btn btn-sm ${active ? 'btn-soft' : ''}" data-set-presence="${opt.key}" style="${active ? 'border-color:var(--accent-border);font-weight:600;' : ''}">
                    <span class="presence-dot" style="background:${opt.color};"></span>
                    <span>${escapeHtml(opt.label)}</span>
                  </button>
                `;
              }).join('')}
            </div>
            <div class="flex items-center gap-2">
              <input id="profile-custom-status" class="input" value="${escapeHtml(user.customStatus || '')}" placeholder="Custom status (e.g., In class until 3 PM, Working on UP Fair)" maxlength="60" />
              <button class="btn btn-primary btn-sm" id="btn-save-custom-status">Save</button>
              ${user.customStatus ? `<button class="btn btn-ghost btn-sm" id="btn-clear-custom-status">Clear</button>` : ''}
            </div>
          </div>

          <div class="flex items-center justify-between py-2" style="border-top:1px solid var(--border);padding-top:10px;margin-bottom:10px;">
            <div>
              <div class="text-sm font-semibold">${user.darkMode ? icon('moon', 14) : icon('sun', 14)} Dark Mode</div>
              <div class="text-xs text-muted">Switch between light and dark workspace theme</div>
            </div>
            <label class="switch">
              <input type="checkbox" id="profile-dark-mode" ${user.darkMode ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </label>
          </div>

          <div style="border-top:1px solid var(--border);padding-top:10px;">
            <div class="flex items-center justify-between mb-2">
              <div>
                <div class="text-sm font-semibold">Custom Background Color</div>
                <div class="text-xs text-muted">Customize your personal workspace background</div>
              </div>
              <div class="flex items-center gap-2">
                <input type="color" id="profile-bg-color" value="${escapeHtml(user.customBgColor || (user.darkMode ? '#0f1117' : '#fdfbfb'))}" style="width:36px;height:28px;border:1px solid var(--border);border-radius:6px;background:none;cursor:pointer;padding:2px;" />
                ${user.customBgColor ? `<button class="btn btn-ghost btn-sm" id="btn-reset-bg">Reset</button>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-2" style="flex-wrap:wrap;">
              ${BG_PRESETS.map((p) => `
                <button type="button" class="btn btn-sm" data-bg-preset="${p.color}" title="${escapeHtml(p.label)}" style="padding:4px 8px;gap:6px;">
                  <span style="width:12px;height:12px;border-radius:999px;background:${p.color};border:1px solid var(--border-strong);display:inline-block;"></span>
                  <span class="text-xs">${escapeHtml(p.label)}</span>
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="card" style="padding:14px;background:var(--bg-hover);border-color:${canEditDept ? 'var(--accent-border)' : 'var(--border)'};">
          <div class="flex items-center justify-between mb-2">
            <label class="text-xs font-semibold text-secondary" for="profile-dept-select" style="text-transform:uppercase;">
              ${isPres ? 'Department Access' : 'Assigned Department'}
            </label>
            ${isPres
              ? `<span class="badge badge-accent">${icon('shield', 11)} President</span>`
              : canEditDept
              ? `<span class="badge badge-success">${icon('unlock', 11)} Editable (${escapeHtml(getRoleLabel(user.role))})</span>`
              : `<span class="badge badge-danger">${icon('lock', 11)} Locked Field</span>`}
          </div>

          <div class="flex items-center gap-2">
            ${isPres
              ? `<div class="input" style="background:var(--bg-surface);font-weight:600;">All Departments</div>`
              : `<select id="profile-dept-select" class="select" ${canEditDept ? '' : 'disabled'}>
                  ${appState.data.departments.map((d) => `<option value="${d.id}" ${d.id === user.departmentId ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
                </select>
                ${canEditDept ? `<button class="btn btn-primary btn-sm" id="btn-save-my-dept">Update</button>` : ''}`}
          </div>

          <div class="text-xs text-muted mt-2">
            ${isPres
              ? 'As the President, you oversee all departments with full administrative clearance.'
              : canEditDept
              ? 'As an administrative officer, you are authorized to adjust department assignments.'
              : `<strong>Locked Profile Field:</strong> Regular members cannot edit or transfer their own department (${escapeHtml(dept?.name || 'Department')}). Only the <strong>President</strong> or your <strong>Assistant Vice President</strong> can modify this assignment.`}
          </div>
        </div>

        <div class="grid-2 mt-4" style="gap:10px;">
          <div class="card" style="padding:10px 12px;">
            <div class="text-xs text-muted">Joined Organization</div>
            <div class="text-sm font-semibold mt-1">${escapeHtml(user.joinedYear)}</div>
          </div>
          <div class="card" style="padding:10px 12px;">
            <div class="text-xs text-muted">Account Clearance</div>
            <div class="text-sm font-semibold mt-1">${user.isOffboarded ? 'Revoked (Alumni)' : 'Active Member'}</div>
          </div>
        </div>
      </div>

      <div class="card card-body">
        <h3 class="text-base font-bold mb-3" style="margin-top:0;">Assigned Tasks (${myTasks.length})</h3>
        <div class="flex-col gap-2">
          ${myTasks.length === 0 ? `<div class="text-sm text-muted">No tasks currently assigned directly to you.</div>` : myTasks.map((t) => `
            <div class="card" style="padding:10px 12px;cursor:pointer;" data-open-task="${t.id}">
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-semibold">${escapeHtml(t.title)}</span>
                <span class="badge ${t.status === 'Completed' ? 'badge-success' : t.status === 'Overdue' ? 'badge-danger' : 'badge-accent'}">${escapeHtml(t.status)}</span>
              </div>
              <div class="text-xs text-muted mt-1">Due ${escapeHtml(t.dueDate)} · Nudges: ${t.nudgeCount || 0}</div>
            </div>
          `).join('')}
        </div>

        <h3 class="text-base font-bold mt-4 mb-2">Preserved Partnership Logs (${myPartnerLogs.length})</h3>
        <div class="flex-col gap-2">
          ${myPartnerLogs.length === 0 ? `<div class="text-xs text-muted">No historical sponsor POC logs attributed to this account yet.</div>` : myPartnerLogs.map((l) => `
            <div class="text-xs card" style="padding:8px 10px;background:var(--bg-hover);">
              <strong>${escapeHtml(l.partnerName)}</strong> (${escapeHtml(l.academicYear)}) · ${escapeHtml(l.status)}
              <div class="text-muted mt-1">${escapeHtml(l.note)}</div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

export function bindProfileEvents() {
  const user = getCurrentUser();
  document.getElementById('btn-save-my-dept')?.addEventListener('click', async () => {
    const departmentId = document.getElementById('profile-dept-select')?.value;
    try {
      await apiPost('/api/members/transfer', { memberId: user.id, departmentId });
      showToast('Department assignment updated.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.querySelectorAll('[data-open-task]').forEach((el) => {
    el.addEventListener('click', () => openTaskModal(el.getAttribute('data-open-task')));
  });

  const photoInput = document.getElementById('profile-photo-input');
  document.getElementById('btn-upload-photo')?.addEventListener('click', () => photoInput?.click());

  photoInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const avatarUrl = await resizeImageToDataUrl(file, 256);
      await saveProfilePreferences({ avatarUrl });
      showToast('Profile photo updated!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-remove-photo')?.addEventListener('click', async () => {
    try {
      await saveProfilePreferences({ avatarUrl: '' });
      showToast('Profile photo removed.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-save-nickname')?.addEventListener('click', async () => {
    const nickname = document.getElementById('profile-nickname')?.value || '';
    try {
      await saveProfilePreferences({ nickname });
      showToast('Nickname updated!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.querySelectorAll('[data-set-presence]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const presenceStatus = btn.getAttribute('data-set-presence');
      try {
        await saveProfilePreferences({ presenceStatus });
        showToast('Availability status updated!');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('btn-save-custom-status')?.addEventListener('click', async () => {
    const customStatus = document.getElementById('profile-custom-status')?.value || '';
    try {
      await saveProfilePreferences({ customStatus });
      showToast('Custom status updated!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-clear-custom-status')?.addEventListener('click', async () => {
    try {
      await saveProfilePreferences({ customStatus: '' });
      showToast('Custom status cleared.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('profile-dark-mode')?.addEventListener('change', async (e) => {
    try {
      await saveProfilePreferences({ darkMode: e.target.checked });
      showToast(e.target.checked ? 'Dark mode enabled.' : 'Light mode enabled.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('profile-bg-color')?.addEventListener('change', async (e) => {
    try {
      await saveProfilePreferences({ customBgColor: e.target.value });
      showToast('Background color updated!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.querySelectorAll('[data-bg-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const color = btn.getAttribute('data-bg-preset');
      try {
        await saveProfilePreferences({ customBgColor: color });
        showToast('Background color updated!');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('btn-reset-bg')?.addEventListener('click', async () => {
    try {
      await saveProfilePreferences({ customBgColor: '' });
      showToast('Background color reset to default.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
