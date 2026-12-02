import { sendSocketPayload } from '../chat/wsClient.js';
import { saveDoc } from './api.js';

let quillInstance = null;
let mountedFileId = null;
let autosaveTimer = null;
let remoteCursors = {}; // actorId -> { actorName, range, color, updatedAt }
let presenceUsers = [];

const CURSOR_COLORS = ['#7b1113', '#059669', '#2563eb', '#d97706', '#7c3aed', '#be123c'];

function colorForActor(actorId) {
  let hash = 0;
  for (let i = 0; i < String(actorId).length; i++) {
    hash = (hash * 31 + String(actorId).charCodeAt(i)) >>> 0;
  }
  return CURSOR_COLORS[hash % CURSOR_COLORS.length];
}

export function unmountDocEditor() {
  if (mountedFileId) {
    sendSocketPayload({ type: 'room:leave', room: `doc:${mountedFileId}` });
  }
  clearTimeout(autosaveTimer);
  quillInstance = null;
  mountedFileId = null;
  remoteCursors = {};
  presenceUsers = [];
}

export function handleDocSocketEvent(payload) {
  if (!mountedFileId || payload.fileId !== mountedFileId) return;

  if (payload.type === 'doc:presence') {
    presenceUsers = payload.users || [];
    renderPresenceBar();
  } else if (payload.type === 'doc:cursor') {
    if (!payload.range) {
      delete remoteCursors[payload.actorId];
    } else {
      remoteCursors[payload.actorId] = {
        actorName: payload.actorName,
        range: payload.range,
        color: colorForActor(payload.actorId),
        updatedAt: Date.now()
      };
    }
    renderRemoteCursors();
  } else if (payload.type === 'doc:delta' && quillInstance && payload.delta) {
    quillInstance.updateContents(payload.delta, 'silent');
    renderRemoteCursors();
  } else if (payload.type === 'doc:saved') {
    const statusEl = document.getElementById('doc-save-status');
    if (statusEl) statusEl.textContent = `Synced by ${payload.updatedByName}`;
  }
}

function renderPresenceBar() {
  const host = document.getElementById('doc-presence-list');
  if (!host) return;
  host.innerHTML = presenceUsers
    .map(
      (u) => `
      <span class="badge badge-accent" style="border-color:${colorForActor(u.id)};color:${colorForActor(u.id)};background:#fff;">
        <span style="width:7px;height:7px;border-radius:999px;background:${colorForActor(u.id)};display:inline-block;"></span>
        ${u.name}
      </span>
    `
    )
    .join('');
}

function renderRemoteCursors() {
  const overlay = document.getElementById('doc-cursors-overlay');
  if (!overlay || !quillInstance) return;
  const maxLen = Math.max(0, quillInstance.getLength() - 1);
  const now = Date.now();
  let html = '';

  Object.entries(remoteCursors).forEach(([actorId, info]) => {
    if (now - info.updatedAt > 45000) return;
    const idx = Math.min(maxLen, Math.max(0, info.range?.index || 0));
    try {
      const bounds = quillInstance.getBounds(idx);
      if (!bounds) return;
      html += `
        <div class="remote-cursor" style="left:${bounds.left}px;top:${bounds.top}px;height:${Math.max(18, bounds.height)}px;border-color:${info.color};" data-cursor-actor="${actorId}">
          <span class="remote-cursor-label" style="background:${info.color};">${info.actorName}</span>
        </div>
      `;
    } catch (_) {
      // ignore out-of-bounds during fast edits
    }
  });

  overlay.innerHTML = html;
}

export function mountDocEditor({ file, doc, canEdit }) {
  const container = document.getElementById('doc-quill-editor');
  if (!container || typeof window.Quill === 'undefined') return;

  if (mountedFileId && mountedFileId !== file.id) {
    unmountDocEditor();
  }

  mountedFileId = file.id;
  container.innerHTML = '';

  const toolbarOptions = canEdit
    ? [
        [{ header: [1, 2, 3, false] }],
        ['bold', 'italic', 'underline', 'strike'],
        [{ color: [] }, { background: [] }],
        [{ list: 'ordered' }, { list: 'bullet' }],
        [{ align: [] }],
        ['blockquote', 'code-block', 'link', 'image'],
        ['clean']
      ]
    : false;

  const quill = new window.Quill(container, {
    theme: 'snow',
    readOnly: !canEdit,
    placeholder: 'Start writing your document...',
    modules: {
      table: true,
      toolbar: toolbarOptions
    }
  });

  if (doc?.delta?.ops) {
    quill.setContents(doc.delta, 'silent');
  }

  quillInstance = quill;
  renderPresenceBar();
  renderRemoteCursors();
  sendSocketPayload({ type: 'room:join', room: `doc:${file.id}` });

  const statusEl = document.getElementById('doc-save-status');

  quill.on('text-change', (delta, _oldDelta, source) => {
    doc.delta = quill.getContents();
    renderRemoteCursors();
    if (source !== 'user' || !canEdit) return;

    sendSocketPayload({ type: 'doc:delta', fileId: file.id, delta });

    if (statusEl) statusEl.textContent = 'Saving...';
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(async () => {
      try {
        await saveDoc(file.id, {
          delta: quill.getContents(),
          plainText: quill.getText().trim()
        });
        if (statusEl) statusEl.textContent = 'Autosaved';
      } catch (err) {
        if (statusEl) statusEl.textContent = `Save error: ${err.message}`;
      }
    }, 650);
  });

  quill.on('selection-change', (range) => {
    sendSocketPayload({
      type: 'doc:cursor',
      fileId: file.id,
      range: range ? { index: range.index, length: range.length } : null
    });
  });

  // Table & Image helpers
  const tableMod = quill.getModule('table');
  document.getElementById('btn-doc-insert-table')?.addEventListener('click', () => {
    if (!canEdit || !tableMod) return;
    quill.focus();
    tableMod.insertTable(3, 3);
  });
  document.getElementById('btn-doc-add-row')?.addEventListener('click', () => {
    if (!canEdit || !tableMod) return;
    tableMod.insertRowBelow();
  });
  document.getElementById('btn-doc-add-col')?.addEventListener('click', () => {
    if (!canEdit || !tableMod) return;
    tableMod.insertColumnRight();
  });
  document.getElementById('btn-doc-del-table')?.addEventListener('click', () => {
    if (!canEdit || !tableMod) return;
    tableMod.deleteTable();
  });

  document.getElementById('btn-doc-snapshot')?.addEventListener('click', async () => {
    if (!canEdit) return;
    try {
      if (statusEl) statusEl.textContent = 'Saving snapshot...';
      await saveDoc(file.id, {
        delta: quill.getContents(),
        plainText: quill.getText().trim(),
        saveSnapshot: true,
        snapshotNote: 'Manual revision checkpoint'
      });
      if (statusEl) statusEl.textContent = 'Snapshot saved';
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
    }
  });
}
