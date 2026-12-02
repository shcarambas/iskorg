import { closeModal, openPartnerTimelineModal, openTaskModal } from '../../components/modals.js';
import { icon } from '../../icons.js';
import { apiRequest, appState, escapeHtml, notify } from '../../state.js';
import { loadChatChannels, loadChatMessages } from '../chat/api.js';
import { loadDriveItems } from '../drive/api.js';
import { loadMailDetail, loadMailFolder } from '../mail/api.js';
import { joinMeetRoom } from '../meet/api.js';

let searchTimer = null;

export function openUnifiedSearchModal(initialQuery = '') {
  if (appState.notifOpen || appState.launcherOpen) {
    appState.notifOpen = false;
    appState.launcherOpen = false;
    notify();
  }

  let currentQuery = initialQuery;
  let results = null;
  let loading = false;

  const root = document.getElementById('modal-root');
  if (!root) return;

  async function runQuery(q) {
    currentQuery = q;
    if (!q.trim()) {
      results = null;
      loading = false;
      drawResults();
      return;
    }
    loading = true;
    drawResults();
    try {
      results = await apiRequest('GET', `/api/search?q=${encodeURIComponent(q.trim())}`);
    } catch (_) {
      results = { files: [], folders: [], mail: [], chat: [], meet: [], org: [] };
    } finally {
      loading = false;
      drawResults();
    }
  }

  function renderResultsBody() {
    if (!currentQuery.trim()) {
      return `
        <div class="text-sm text-muted" style="text-align:center;padding:28px 16px;">
          Search across <strong>Drive files, Docs, Sheets, Slides, Mail, Chat messages, Meet rooms, Partners &amp; Tasks</strong>.
        </div>
      `;
    }
    if (loading && !results) {
      return `<div class="text-sm text-muted" style="text-align:center;padding:24px;">Searching IskOrg workspace...</div>`;
    }
    const r = results || {};
    const total =
      (r.files?.length || 0) +
      (r.folders?.length || 0) +
      (r.mail?.length || 0) +
      (r.chat?.length || 0) +
      (r.meet?.length || 0) +
      (r.org?.length || 0);

    if (total === 0) {
      return `<div class="text-sm text-muted" style="text-align:center;padding:28px 16px;">No matching items found for "${escapeHtml(currentQuery)}".</div>`;
    }

    return `
      <div class="flex-col gap-3">
        ${(r.files || []).length > 0 ? `
          <div>
            <div class="text-xs font-bold text-muted mb-1" style="text-transform:uppercase;">Drive Files, Docs, Sheets &amp; Slides</div>
            <div class="flex-col gap-1">
              ${r.files.map((f) => `
                <button class="btn w-full justify-between" data-sr-file="${f.id}" data-sr-kind="${f.kind}">
                  <span class="flex items-center gap-2 truncate">
                    ${icon(f.kind === 'doc' ? 'doc' : f.kind === 'sheet' ? 'sheet' : f.kind === 'slide' ? 'slide' : 'file', 14)}
                    <span class="font-semibold truncate">${escapeHtml(f.name)}</span>
                  </span>
                  <span class="badge">${escapeHtml(f.kind)}</span>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${(r.folders || []).length > 0 ? `
          <div>
            <div class="text-xs font-bold text-muted mb-1" style="text-transform:uppercase;">Drive Folders</div>
            <div class="flex-col gap-1">
              ${r.folders.map((f) => `
                <button class="btn w-full justify-between" data-sr-folder="${f.id}">
                  <span class="flex items-center gap-2 truncate">${icon('folder', 14)} <span class="font-semibold truncate">${escapeHtml(f.name)}</span></span>
                  <span class="badge">Drive</span>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${(r.mail || []).length > 0 ? `
          <div>
            <div class="text-xs font-bold text-muted mb-1" style="text-transform:uppercase;">Internal Mail</div>
            <div class="flex-col gap-1">
              ${r.mail.map((m) => `
                <button class="btn w-full justify-between" data-sr-mail="${m.id}" data-sr-folder="${m.folder}">
                  <span class="flex items-center gap-2 truncate">
                    ${icon('mail', 14)}
                    <span class="font-semibold truncate">${escapeHtml(m.subject)}</span>
                    <span class="text-xs text-muted truncate">· ${escapeHtml(m.fromName)}</span>
                  </span>
                  <span class="badge">${escapeHtml(m.folder)}</span>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${(r.chat || []).length > 0 ? `
          <div>
            <div class="text-xs font-bold text-muted mb-1" style="text-transform:uppercase;">Chat Messages</div>
            <div class="flex-col gap-1">
              ${r.chat.map((c) => `
                <button class="btn w-full justify-between" data-sr-chat="${c.channelId}">
                  <span class="flex items-center gap-2 truncate">
                    ${icon('chat', 14)}
                    <span class="font-semibold">${escapeHtml(c.channelName)}</span>
                    <span class="text-xs text-muted truncate">${escapeHtml(c.senderName)}: ${escapeHtml(c.snippet)}</span>
                  </span>
                  <span class="badge">Chat</span>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${(r.meet || []).length > 0 ? `
          <div>
            <div class="text-xs font-bold text-muted mb-1" style="text-transform:uppercase;">Meet Rooms</div>
            <div class="flex-col gap-1">
              ${r.meet.map((m) => `
                <button class="btn w-full justify-between" data-sr-meet="${m.id}">
                  <span class="flex items-center gap-2 truncate">${icon('meet', 14)} <span class="font-semibold truncate">${escapeHtml(m.title)}</span></span>
                  <span class="badge">${escapeHtml(m.code)}</span>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${(r.org || []).length > 0 ? `
          <div>
            <div class="text-xs font-bold text-muted mb-1" style="text-transform:uppercase;">Org Hub (Partners &amp; Tasks)</div>
            <div class="flex-col gap-1">
              ${r.org.map((o) => `
                <button class="btn w-full justify-between" data-sr-org-type="${o.type}" data-sr-org-id="${o.id}">
                  <span class="truncate font-semibold">${escapeHtml(o.title)}</span>
                  <span class="badge">${escapeHtml(o.subtitle)}</span>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function drawResults() {
    const bodyEl = document.getElementById('us-results-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = renderResultsBody();

    bodyEl.querySelectorAll('[data-sr-file]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-sr-file');
        const kind = btn.getAttribute('data-sr-kind');
        closeModal();
        if (kind === 'doc') {
          appState.activeDocId = id;
          appState.activeDocData = null;
          appState.docsList = null;
          appState.route = 'docs';
        } else if (kind === 'sheet') {
          appState.activeSheetId = id;
          appState.activeSheetData = null;
          appState.sheetsList = null;
          appState.route = 'sheets';
        } else if (kind === 'slide') {
          appState.activeSlideFileId = id;
          appState.activeSlideData = null;
          appState.slidesList = null;
          appState.route = 'slides';
        } else {
          appState.route = 'drive';
          appState.driveView = 'all';
          appState.driveSearch = btn.querySelector('.font-semibold')?.textContent || '';
          appState.driveData = null;
        }
        notify();
      });
    });

    bodyEl.querySelectorAll('[data-sr-folder]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.getAttribute('data-sr-folder');
        closeModal();
        appState.route = 'drive';
        appState.driveView = 'all';
        appState.driveFolderId = fid;
        appState.driveSearch = '';
        notify();
        loadDriveItems();
      });
    });

    bodyEl.querySelectorAll('[data-sr-mail]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mid = btn.getAttribute('data-sr-mail');
        const folder = btn.getAttribute('data-sr-folder') || 'inbox';
        closeModal();
        appState.route = 'mail';
        appState.mailFolder = folder;
        notify();
        await loadMailFolder(folder);
        await loadMailDetail(mid);
      });
    });

    bodyEl.querySelectorAll('[data-sr-chat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cid = btn.getAttribute('data-sr-chat');
        closeModal();
        appState.route = 'chat';
        appState.activeChatChannelId = cid;
        notify();
        await loadChatChannels();
        await loadChatMessages(cid);
      });
    });

    bodyEl.querySelectorAll('[data-sr-meet]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const rid = btn.getAttribute('data-sr-meet');
        closeModal();
        await joinMeetRoom(rid);
        appState.route = 'meet';
        notify();
      });
    });

    bodyEl.querySelectorAll('[data-sr-org-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = btn.getAttribute('data-sr-org-type');
        const id = btn.getAttribute('data-sr-org-id');
        closeModal();
        if (t === 'partner') {
          appState.route = 'partnerships';
          notify();
          openPartnerTimelineModal(id);
        } else {
          appState.route = 'calendar';
          notify();
          openTaskModal(id);
        }
      });
    });
  }

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel modal-lg" role="dialog" aria-modal="true">
        <div class="modal-header" style="padding:12px 16px;">
          <div class="flex items-center gap-2 w-full">
            ${icon('search', 16)}
            <input id="us-query-input" class="input" style="border:none;box-shadow:none;padding:4px 6px;font-size:14px;" value="${escapeHtml(currentQuery)}" placeholder="Search Drive files, Mail, Chat, Meet, Partners, Tasks..." autofocus />
          </div>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body" id="us-results-body" style="max-height:62vh;overflow-y:auto;">
          ${renderResultsBody()}
        </div>
      </div>
    </div>
  `;

  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));

  const qInput = document.getElementById('us-query-input');
  qInput?.focus();
  qInput?.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runQuery(e.target.value), 160);
  });

  if (currentQuery.trim()) runQuery(currentQuery);
}
