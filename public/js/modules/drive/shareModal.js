import { closeModal } from '../../components/modals.js';
import { icon } from '../../icons.js';
import { apiRequest, appState, escapeHtml, getCurrentUser, getDepartment, getMember, notify, showToast } from '../../state.js';
import { loadChatChannels, loadChatMessages, postChatMessage } from '../chat/api.js';
import { openComposeMailModal } from '../mail/composeModal.js';
import { createDriveFolder, shareDriveItem, updateDriveItem } from './api.js';

function renderModalShell(html) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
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

function describeTarget(perm) {
  if (perm.targetType === 'org') return 'UP Diliman (Entire Organization)';
  if (perm.targetType === 'department') return `Dept: ${getDepartment(perm.targetId)?.name || perm.targetId}`;
  if (perm.targetType === 'role') {
    if (perm.targetId === 'president' || perm.targetId === 'execom') return 'Role: President';
    if (perm.targetId === 'dept_president') return 'Role: Assistant Vice Presidents';
    return 'Role: General Members';
  }
  const member = getMember(perm.targetId);
  return member ? `${member.name} (${member.email})` : perm.targetId;
}

export function openDriveShareModal(item) {
  const workingPerms = JSON.parse(JSON.stringify(item.permissions || []));
  const members = (appState.data?.members || []).filter((m) => !m.isOffboarded);
  const departments = appState.data?.departments || [];

  function draw() {
    const owner = getMember(item.ownerId);
    renderModalShell(`
      <div class="modal-header">
        <div class="flex items-center gap-2">
          <span class="badge badge-accent">${icon('share', 13)} Share &amp; Permissions</span>
        </div>
        <button class="btn btn-ghost btn-icon" data-close-modal aria-label="Close">${icon('x', 16)}</button>
      </div>
      <div class="modal-body">
        <div class="mb-3">
          <div class="font-bold text-base truncate">${escapeHtml(item.name)}</div>
          <div class="text-xs text-muted">Owner: ${escapeHtml(owner?.name || 'Member')} · Your clearance: <strong>${escapeHtml(item.effectivePermission)}</strong></div>
        </div>

        <div class="card mb-4" style="padding:12px;background:var(--bg-hover);">
          <div class="text-xs font-semibold text-secondary mb-2" style="text-transform:uppercase;">Grant Access</div>
          <div class="grid-3" style="gap:8px;margin-bottom:8px;">
            <select id="ds-target-type" class="select">
              <option value="user">Specific Member</option>
              <option value="department">Department</option>
              <option value="role">Org Role</option>
              <option value="org">Entire Org</option>
            </select>
            <select id="ds-target-id" class="select"></select>
            <select id="ds-level" class="select">
              <option value="view">Can View</option>
              <option value="comment">Can Comment</option>
              <option value="edit">Can Edit</option>
            </select>
          </div>
          <div class="flex justify-end">
            <button class="btn btn-soft btn-sm" id="btn-ds-add">${icon('plus', 13)} Add Permission</button>
          </div>
        </div>

        <div class="text-xs font-semibold text-secondary mb-2" style="text-transform:uppercase;">Active Access Rules (${workingPerms.length})</div>
        <div class="flex-col gap-2" style="max-height:220px;overflow-y:auto;">
          ${workingPerms.length === 0
            ? `<div class="text-xs text-muted card" style="padding:10px;">Private to owner, department Assistant Vice President, and the President.</div>`
            : workingPerms.map((p, idx) => `
              <div class="flex items-center justify-between gap-2 card" style="padding:8px 10px;">
                <span class="text-xs font-medium truncate">${escapeHtml(describeTarget(p))}</span>
                <div class="flex items-center gap-2" style="flex-shrink:0;">
                  <select class="select" style="width:118px;padding:4px 6px;font-size:12px;" data-perm-idx="${idx}">
                    <option value="view" ${p.level === 'view' ? 'selected' : ''}>Can View</option>
                    <option value="comment" ${p.level === 'comment' ? 'selected' : ''}>Can Comment</option>
                    <option value="edit" ${p.level === 'edit' ? 'selected' : ''}>Can Edit</option>
                  </select>
                  <button class="btn btn-ghost btn-icon btn-sm" data-perm-remove="${idx}" title="Revoke">${icon('x', 14)}</button>
                </div>
              </div>
            `).join('')}
        </div>
      </div>
      <div class="modal-footer" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
        <div class="flex items-center gap-1">
          ${item.itemType !== 'folder' ? `
            <button class="btn btn-sm" id="btn-ds-to-chat">${icon('chat', 13)} Share to Chat</button>
            <button class="btn btn-sm" id="btn-ds-by-mail">${icon('mail', 13)} Share by Mail</button>
          ` : ''}
        </div>
        <div class="flex items-center gap-2">
          <button class="btn" data-close-modal>Cancel</button>
          <button class="btn btn-primary" id="btn-ds-save">${icon('check', 14)} Save Permissions</button>
        </div>
      </div>
    `);

    function syncTargetIdOptions() {
      const type = document.getElementById('ds-target-type')?.value;
      const sel = document.getElementById('ds-target-id');
      if (!sel) return;
      if (type === 'org') {
        sel.innerHTML = `<option value="all">All UP Diliman Members</option>`;
        sel.disabled = true;
      } else if (type === 'department') {
        sel.disabled = false;
        sel.innerHTML = departments.map((d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('');
      } else if (type === 'role') {
        sel.disabled = false;
        sel.innerHTML = `
          <option value="dept_president">Assistant Vice Presidents</option>
          <option value="member">General Members</option>
          <option value="president">President</option>
        `;
      } else {
        sel.disabled = false;
        sel.innerHTML = members.map((m) => {
          const deptLabel = getDepartment(m.departmentId)?.shortName;
          return `<option value="${m.id}">${escapeHtml(m.name)}${deptLabel ? ` (${escapeHtml(deptLabel)})` : ' (President)'}</option>`;
        }).join('');
      }
    }

    syncTargetIdOptions();
    document.getElementById('ds-target-type')?.addEventListener('change', syncTargetIdOptions);

    document.getElementById('btn-ds-add')?.addEventListener('click', () => {
      const targetType = document.getElementById('ds-target-type')?.value;
      const targetId = targetType === 'org' ? 'all' : document.getElementById('ds-target-id')?.value;
      const level = document.getElementById('ds-level')?.value;
      const existing = workingPerms.find((p) => p.targetType === targetType && p.targetId === targetId);
      if (existing) {
        existing.level = level;
      } else {
        workingPerms.push({ targetType, targetId, level });
      }
      draw();
    });

    document.querySelectorAll('[data-perm-idx]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(sel.getAttribute('data-perm-idx'));
        workingPerms[idx].level = e.target.value;
      });
    });

    document.querySelectorAll('[data-perm-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-perm-remove'));
        workingPerms.splice(idx, 1);
        draw();
      });
    });

    document.getElementById('btn-ds-to-chat')?.addEventListener('click', () => {
      openShareToChatModal(item);
    });

    document.getElementById('btn-ds-by-mail')?.addEventListener('click', () => {
      openShareByMailModal(item);
    });

    document.getElementById('btn-ds-save')?.addEventListener('click', async () => {
      try {
        await shareDriveItem(item.id, workingPerms);
        closeModal();
        showToast(`Updated sharing permissions for "${item.name}".`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  draw();
}

export function openNewFolderModal(parentId) {
  renderModalShell(`
    <div class="modal-header">
      <h3 class="text-base font-bold" style="margin:0;">Create New Folder</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body">
      <label class="text-xs font-semibold text-secondary" for="nf-name">Folder Name</label>
      <input id="nf-name" class="input mt-1" placeholder="e.g., Q1 Committee Minutes" autofocus />
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-nf-create">${icon('folderPlus', 14)} Create Folder</button>
    </div>
  `);

  document.getElementById('btn-nf-create')?.addEventListener('click', async () => {
    const name = document.getElementById('nf-name')?.value.trim();
    if (!name) {
      showToast('Please enter a folder name.', 'warning');
      return;
    }
    try {
      await createDriveFolder(name, parentId);
      closeModal();
      showToast(`Created folder "${name}".`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

export function openRenameItemModal(item) {
  renderModalShell(`
    <div class="modal-header">
      <h3 class="text-base font-bold" style="margin:0;">Rename Item</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body">
      <label class="text-xs font-semibold text-secondary" for="rn-name">New Name</label>
      <input id="rn-name" class="input mt-1" value="${escapeHtml(item.name)}" />
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-rn-save">Save Name</button>
    </div>
  `);

  document.getElementById('btn-rn-save')?.addEventListener('click', async () => {
    const name = document.getElementById('rn-name')?.value.trim();
    if (!name) {
      showToast('Name cannot be empty.', 'warning');
      return;
    }
    try {
      await updateDriveItem(item.id, { name });
      closeModal();
      showToast(`Renamed to "${name}".`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

export function openMoveItemModal(item) {
  const allFolders = (appState.data?.driveFolders || []).filter((f) => !f.trashed && f.id !== item.id);
  const currentParent = item.itemType === 'folder' ? item.parentId : item.folderId;

  renderModalShell(`
    <div class="modal-header">
      <h3 class="text-base font-bold" style="margin:0;">Move "${escapeHtml(item.name)}"</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body">
      <label class="text-xs font-semibold text-secondary" for="mv-dest">Destination Folder</label>
      <select id="mv-dest" class="select mt-1">
        <option value="root" ${!currentParent ? 'selected' : ''}>Drive Root</option>
        ${allFolders.map((f) => `<option value="${f.id}" ${currentParent === f.id ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}
      </select>
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-mv-save">Move Here</button>
    </div>
  `);

  document.getElementById('btn-mv-save')?.addEventListener('click', async () => {
    const dest = document.getElementById('mv-dest')?.value;
    try {
      await updateDriveItem(item.id, { folderId: dest === 'root' ? null : dest });
      closeModal();
      showToast(`Moved "${item.name}".`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

export async function openShareToChatModal(file) {
  if (!file) return;
  const user = getCurrentUser();
  const res = await apiRequest('GET', '/api/chat/channels');
  const channels = res.channels || [];

  renderModalShell(`
    <div class="modal-header">
      <h3 class="text-base font-bold" style="margin:0;">${icon('chat', 15)} Share File to Chat</h3>
      <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
    </div>
    <div class="modal-body flex-col gap-3">
      <div class="card" style="padding:10px 12px;background:var(--bg-hover);">
        <div class="text-xs text-muted">Drive File (view access auto-granted to channel members)</div>
        <div class="text-sm font-semibold mt-1">${escapeHtml(file.name)}</div>
      </div>
      <div>
        <label class="text-xs font-semibold text-secondary" for="stc-channel">Select Channel or DM</label>
        <select id="stc-channel" class="select mt-1">
          ${channels.map((c) => {
            const label = c.kind === 'dm'
              ? `DM: ${(c.memberIds || []).map((id) => getMember(id)?.name).filter((n) => n && n !== user.name).join(', ') || c.name}`
              : `#${c.name}`;
            return `<option value="${c.id}">${escapeHtml(label)}</option>`;
          }).join('')}
        </select>
      </div>
      <div>
        <label class="text-xs font-semibold text-secondary" for="stc-note">Message Note</label>
        <input id="stc-note" class="input mt-1" value="Sharing ${escapeHtml(file.name)} for review." />
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="btn-stc-send">${icon('send', 14)} Share in Chat</button>
    </div>
  `);

  document.getElementById('btn-stc-send')?.addEventListener('click', async () => {
    const channelId = document.getElementById('stc-channel')?.value;
    const body = document.getElementById('stc-note')?.value.trim() || `Shared ${file.name}`;
    if (!channelId) return;
    try {
      await postChatMessage({ channelId, body, attachmentFileIds: [file.id] });
      closeModal();
      appState.activeChatChannelId = channelId;
      appState.route = 'chat';
      notify();
      await loadChatChannels();
      await loadChatMessages(channelId);
      showToast(`Shared "${file.name}" to Chat.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

export function openShareByMailModal(file) {
  if (!file) return;
  openComposeMailModal({
    modeTitle: 'Share File by Mail',
    subject: `Shared File: ${file.name}`,
    body: `Hi,\n\nSharing "${file.name}" from IskOrg Drive for your review.\n`,
    attachments: [{ id: file.id, name: file.name }]
  });
}
