import { closeModal } from '../../components/modals.js';
import { icon } from '../../icons.js';
import { appState, escapeHtml, getDepartment, getMember, notify, showToast } from '../../state.js';
import { openDriveShareModal, openShareByMailModal, openShareToChatModal } from '../drive/shareModal.js';
import { createDoc, loadDoc, loadDocsList } from './api.js';
import { mountDocEditor, unmountDocEditor } from './editor.js';

function openNewDocModal() {
  if (appState.notifOpen || appState.launcherOpen) {
    appState.notifOpen = false;
    appState.launcherOpen = false;
    notify();
  }
  const folders = (appState.data?.driveFolders || []).filter((f) => !f.trashed);
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="text-base font-bold" style="margin:0;">Create New IskOrg Doc</h3>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body flex-col gap-3">
          <div>
            <label class="text-xs font-semibold text-secondary" for="nd-title">Document Title</label>
            <input id="nd-title" class="input mt-1" placeholder="e.g., Q1 Committee Meeting Notes" autofocus />
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary" for="nd-folder">Save in Drive Folder</label>
            <select id="nd-folder" class="select mt-1">
              <option value="">Drive Root</option>
              ${folders.map((f) => `<option value="${f.id}">${escapeHtml(f.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" data-close-modal>Cancel</button>
          <button class="btn btn-primary" id="btn-nd-create">${icon('plus', 14)} Create Document</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  document.getElementById('btn-nd-create')?.addEventListener('click', async () => {
    const title = document.getElementById('nd-title')?.value.trim();
    const folderId = document.getElementById('nd-folder')?.value || null;
    if (!title) {
      showToast('Please enter a document title.', 'warning');
      return;
    }
    try {
      await createDoc({ title, folderId });
      closeModal();
      showToast(`Created "${title}.doc" in IskOrg Drive.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

export function renderDocs() {
  if (!appState.docsList && !appState.docsLoading) {
    setTimeout(async () => {
      const list = await loadDocsList();
      if (appState.activeDocId) {
        await loadDoc(appState.activeDocId);
      } else if (list.length > 0) {
        await loadDoc(list[0].id);
      }
    }, 0);
    return `<div class="card card-body text-muted">Loading IskOrg Docs...</div>`;
  }

  const docs = appState.docsList || [];
  const activePayload = appState.activeDocData;
  const activeFile = activePayload?.file;
  const activeDoc = activePayload?.doc;

  if (appState.activeDocId && (!activeFile || activeFile.id !== appState.activeDocId)) {
    setTimeout(() => loadDoc(appState.activeDocId), 0);
  }

  const canEdit = activeFile?.effectivePermission === 'edit';
  const owner = activeFile ? getMember(activeFile.ownerId) : null;

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-xl font-bold" style="margin:0;">IskOrg Docs</h1>
          <span class="badge badge-accent">Real-Time Collaboration</span>
        </div>
        <div class="text-xs text-muted mt-1">Rich-text formatting, tables, images, autosave, and live multi-cursor editing saved in Drive</div>
      </div>
      <div class="flex items-center gap-2">
        <button class="btn btn-sm" data-nav-drive>${icon('drive', 14)} Open Drive</button>
        <button class="btn btn-primary btn-sm" id="btn-docs-new">${icon('plus', 14)} New Doc</button>
      </div>
    </div>

    <div class="docs-shell">
      <div class="card card-body docs-rail">
        <div class="text-xs font-semibold text-muted mb-1" style="text-transform:uppercase;">Documents in Drive (${docs.length})</div>
        ${docs.length === 0 ? `<div class="text-xs text-muted">No accessible Docs yet.</div>` : docs.map((d) => {
          const dept = getDepartment(d.departmentId);
          return `
            <button class="nav-item ${activeFile?.id === d.id ? 'active' : ''}" data-open-doc="${d.id}" style="flex-direction:column;align-items:flex-start;gap:2px;">
              <span class="flex items-center gap-2 w-full">
                ${icon('doc', 14)}
                <span class="truncate font-semibold text-xs">${escapeHtml(d.name)}</span>
              </span>
              <span class="text-xs text-muted" style="font-size:10.5px;padding-left:22px;">
                ${escapeHtml(dept?.shortName || '')} · ${escapeHtml(d.effectivePermission)}
              </span>
            </button>
          `;
        }).join('')}
      </div>

      <div class="card doc-editor-card">
        ${activeFile ? `
          <div class="card-header" style="flex-wrap:wrap;gap:10px;">
            <div style="min-width:0;">
              <div class="flex items-center gap-2" style="flex-wrap:wrap;">
                <h2 class="text-base font-bold truncate" style="margin:0;">${escapeHtml(activeFile.name)}</h2>
                <span class="badge ${canEdit ? 'badge-accent' : 'badge-warning'}">
                  ${canEdit ? 'Edit Access' : `Read-Only (${escapeHtml(activeFile.effectivePermission)})`}
                </span>
                <span id="doc-save-status" class="text-xs text-muted">Autosave ready</span>
              </div>
              <div class="text-xs text-muted mt-1">
                Owner: ${escapeHtml(owner?.name || 'Member')} · Last saved by ${escapeHtml(activeDoc?.updatedByName || 'Author')}
              </div>
            </div>

            <div class="flex items-center gap-2" style="flex-wrap:wrap;">
              <div id="doc-presence-list" class="flex items-center gap-1" style="flex-wrap:wrap;"></div>
              <button class="btn btn-sm" id="btn-doc-to-chat">${icon('chat', 13)} To Chat</button>
              <button class="btn btn-sm" id="btn-doc-by-mail">${icon('mail', 13)} By Mail</button>
              ${activeFile.canShare ? `<button class="btn btn-sm" id="btn-doc-share">${icon('share', 13)} Share</button>` : ''}
              ${canEdit ? `<button class="btn btn-soft btn-sm" id="btn-doc-snapshot">${icon('history', 13)} Save Snapshot</button>` : ''}
            </div>
          </div>

          ${canEdit ? `
            <div class="doc-table-bar">
              <span class="text-xs font-semibold text-muted">Table Tools:</span>
              <button class="btn btn-sm" id="btn-doc-insert-table">+ Insert 3×3 Table</button>
              <button class="btn btn-sm" id="btn-doc-add-row">+ Row</button>
              <button class="btn btn-sm" id="btn-doc-add-col">+ Column</button>
              <button class="btn btn-sm" id="btn-doc-del-table">Delete Table</button>
            </div>
          ` : `
            <div class="doc-table-bar" style="background:var(--warning-soft);">
              <span class="text-xs font-medium">${icon('lock', 12)} You have <strong>${escapeHtml(activeFile.effectivePermission)}</strong> clearance. Live edits from collaborators still appear in real time.</span>
            </div>
          `}

          <div class="doc-editor-stage">
            <div id="doc-cursors-overlay" class="doc-cursors-overlay"></div>
            <div id="doc-quill-editor"></div>
          </div>
        ` : `<div class="card-body text-muted">Select or create a document to start editing.</div>`}
      </div>
    </div>
  `;
}

export function bindDocsEvents() {
  document.getElementById('btn-docs-new')?.addEventListener('click', openNewDocModal);

  document.querySelector('[data-nav-drive]')?.addEventListener('click', () => {
    unmountDocEditor();
    appState.route = 'drive';
    appState.driveData = null;
    notify();
  });

  document.querySelectorAll('[data-open-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-open-doc');
      unmountDocEditor();
      loadDoc(id);
    });
  });

  document.getElementById('btn-doc-share')?.addEventListener('click', () => {
    if (appState.activeDocData?.file) {
      openDriveShareModal(appState.activeDocData.file);
    }
  });
  document.getElementById('btn-doc-to-chat')?.addEventListener('click', () => {
    if (appState.activeDocData?.file) openShareToChatModal(appState.activeDocData.file);
  });
  document.getElementById('btn-doc-by-mail')?.addEventListener('click', () => {
    if (appState.activeDocData?.file) openShareByMailModal(appState.activeDocData.file);
  });

  const activePayload = appState.activeDocData;
  if (activePayload?.file && activePayload?.doc) {
    mountDocEditor({
      file: activePayload.file,
      doc: activePayload.doc,
      canEdit: activePayload.file.effectivePermission === 'edit'
    });
  }
}
