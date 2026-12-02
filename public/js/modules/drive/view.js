import { icon } from '../../icons.js';
import {
  appState,
  escapeHtml,
  getCurrentUser,
  getDepartment,
  getMember,
  notify,
  showToast
} from '../../state.js';
import {
  deleteDriveItem,
  downloadDriveFileUrl,
  loadDriveItems,
  updateDriveItem,
  uploadDriveFile
} from './api.js';
import {
  openDriveShareModal,
  openMoveItemModal,
  openNewFolderModal,
  openRenameItemModal,
  openShareByMailModal,
  openShareToChatModal
} from './shareModal.js';

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function fileIconName(item) {
  if (item.itemType === 'folder') return 'folder';
  if (item.kind === 'doc') return 'doc';
  if (item.kind === 'sheet') return 'sheet';
  if (item.kind === 'slide') return 'slide';
  return 'file';
}

function kindBadgeLabel(item) {
  if (item.itemType === 'folder') return 'Folder';
  if (item.kind === 'doc') return 'Doc';
  if (item.kind === 'sheet') return 'Sheet';
  if (item.kind === 'slide') return 'Slide';
  return 'Upload';
}

function permBadgeClass(perm) {
  if (perm === 'edit') return 'badge-accent';
  if (perm === 'comment') return 'badge-warning';
  return '';
}

