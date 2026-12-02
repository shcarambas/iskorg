import { icon } from '../../icons.js';
import { appState, escapeHtml, getCurrentUser, notify, showToast } from '../../state.js';
import { downloadDriveFileUrl } from '../drive/api.js';
import {
  deleteMailForever,
  loadMailDetail,
  loadMailFolder,
  updateMailState
} from './api.js';
import { openComposeMailModal } from './composeModal.js';

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return '';
  }
}

export function renderMail() {
  if (!appState.mailList && !appState.mailLoading) {
    setTimeout(() => loadMailFolder(appState.mailFolder || 'inbox'), 0);
    return `<div class="card card-body text-muted">Loading IskOrg Mail...</div>`;
  }

  const user = getCurrentUser();
  const folder = appState.mailFolder || 'inbox';
  const counts = appState.mailCounts || {};
  const list = appState.mailList || [];
  const detail = appState.activeMailDetail;
  const activeMail = detail?.message;
  const thread = detail?.thread || [];

  const folders = [
    { id: 'inbox', label: 'Inbox', badge: counts.inboxUnread || 0 },
    { id: 'sent', label: 'Sent', badge: counts.sentTotal || 0 },
    { id: 'drafts', label: 'Drafts', badge: counts.draftsTotal || 0 },
    { id: 'trash', label: 'Trash', badge: counts.trashTotal || 0 }
  ];

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-xl font-bold" style="margin:0;">IskOrg Mail</h1>
          <span class="badge badge-accent">${escapeHtml(user.email)}</span>
        </div>
        <div class="text-xs text-muted mt-1">Org &amp; external messaging with threads, Drive attachments, and unread tracking</div>
      </div>
      <div class="flex items-center gap-2">
        <input id="mail-search-input" class="input" style="width:220px;" value="${escapeHtml(appState.mailSearch)}" placeholder="Search subject, sender, body..." />
        <button class="btn btn-primary btn-sm" id="btn-mail-compose">${icon('plus', 14)} Compose</button>
      </div>
    </div>

    <div class="mail-shell">
      <div class="card card-body mail-rail">
        <div class="text-xs font-semibold text-muted mb-1" style="text-transform:uppercase;">Folders</div>
        ${folders.map((f) => `
          <button class="nav-item ${folder === f.id ? 'active' : ''}" data-mail-folder="${f.id}">
            ${icon(f.id === 'trash' ? 'trash' : f.id === 'sent' ? 'send' : f.id === 'drafts' ? 'edit' : 'mail', 15)}
            <span>${f.label}</span>
            ${f.badge > 0 ? `<span class="nav-badge" style="${f.id === 'inbox' ? 'background:var(--accent);color:#fff;' : ''}">${f.badge}</span>` : ''}
          </button>
        `).join('')}
      </div>

      <div class="card mail-list-card">
        <div class="card-header" style="padding:12px 14px;">
          <span class="text-sm font-bold" style="text-transform:capitalize;">${escapeHtml(folder)} (${list.length})</span>
        </div>
        <div class="mail-list-scroll">
          ${list.length === 0 ? `<div class="text-sm text-muted" style="padding:32px 16px;text-align:center;">No messages in ${escapeHtml(folder)}.</div>` : list.map((m) => {
            const isSelected = activeMail?.id === m.id;
            const peerNames = folder === 'sent' || folder === 'drafts'
              ? `To: ${(m.toList || []).map((t) => t.name).join(', ') || '(No recipient)'}`
              : m.fromName;
            return `
              <div class="mail-row ${isSelected ? 'selected' : ''} ${!m.read ? 'unread' : ''}" data-open-mail="${m.id}">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs ${!m.read ? 'font-bold' : 'font-medium'} truncate">
                    ${!m.read ? '<span class="unread-dot"></span>' : ''}${escapeHtml(peerNames)}
                  </span>
                  <span class="text-xs text-faint tabular" style="flex-shrink:0;">${formatDate(m.updatedAt)}</span>
                </div>
                <div class="text-sm ${!m.read ? 'font-bold' : 'font-semibold'} truncate mt-1">${escapeHtml(m.subject)}</div>
                <div class="flex items-center justify-between gap-2 mt-1">
                  <span class="text-xs text-muted truncate">${escapeHtml(m.snippet)}</span>
                  ${(m.attachments || []).length > 0 ? `<span class="badge" style="font-size:10px;">${icon('file', 10)} ${m.attachments.length}</span>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card mail-reader-card">
        ${activeMail ? `
          <div class="card-header" style="flex-wrap:wrap;gap:8px;">
            <div style="min-width:0;">
              <h3 class="text-base font-bold" style="margin:0;">${escapeHtml(activeMail.subject)}</h3>
              <div class="text-xs text-muted mt-1">
                From <strong>${escapeHtml(activeMail.fromName)}</strong> (${escapeHtml(activeMail.fromEmail)})
                · To: ${(activeMail.toList || []).map((t) => `${escapeHtml(t.name)}${t.external ? ' <span class="badge">External</span>' : ''}`).join(', ') || 'None'}
                ${(activeMail.ccList || []).length > 0 ? ` · CC: ${activeMail.ccList.map((c) => `${escapeHtml(c.name)}${c.external ? ' <span class="badge">External</span>' : ''}`).join(', ')}` : ''}
              </div>
            </div>

            <div class="flex items-center gap-1" style="flex-wrap:wrap;">
              ${activeMail.isDraft ? `
                <button class="btn btn-primary btn-sm" id="btn-mail-edit-draft">${icon('edit', 13)} Edit Draft</button>
              ` : `
                <button class="btn btn-sm" id="btn-mail-reply">Reply</button>
                <button class="btn btn-sm" id="btn-mail-forward">Forward</button>
                <button class="btn btn-sm" id="btn-mail-toggle-read">${activeMail.read ? 'Mark Unread' : 'Mark Read'}</button>
              `}
              ${folder === 'trash' ? `
                <button class="btn btn-sm" id="btn-mail-restore">Restore</button>
                <button class="btn btn-danger-soft btn-sm" id="btn-mail-purge">Delete Forever</button>
              ` : `
                <button class="btn btn-ghost btn-icon btn-sm" id="btn-mail-trash" title="Move to Trash">${icon('trash', 14)}</button>
              `}
            </div>
          </div>

          <div class="mail-reader-body">
            <div class="text-sm" style="white-space:pre-wrap;line-height:1.6;">${escapeHtml(activeMail.body)}</div>

            ${(activeMail.attachments || []).length > 0 ? `
              <div class="mt-4" style="padding-top:12px;border-top:1px solid var(--border);">
                <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Drive Attachments</div>
                <div class="flex gap-2" style="flex-wrap:wrap;max-width:100%;">
                  ${activeMail.attachments.map((att) => `
                    <div class="flex items-center gap-1" style="flex-wrap:wrap;max-width:100%;">
                      <a class="btn btn-sm chat-att-pill" href="${att.canView ? downloadDriveFileUrl(att.id) : '#'}" style="background:var(--bg-hover);">
                        ${icon(att.kind === 'doc' ? 'doc' : att.kind === 'sheet' ? 'sheet' : att.kind === 'slide' ? 'slide' : 'file', 13)}
                        <span>${escapeHtml(att.name)}</span>
                        ${icon('download', 12)}
                      </a>
                      ${att.canView && att.kind === 'doc' ? `<button class="btn btn-soft btn-sm" data-mail-open-kind="doc" data-mail-open-id="${att.id}">Open in Docs</button>` : ''}
                      ${att.canView && att.kind === 'sheet' ? `<button class="btn btn-soft btn-sm" data-mail-open-kind="sheet" data-mail-open-id="${att.id}">Open in Sheets</button>` : ''}
                      ${att.canView && att.kind === 'slide' ? `<button class="btn btn-soft btn-sm" data-mail-open-kind="slide" data-mail-open-id="${att.id}">Open in Slides</button>` : ''}
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            ${thread.length > 1 ? `
              <div class="mt-6" style="padding-top:14px;border-top:1px solid var(--border);">
                <div class="text-xs font-semibold text-muted mb-2" style="text-transform:uppercase;">Thread History (${thread.length})</div>
                <div class="flex-col gap-2">
                  ${thread.map((tm) => `
                    <div class="card" style="padding:10px 12px;background:${tm.id === activeMail.id ? 'var(--accent-soft)' : 'var(--bg-hover)'};">
                      <div class="flex items-center justify-between text-xs">
                        <strong>${escapeHtml(tm.fromName)}</strong>
                        <span class="text-muted tabular">${formatDate(tm.createdAt)}</span>
                      </div>
                      <div class="text-xs text-secondary mt-1" style="white-space:pre-wrap;">${escapeHtml(tm.body)}</div>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>
        ` : `<div class="card-body text-muted" style="text-align:center;padding:64px 24px;">Select an email to read, or click <strong>Compose</strong> to message UP Diliman teammates.</div>`}
      </div>
    </div>
  `;
}

export function bindMailEvents() {
  const activeMail = appState.activeMailDetail?.message;
  const user = getCurrentUser();

  document.getElementById('btn-mail-compose')?.addEventListener('click', () => openComposeMailModal());

  document.querySelectorAll('[data-mail-folder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.activeMailId = null;
      appState.activeMailDetail = null;
      loadMailFolder(btn.getAttribute('data-mail-folder'));
    });
  });

  document.getElementById('mail-search-input')?.addEventListener('input', (e) => {
    appState.mailSearch = e.target.value;
    loadMailFolder(appState.mailFolder).then(() => {
      const el = document.getElementById('mail-search-input');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  });

  document.querySelectorAll('[data-open-mail]').forEach((row) => {
    row.addEventListener('click', () => loadMailDetail(row.getAttribute('data-open-mail')));
  });

  document.getElementById('btn-mail-edit-draft')?.addEventListener('click', () => {
    if (!activeMail) return;
    openComposeMailModal({
      modeTitle: 'Edit Draft',
      draftId: activeMail.id,
      toIds: activeMail.toIds,
      ccIds: activeMail.ccIds,
      externalTo: activeMail.externalTo || [],
      externalCc: activeMail.externalCc || [],
      subject: activeMail.subject === '(No Subject)' ? '' : activeMail.subject,
      body: activeMail.body,
      attachments: activeMail.attachments
    });
  });

  document.getElementById('btn-mail-reply')?.addEventListener('click', () => {
    if (!activeMail) return;
    const replyTarget = activeMail.fromId === user.id ? activeMail.toIds : [activeMail.fromId];
    const subj = activeMail.subject.startsWith('Re:') ? activeMail.subject : `Re: ${activeMail.subject}`;
    openComposeMailModal({
      modeTitle: 'Reply',
      toIds: replyTarget,
      externalTo: activeMail.fromId === user.id ? (activeMail.externalTo || []) : [],
      subject: subj,
      inReplyToId: activeMail.id,
      body: `\n\n--- On ${formatDate(activeMail.createdAt)}, ${activeMail.fromName} wrote: ---\n${activeMail.body}`
    });
  });

  document.getElementById('btn-mail-forward')?.addEventListener('click', () => {
    if (!activeMail) return;
    const subj = activeMail.subject.startsWith('Fwd:') ? activeMail.subject : `Fwd: ${activeMail.subject}`;
    openComposeMailModal({
      modeTitle: 'Forward Mail',
      subject: subj,
      attachments: activeMail.attachments,
      body: `\n\n---------- Forwarded message ---------\nFrom: ${activeMail.fromName} (${activeMail.fromEmail})\nSubject: ${activeMail.subject}\n\n${activeMail.body}`
    });
  });

  document.getElementById('btn-mail-toggle-read')?.addEventListener('click', async () => {
    if (!activeMail) return;
    await updateMailState(activeMail.id, { read: !activeMail.read });
    activeMail.read = !activeMail.read;
    notify();
  });

  document.getElementById('btn-mail-trash')?.addEventListener('click', async () => {
    if (!activeMail) return;
    await updateMailState(activeMail.id, { folder: 'trash' });
    showToast('Moved mail to Trash.');
  });

  document.getElementById('btn-mail-restore')?.addEventListener('click', async () => {
    if (!activeMail) return;
    const dest = activeMail.isDraft ? 'drafts' : activeMail.fromId === user.id ? 'sent' : 'inbox';
    await updateMailState(activeMail.id, { folder: dest });
    showToast(`Restored mail to ${dest}.`);
  });

  document.getElementById('btn-mail-purge')?.addEventListener('click', async () => {
    if (!activeMail) return;
    await deleteMailForever(activeMail.id);
    showToast('Deleted permanently.');
  });

  document.querySelectorAll('[data-mail-open-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-mail-open-kind');
      const id = btn.getAttribute('data-mail-open-id');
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
      }
      notify();
    });
  });
}
