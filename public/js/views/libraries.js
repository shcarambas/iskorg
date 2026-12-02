import { openAccessDeniedModal, openFileVersionModal } from '../components/modals.js';
import { icon } from '../icons.js';
import {
  appState,
  canAccessFile,
  canAccessFolder,
  escapeHtml,
  getCurrentUser,
  getDepartment,
  notify
} from '../state.js';

export function renderLibraries() {
  const user = getCurrentUser();
  const data = appState.data;
  const folders = data.libraryFolders;
  const activeFolder = folders.find((f) => f.id === appState.selectedFolderId) || folders[0];
  const folderAllowed = activeFolder ? canAccessFolder(user, activeFolder) : false;
  const folderFiles = data.libraryFiles.filter((f) => f.folderId === activeFolder?.id);

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <h1 class="text-xl font-bold" style="margin:0;">Departmental Shared Libraries (Turnover Repositories)</h1>
        <div class="text-xs text-muted">Versioned templates, brand kits, and handover notes protected by department RBAC</div>
      </div>
    </div>

    <div class="grid-3 mb-4" style="grid-template-columns: 290px 1fr;">
      <div class="card card-body flex-col gap-2" style="align-self:start;">
        <div class="text-xs font-semibold text-muted mb-1" style="text-transform:uppercase;">Department Repositories</div>
        ${folders.map((folder) => {
          const allowed = canAccessFolder(user, folder);
          const dept = getDepartment(folder.departmentId);
          const isSelected = activeFolder?.id === folder.id;
          return `
            <button
              class="nav-item ${isSelected ? 'active' : ''}"
              data-select-folder="${folder.id}"
              style="justify-content:space-between;"
            >
              <span class="flex items-center gap-2 truncate">
                ${icon(allowed ? 'folder' : 'lock', 15)}
                <span class="truncate">${escapeHtml(dept?.shortName || folder.name)}</span>
              </span>
              ${allowed ? `<span class="nav-badge">${data.libraryFiles.filter((f) => f.folderId === folder.id).length}</span>` : `<span class="badge badge-danger" style="font-size:10px;">Locked</span>`}
            </button>
          `;
        }).join('')}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="flex items-center gap-2">
              <h3 class="text-base font-bold" style="margin:0;">${escapeHtml(activeFolder?.name || '')}</h3>
              ${folderAllowed ? `<span class="badge badge-success">${icon('unlock', 12)} Authorized</span>` : `<span class="badge badge-danger">${icon('lock', 12)} Restricted</span>`}
            </div>
            <div class="text-xs text-muted mt-1">${escapeHtml(activeFolder?.description || '')}</div>
          </div>
        </div>

        ${folderAllowed ? `
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Document &amp; Handover Note</th>
                  <th>Version</th>
                  <th>Approval Status</th>
                  <th>Access</th>
                </tr>
              </thead>
              <tbody>
                ${folderFiles.map((file) => {
                  const fileAllowed = canAccessFile(user, file);
                  return `
                    <tr class="clickable-row" data-click-file="${file.id}">
                      <td>
                        <div class="flex items-center gap-2 font-semibold">
                          ${icon(fileAllowed ? 'file' : 'lock', 15)}
                          <span>${escapeHtml(file.title)}</span>
                        </div>
                        <div class="text-xs text-muted mt-1">${escapeHtml(file.handoverNote)}</div>
                      </td>
                      <td>
                        <span class="badge badge-accent">${escapeHtml(file.currentVersion)}</span>
                        <div class="text-xs text-muted mt-1">${file.versions.length} versions</div>
                      </td>
                      <td>
                        ${file.approved
                          ? `<span class="badge badge-success">${icon('check', 12)} Approved</span>`
                          : `<span class="badge badge-warning">Pending Approval</span>`}
                      </td>
                      <td>
                        ${fileAllowed
                          ? `<button class="btn btn-sm">Open &amp; History</button>`
                          : `<button class="btn btn-danger-soft btn-sm">Locked · Request</button>`}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        ` : `
          <div class="card-body locked-card" style="margin:18px;border-radius:12px;text-align:center;padding:36px 24px;">
            <div style="width:48px;height:48px;margin:0 auto 12px;border-radius:12px;background:var(--danger-soft);color:var(--danger);border:1px solid var(--danger-border);display:flex;align-items:center;justify-content:center;">
              ${icon('lock', 22)}
            </div>
            <h3 class="text-base font-bold" style="margin:0 0 6px;">Access Restricted: You do not have permission to view this resource</h3>
            <p class="text-sm text-secondary" style="max-width:460px;margin:0 auto 16px;">
              <strong>${escapeHtml(activeFolder?.name)}</strong> is a private departmental repository. Only members of ${escapeHtml(getDepartment(activeFolder?.departmentId)?.name || 'this department')} and the President can browse these turnover files.
            </p>
            <button class="btn btn-primary" id="btn-request-folder-access">
              ${icon('send', 14)} Request Access
            </button>
          </div>
        `}
      </div>
    </div>
  `;
}

export function bindLibrariesEvents() {
  const user = getCurrentUser();
  const data = appState.data;

  document.querySelectorAll('[data-select-folder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const folderId = btn.getAttribute('data-select-folder');
      const folder = data.libraryFolders.find((f) => f.id === folderId);
      appState.selectedFolderId = folderId;
      notify();
      if (folder && !canAccessFolder(user, folder)) {
        openAccessDeniedModal({
          resourceType: 'library_folder',
          resourceId: folder.id,
          resourceName: folder.name,
          targetDepartmentId: folder.departmentId,
          detail: `This private repository belongs to ${getDepartment(folder.departmentId)?.name}.`
        });
      }
    });
  });

  document.getElementById('btn-request-folder-access')?.addEventListener('click', () => {
    const folder = data.libraryFolders.find((f) => f.id === appState.selectedFolderId);
    if (!folder) return;
    openAccessDeniedModal({
      resourceType: 'library_folder',
      resourceId: folder.id,
      resourceName: folder.name,
      targetDepartmentId: folder.departmentId
    });
  });

  document.querySelectorAll('[data-click-file]').forEach((row) => {
    row.addEventListener('click', () => {
      const file = data.libraryFiles.find((f) => f.id === row.getAttribute('data-click-file'));
      if (!file) return;
      if (canAccessFile(user, file)) {
        openFileVersionModal(file.id);
      } else {
        openAccessDeniedModal({
          resourceType: 'library_file',
          resourceId: file.id,
          resourceName: file.title,
          targetDepartmentId: file.departmentId,
          detail: 'This confidential document requires department clearance or President approval.'
        });
      }
    });
  });
}