export function renderDrive() {
  const user = getCurrentUser();
  const drive = appState.driveData;

  if (!drive) {
    setTimeout(() => loadDriveItems(), 0);
    return `<div class="card card-body text-muted">Loading IskOrg Drive...</div>`;
  }

  const folders = drive.folders || [];
  const files = drive.files || [];
  const items = [...folders, ...files];
  const usedMB = ((drive.storageUsedBytes || 0) / (1024 * 1024)).toFixed(2);
  const inTrash = appState.driveView === 'trash';

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-xl font-bold" style="margin:0;">IskOrg Drive</h1>
          <span class="badge badge-accent">Central Workspace Storage</span>
        </div>
        <div class="text-xs text-muted mt-1">Unified files, folders, Docs, Sheets, and Slides protected by UP Diliman RBAC</div>
      </div>
      <div class="flex items-center gap-2">
        <button class="btn btn-sm" id="btn-drive-new-folder">${icon('folderPlus', 14)} New Folder</button>
        <label class="btn btn-primary btn-sm" style="cursor:pointer;">
          ${icon('upload', 14)} Upload File
          <input type="file" id="drive-upload-input" style="display:none;" />
        </label>
      </div>
    </div>

    <div class="drive-shell">
      <div class="card card-body drive-rail">
        <div class="text-xs font-semibold text-muted mb-1" style="text-transform:uppercase;">Locations</div>
        ${[
          { id: 'all', label: 'All Workspace', ic: 'drive' },
          { id: 'my', label: 'My Drive', ic: 'user' },
          { id: 'shared', label: 'Shared with Me', ic: 'users' },
          { id: 'starred', label: 'Starred', ic: 'star' },
          { id: 'trash', label: 'Trash', ic: 'trash' }
        ].map((nav) => `
          <button class="nav-item ${appState.driveView === nav.id ? 'active' : ''}" data-drive-view="${nav.id}">
            ${icon(nav.ic, 15)}
            <span>${nav.label}</span>
          </button>
        `).join('')}

        <div class="mt-4" style="padding-top:12px;border-top:1px solid var(--border);">
          <div class="flex items-center justify-between text-xs mb-1">
            <span class="text-muted font-medium">Org Storage</span>
            <span class="tabular font-semibold">${usedMB} MB</span>
          </div>
          <div class="progress-track" style="height:6px;">
            <div class="progress-seg-prog" style="width:${Math.min(100, Math.max(4, Math.round(((drive.storageUsedBytes || 0) / (50 * 1024 * 1024)) * 100)))}%"></div>
          </div>
          <div class="text-xs text-muted mt-2">Max upload: 10 MB · Allowed: PDF, Images, Office, CSV, TXT, MD</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header" style="flex-wrap:wrap;gap:10px;">
          <div class="flex items-center gap-2" style="flex-wrap:wrap;">
            <button class="btn btn-ghost btn-sm" data-drive-crumb="" style="padding:4px 8px;">Drive</button>
            ${(drive.breadcrumbs || []).map((b) => `
              <span class="text-muted">/</span>
              <button class="btn btn-ghost btn-sm" data-drive-crumb="${b.id}" style="padding:4px 8px;">${escapeHtml(b.name)}</button>
            `).join('')}
          </div>

          <div class="flex items-center gap-2" style="flex-wrap:wrap;">
            <input id="drive-search-input" class="input" style="width:210px;" value="${escapeHtml(appState.driveSearch)}" placeholder="Search Drive files &amp; folders..." />
            <select id="drive-kind-select" class="select" style="width:130px;">
              <option value="all" ${appState.driveKindFilter === 'all' ? 'selected' : ''}>All Types</option>
              <option value="doc" ${appState.driveKindFilter === 'doc' ? 'selected' : ''}>Docs</option>
              <option value="sheet" ${appState.driveKindFilter === 'sheet' ? 'selected' : ''}>Sheets</option>
              <option value="slide" ${appState.driveKindFilter === 'slide' ? 'selected' : ''}>Slides</option>
              <option value="upload" ${appState.driveKindFilter === 'upload' ? 'selected' : ''}>Uploads</option>
            </select>
          </div>
        </div>

        ${items.length === 0 ? `
          <div class="card-body" style="text-align:center;padding:42px 24px;">
            <div class="text-sm font-semibold">${inTrash ? 'Trash is empty' : 'No files or folders match this view'}</div>
            <div class="text-xs text-muted mt-1">Create a folder or upload a file to store it in IskOrg Drive.</div>
          </div>
        ` : `
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Owner &amp; Dept</th>
                  <th>Clearance</th>
                  <th>Size</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${items.map((item) => {
                  const owner = getMember(item.ownerId);
                  const dept = getDepartment(item.departmentId);
                  const isFolder = item.itemType === 'folder';
                  const isStarred = (item.starredBy || []).includes(user.id);
                  const canEdit = item.effectivePermission === 'edit';

                  return `
                    <tr class="clickable-row" data-drive-row="${item.id}" data-item-type="${item.itemType}">
                      <td>
                        <div class="flex items-center gap-2">
                          <span style="color:var(--accent);display:inline-flex;">${icon(fileIconName(item), 16)}</span>
                          <div>
                            <div class="font-semibold">${escapeHtml(item.name)}</div>
                            ${(item.permissions || []).length > 0 ? `<div class="text-xs text-muted">${item.permissions.length} sharing rule(s)</div>` : ''}
                          </div>
                        </div>
                      </td>
                      <td><span class="badge">${kindBadgeLabel(item)}</span></td>
                      <td>
                        <div class="text-xs font-medium">${escapeHtml(owner?.name || 'Member')}</div>
                        <div class="text-xs text-muted">${escapeHtml(dept?.shortName || '')}</div>
                      </td>
                      <td><span class="badge ${permBadgeClass(item.effectivePermission)}">${escapeHtml(item.effectivePermission)}</span></td>
                      <td class="text-xs tabular text-muted">${isFolder ? '—' : formatBytes(item.sizeBytes)}</td>
                      <td>
                        <div class="flex items-center gap-1" data-stop-row>
                          <button class="btn btn-ghost btn-icon btn-sm" title="Star" data-drive-star="${item.id}" data-starred="${isStarred}">
                            ${icon('star', 14, isStarred ? 'star-active' : '')}
                          </button>
                          ${!isFolder && !inTrash ? `
                            <a class="btn btn-ghost btn-icon btn-sm" href="${downloadDriveFileUrl(item.id)}" title="Download">${icon('download', 14)}</a>
                            <button class="btn btn-ghost btn-icon btn-sm" title="Share to Chat" data-drive-to-chat="${item.id}">${icon('chat', 14)}</button>
                            <button class="btn btn-ghost btn-icon btn-sm" title="Share by Mail" data-drive-by-mail="${item.id}">${icon('mail', 14)}</button>
                          ` : ''}
                          ${item.canShare && !inTrash ? `
                            <button class="btn btn-ghost btn-icon btn-sm" title="Share & Permissions" data-drive-share="${item.id}">${icon('share', 14)}</button>
                          ` : ''}
                          ${canEdit && !inTrash ? `
                            <button class="btn btn-ghost btn-icon btn-sm" title="Rename" data-drive-rename="${item.id}">${icon('edit', 14)}</button>
                            <button class="btn btn-ghost btn-icon btn-sm" title="Move" data-drive-move="${item.id}">${icon('folder', 14)}</button>
                            <button class="btn btn-ghost btn-icon btn-sm" title="Move to Trash" data-drive-trash="${item.id}">${icon('trash', 14)}</button>
                          ` : ''}
                          ${canEdit && inTrash ? `
                            <button class="btn btn-sm" data-drive-restore="${item.id}">Restore</button>
                            <button class="btn btn-danger-soft btn-sm" data-drive-purge="${item.id}">Delete Forever</button>
                          ` : ''}
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    </div>
  `;
}

export function bindDriveEvents() {
  const drive = appState.driveData;
  const allItems = [...(drive?.folders || []), ...(drive?.files || [])];
  const findItem = (id) => allItems.find((i) => i.id === id);

  document.querySelectorAll('[data-drive-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.driveView = btn.getAttribute('data-drive-view');
      appState.driveFolderId = null;
      loadDriveItems();
    });
  });

  document.querySelectorAll('[data-drive-crumb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-drive-crumb') || null;
      appState.driveView = 'all';
      appState.driveFolderId = id;
      loadDriveItems();
    });
  });

  document.getElementById('drive-search-input')?.addEventListener('input', (e) => {
    appState.driveSearch = e.target.value;
    loadDriveItems().then(() => {
      const el = document.getElementById('drive-search-input');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  });

  document.getElementById('drive-kind-select')?.addEventListener('change', (e) => {
    appState.driveKindFilter = e.target.value;
    loadDriveItems();
  });

  document.getElementById('btn-drive-new-folder')?.addEventListener('click', () => {
    openNewFolderModal(appState.driveFolderId);
  });

  document.getElementById('drive-upload-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('File exceeds the 10 MB upload limit.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await uploadDriveFile({
          name: file.name,
          mimeType: file.type,
          folderId: appState.driveFolderId,
          contentBase64: reader.result
        });
        showToast(`Uploaded "${file.name}" to IskOrg Drive.`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    reader.readAsDataURL(file);
  });

  document.querySelectorAll('[data-stop-row]').forEach((el) => {
    el.addEventListener('click', (e) => e.stopPropagation());
  });

  document.querySelectorAll('[data-drive-row]').forEach((row) => {
    row.addEventListener('click', () => {
      const item = findItem(row.getAttribute('data-drive-row'));
      if (!item) return;
      if (item.itemType === 'folder' && !item.trashed) {
        appState.driveView = 'all';
        appState.driveFolderId = item.id;
        loadDriveItems();
      } else if (item.kind === 'doc') {
        appState.activeDocId = item.id;
        appState.activeDocData = null;
        appState.docsList = null;
        appState.route = 'docs';
        notify();
      } else if (item.kind === 'sheet') {
        appState.activeSheetId = item.id;
        appState.activeSheetData = null;
        appState.sheetsList = null;
        appState.route = 'sheets';
        notify();
      } else if (item.kind === 'slide') {
        appState.activeSlideFileId = item.id;
        appState.activeSlideData = null;
        appState.slidesList = null;
        appState.route = 'slides';
        notify();
      }
    });
  });

  document.querySelectorAll('[data-drive-star]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-drive-star');
      const starred = btn.getAttribute('data-starred') !== 'true';
      try {
        await updateDriveItem(id, { starred });
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-drive-share]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = findItem(btn.getAttribute('data-drive-share'));
      if (item) openDriveShareModal(item);
    });
  });

  document.querySelectorAll('[data-drive-to-chat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = findItem(btn.getAttribute('data-drive-to-chat'));
      if (item) openShareToChatModal(item);
    });
  });

  document.querySelectorAll('[data-drive-by-mail]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = findItem(btn.getAttribute('data-drive-by-mail'));
      if (item) openShareByMailModal(item);
    });
  });

  document.querySelectorAll('[data-drive-rename]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = findItem(btn.getAttribute('data-drive-rename'));
      if (item) openRenameItemModal(item);
    });
  });

  document.querySelectorAll('[data-drive-move]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = findItem(btn.getAttribute('data-drive-move'));
      if (item) openMoveItemModal(item);
    });
  });

  document.querySelectorAll('[data-drive-trash]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await deleteDriveItem(btn.getAttribute('data-drive-trash'), false);
        showToast('Moved item to Trash.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-drive-restore]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await updateDriveItem(btn.getAttribute('data-drive-restore'), { trashed: false });
        showToast('Item restored from Trash.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-drive-purge]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await deleteDriveItem(btn.getAttribute('data-drive-purge'), true);
        showToast('Item permanently deleted.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
