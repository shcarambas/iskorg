import { closeModal } from '../../components/modals.js';
import { icon } from '../../icons.js';
import {
  apiRequest,
  appState,
  escapeHtml,
  getCurrentUser,
  getDepartment,
  getMember,
  isOrgLeader,
  notify,
  renderAvatar,
  renderPresenceBadge,
  showToast
} from '../../state.js';
import { downloadDriveFileUrl } from '../drive/api.js';
import { createMeetRoom, joinMeetRoom } from '../meet/api.js';
import { createChatChannel, loadChatChannels, loadChatMessages, postChatMessage } from './api.js';
import { sendTypingIndicator } from './wsClient.js';

function getChannelDisplayName(channel, currentUserId) {
  if (!channel) return '';
  if (channel.kind === 'dm') {
    const otherId = (channel.memberIds || []).find((id) => id !== currentUserId);
    const other = getMember(otherId);
    return other ? other.name : channel.name;
  }
  if (channel.kind === 'group') {
    return channel.name;
  }
  return `#${channel.name}`;
}

function formatMessageBody(text) {
  const escaped = escapeHtml(text);
  const members = (appState.data?.members || []).filter((m) => !m.isOffboarded);
  let out = escaped;
  members.forEach((m) => {
    const first = m.name.split(' ')[0];
    const fullRe = new RegExp(`@${m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'gi');
    out = out.replace(fullRe, (match) => `<span class="mention-pill">${match}</span>`);
    const firstRe = new RegExp(`(^|\\s)@${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`, 'gi');
    out = out.replace(firstRe, (match, lead) => `${lead}<span class="mention-pill">@${escapeHtml(first)}</span>`);
  });
  return out;
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return '';
  }
}

function dismissTopPopovers() {
  if (appState.notifOpen || appState.launcherOpen) {
    appState.notifOpen = false;
    appState.launcherOpen = false;
    notify();
  }
}

function openDriveAttachModal() {
  dismissTopPopovers();
  apiRequest('GET', '/api/drive/items?view=flat').then((drive) => {
    const files = drive.files || [];
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-panel" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h3 class="text-base font-bold" style="margin:0;">Attach File from IskOrg Drive</h3>
            <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
          </div>
          <div class="modal-body flex-col gap-2" style="max-height:360px;overflow-y:auto;">
            ${files.length === 0 ? `<div class="text-sm text-muted">No accessible Drive files found.</div>` : files.map((f) => `
              <button class="btn w-full justify-between" data-pick-drive-file="${f.id}" data-pick-name="${escapeHtml(f.name)}">
                <span class="flex items-center gap-2 truncate">
                  ${icon(f.kind === 'doc' ? 'doc' : f.kind === 'sheet' ? 'sheet' : f.kind === 'slide' ? 'slide' : 'file', 15)}
                  <span class="truncate font-medium">${escapeHtml(f.name)}</span>
                </span>
                <span class="badge">${escapeHtml(f.kind)}</span>
              </button>
            `).join('')}
          </div>
          <div class="modal-footer">
            <button class="btn" data-close-modal>Cancel</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });
    document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
    document.querySelectorAll('[data-pick-drive-file]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.getAttribute('data-pick-drive-file');
        const fname = btn.getAttribute('data-pick-name');
        appState.chatPendingAttachments = appState.chatPendingAttachments || [];
        if (!appState.chatPendingAttachments.some((a) => a.id === fid)) {
          appState.chatPendingAttachments.push({ id: fid, name: fname });
        }
        closeModal();
        notify();
      });
    });
  }).catch((err) => showToast(err.message, 'error'));
}

function openNewDmModal() {
  dismissTopPopovers();
  const user = getCurrentUser();
  const peers = (appState.data?.members || []).filter((m) => !m.isOffboarded && m.id !== user.id);
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="text-base font-bold" style="margin:0;">Start Direct Message</h3>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body flex-col gap-2" style="max-height:360px;overflow-y:auto;">
          ${peers.map((m) => `
            <button class="btn w-full justify-between" data-start-dm="${m.id}">
              <span class="flex items-center gap-2">
                <span class="avatar" style="width:26px;height:26px;font-size:10px;">${escapeHtml(m.avatarInitials)}</span>
                <span class="text-sm font-semibold">${escapeHtml(m.name)}</span>
                <span class="text-xs text-muted">${escapeHtml(getDepartment(m.departmentId)?.shortName || '')}</span>
              </span>
              <span class="badge">Message</span>
            </button>
          `).join('')}
        </div>
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  document.querySelectorAll('[data-start-dm]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await createChatChannel({ kind: 'dm', targetMemberId: btn.getAttribute('data-start-dm') });
        closeModal();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openNewChannelModal() {
  dismissTopPopovers();
  const user = getCurrentUser();
  const activeMembers = (appState.data?.members || []).filter((m) => !m.isOffboarded && m.id !== user.id);
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="text-base font-bold" style="margin:0;">Create Group Channel</h3>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body flex-col gap-3">
          <div>
            <label class="text-xs font-semibold text-secondary">Channel Name</label>
            <input id="nc-name" class="input mt-1" placeholder="e.g., techbiz-core" />
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary">Department Scope</label>
            <select id="nc-dept" class="select mt-1">
              <option value="">Cross-Department</option>
              ${(appState.data?.departments || []).map((d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary">Members</label>
            <div class="card mt-1" style="padding:8px;max-height:160px;overflow-y:auto;">
              ${activeMembers.map((m) => `
                <label class="flex items-center gap-2 text-xs" style="padding:4px 2px;cursor:pointer;">
                  <input type="checkbox" class="nc-member" value="${m.id}" checked />
                  <span>${escapeHtml(m.name)} (${escapeHtml(getDepartment(m.departmentId)?.shortName || '')})</span>
                </label>
              `).join('')}
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" data-close-modal>Cancel</button>
          <button class="btn btn-primary" id="btn-nc-save">${icon('plus', 14)} Create Channel</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  document.getElementById('btn-nc-save')?.addEventListener('click', async () => {
    const name = document.getElementById('nc-name')?.value.trim();
    const departmentId = document.getElementById('nc-dept')?.value || '';
    const memberIds = Array.from(document.querySelectorAll('.nc-member:checked')).map((c) => c.value);
    if (!name) {
      showToast('Enter a channel name.', 'warning');
      return;
    }
    try {
      await createChatChannel({ kind: 'channel', name, departmentId, memberIds });
      closeModal();
      showToast(`Created #${name}.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function openNewGroupChatModal() {
  dismissTopPopovers();
  const user = getCurrentUser();
  const activeMembers = (appState.data?.members || []).filter((m) => !m.isOffboarded && m.id !== user.id);
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <div class="modal-header">
          <div class="flex items-center gap-2">
            ${icon('users', 16)}
            <h3 class="text-base font-bold" style="margin:0;">Create Private Group Chat</h3>
          </div>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body flex-col gap-3">
          <div class="text-xs text-muted">
            Only members you add here (plus you) can see or access this group chat.
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary" for="ngc-name">Group Chat Name</label>
            <input id="ngc-name" class="input mt-1" placeholder="e.g., UP Fair Core Team" maxlength="60" />
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary">Select Members</label>
            <div class="card mt-1" style="padding:8px;max-height:180px;overflow-y:auto;">
              ${activeMembers.map((m) => `
                <label class="flex items-center gap-2 text-xs" style="padding:4px 2px;cursor:pointer;">
                  <input type="checkbox" class="ngc-member" value="${m.id}" />
                  <span>${escapeHtml(m.name)} (${escapeHtml(getDepartment(m.departmentId)?.shortName || 'Exec')})</span>
                </label>
              `).join('')}
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" data-close-modal>Cancel</button>
          <button class="btn btn-primary" id="btn-ngc-save">${icon('plus', 14)} Create Group Chat</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  document.getElementById('btn-ngc-save')?.addEventListener('click', async () => {
    const name = document.getElementById('ngc-name')?.value.trim();
    const memberIds = Array.from(document.querySelectorAll('.ngc-member:checked')).map((c) => c.value);
    if (!name) {
      showToast('Enter a group chat name.', 'warning');
      return;
    }
    if (memberIds.length === 0) {
      showToast('Select at least 1 other member for the group chat.', 'warning');
      return;
    }
    try {
      const created = await createChatChannel({ kind: 'group', name, memberIds });
      closeModal();
      if (created && created.kind !== 'group') {
        showToast('Server needs a restart (Ctrl+C then ./start.sh or start.bat) to save private group chats.', 'warning');
      } else {
        showToast(`Created group chat "${name}".`);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function openChannelMembersModal(channelId) {
  dismissTopPopovers();
  const user = getCurrentUser();
  const channel = (appState.chatChannels || []).find((c) => c.id === channelId);
  if (!channel) return;

  const members = (channel.memberIds || []).map((id) => getMember(id)).filter(Boolean);
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <div class="modal-header">
          <div class="flex items-center gap-2" style="flex-wrap:wrap;">
            ${icon('users', 16)}
            <h3 class="text-base font-bold" style="margin:0;">${escapeHtml(getChannelDisplayName(channel, user.id))}</h3>
            <span class="badge badge-accent">Members (${members.length})</span>
          </div>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body flex-col gap-2" style="max-height:380px;overflow-y:auto;">
          ${members.length === 0 ? `<div class="text-sm text-muted">No members listed.</div>` : members.map((m) => {
            const dept = getDepartment(m.departmentId);
            const isCreator = m.id === channel.createdById;
            const isYou = m.id === user.id;
            return `
              <div class="flex items-center justify-between gap-2" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-hover);">
                <div class="flex items-center gap-2" style="min-width:0;">
                  ${renderAvatar(m)}
                  <div style="min-width:0;">
                    <div class="flex items-center gap-1" style="flex-wrap:wrap;">
                      <span class="text-sm font-semibold">${escapeHtml(m.name)}</span>
                      ${m.nickname ? `<span class="badge">"${escapeHtml(m.nickname)}"</span>` : ''}
                      ${isYou ? `<span class="badge badge-accent">You</span>` : ''}
                      ${isCreator ? `<span class="badge">Creator</span>` : ''}
                    </div>
                    <div class="text-xs text-muted truncate">${escapeHtml(m.roleTitle || '')}${dept ? ` · ${escapeHtml(dept.shortName)}` : ''}</div>
                  </div>
                </div>
                <div style="flex-shrink:0;">
                  ${renderPresenceBadge(m, true)}
                </div>
              </div>
            `;
          }).join('')}
        </div>
        <div class="modal-footer">
          <button class="btn btn-primary" data-close-modal>Close</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
}

export function renderChat() {
  const user = getCurrentUser();
  if (!appState.chatChannels && !appState.chatLoading) {
    setTimeout(async () => {
      await loadChatChannels();
      if (appState.activeChatChannelId) {
        await loadChatMessages(appState.activeChatChannelId);
      }
    }, 0);
    return `<div class="card card-body text-muted">Loading IskOrg Chat...</div>`;
  }

  const channels = (appState.chatChannels || []).filter((c) => c.kind === 'channel');
  const groups = (appState.chatChannels || []).filter((c) => c.kind === 'group');
  const dms = (appState.chatChannels || []).filter((c) => c.kind === 'dm');
  const activeChannel = (appState.chatChannels || []).find((c) => c.id === appState.activeChatChannelId) || (appState.chatChannels || [])[0];

  if (activeChannel && appState.chatMessagesChannelId !== activeChannel.id) {
    setTimeout(() => loadChatMessages(activeChannel.id), 0);
  }
  const messages = appState.chatMessages || [];
  const pending = appState.chatPendingAttachments || [];
  const typingUser = activeChannel ? appState.chatTypingByChannel?.[activeChannel.id] : null;
  const canCreateChannel = isOrgLeader(user) || user.role === 'dept_president';
  const allActivePeers = (appState.data?.members || []).filter((m) => !m.isOffboarded && m.id !== user.id);
  const activePeers = activeChannel && (activeChannel.kind === 'group' || activeChannel.kind === 'dm')
    ? allActivePeers.filter((m) => (activeChannel.memberIds || []).includes(m.id))
    : allActivePeers;

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-xl font-bold" style="margin:0;">IskOrg Chat</h1>
          <span class="badge badge-accent">Real-Time Messaging</span>
        </div>
        <div class="text-xs text-muted mt-1">Department channels, private group chats, direct messages, @mentions, and Drive file sharing</div>
      </div>
      <div class="flex items-center gap-2" style="flex-wrap:wrap;">
        <button class="btn btn-sm" id="btn-chat-new-dm">${icon('plus', 14)} New DM</button>
        <button class="btn btn-sm" id="btn-chat-new-group">${icon('users', 14)} New Group Chat</button>
        ${canCreateChannel ? `<button class="btn btn-primary btn-sm" id="btn-chat-new-channel">${icon('plus', 14)} New Channel</button>` : ''}
      </div>
    </div>

    <div class="chat-shell">
      <div class="card card-body chat-rail">
        <div class="text-xs font-semibold text-muted mb-1" style="text-transform:uppercase;">Channels</div>
        ${channels.map((ch) => `
          <button class="nav-item ${activeChannel?.id === ch.id ? 'active' : ''}" data-chat-channel="${ch.id}">
            <span class="font-bold text-xs">#</span>
            <span class="truncate">${escapeHtml(ch.name)}</span>
            ${ch.unreadCount > 0 ? `<span class="nav-badge" style="background:var(--accent);color:#fff;">${ch.unreadCount}</span>` : ''}
          </button>
        `).join('')}

        <div class="text-xs font-semibold text-muted mt-3 mb-1" style="text-transform:uppercase;">Group Chats</div>
        ${groups.length === 0 ? `<div class="text-xs text-muted" style="padding:4px 8px;">No group chats yet</div>` : groups.map((ch) => `
          <button class="nav-item ${activeChannel?.id === ch.id ? 'active' : ''}" data-chat-channel="${ch.id}">
            ${icon('users', 14)}
            <span class="truncate">${escapeHtml(ch.name)}</span>
            ${ch.unreadCount > 0 ? `<span class="nav-badge" style="background:var(--accent);color:#fff;">${ch.unreadCount}</span>` : ''}
          </button>
        `).join('')}

        <div class="text-xs font-semibold text-muted mt-3 mb-1" style="text-transform:uppercase;">Direct Messages</div>
        ${dms.length === 0 ? `<div class="text-xs text-muted" style="padding:4px 8px;">No DMs yet</div>` : dms.map((ch) => `
          <button class="nav-item ${activeChannel?.id === ch.id ? 'active' : ''}" data-chat-channel="${ch.id}">
            ${icon('user', 14)}
            <span class="truncate">${escapeHtml(getChannelDisplayName(ch, user.id))}</span>
            ${ch.unreadCount > 0 ? `<span class="nav-badge" style="background:var(--accent);color:#fff;">${ch.unreadCount}</span>` : ''}
          </button>
        `).join('')}
      </div>

      <div class="card chat-main">
        ${activeChannel ? `
          <div class="card-header">
            <div>
              <div class="flex items-center gap-2" style="flex-wrap:wrap;">
                <h3 class="text-base font-bold" style="margin:0;">${escapeHtml(getChannelDisplayName(activeChannel, user.id))}</h3>
                ${activeChannel.kind === 'group' ? `<span class="badge badge-accent">${icon('lock', 11)} Private Group</span>` : ''}
                ${activeChannel.departmentId ? `<span class="badge">${escapeHtml(getDepartment(activeChannel.departmentId)?.shortName || '')}</span>` : ''}
              </div>
              <div class="text-xs text-muted mt-1">
                ${activeChannel.kind === 'group'
                  ? `${(activeChannel.memberIds || []).length} members: ${escapeHtml((activeChannel.memberIds || []).map((id) => getMember(id)?.name).filter(Boolean).join(', '))}`
                  : `${(activeChannel.memberIds || []).length} members`}
              </div>
            </div>
            <div class="flex items-center gap-2" style="flex-shrink:0;">
              ${(activeChannel.kind === 'group' || activeChannel.kind === 'channel') ? `
                <button class="btn btn-sm" id="btn-chat-view-members" data-channel-id="${activeChannel.id}">
                  ${icon('users', 14)} Members (${(activeChannel.memberIds || []).length})
                </button>
              ` : ''}
              <button class="btn btn-soft btn-sm" id="btn-chat-start-meet" data-channel-id="${activeChannel.id}">${icon('meet', 14)} Start Meet</button>
            </div>
          </div>

          <div class="chat-messages" id="chat-messages-scroll">
            ${messages.length === 0 ? `<div class="text-sm text-muted" style="text-align:center;padding:36px 12px;">No messages yet. Start the conversation below!</div>` : messages.map((m) => `
              <div class="chat-msg">
                <span class="avatar">${escapeHtml(m.senderInitials || '?')}</span>
                <div style="flex:1;min-width:0;">
                  <div class="flex items-center gap-2">
                    <span class="text-sm font-bold">${escapeHtml(m.senderName)}</span>
                    <span class="text-xs text-muted">${escapeHtml(m.senderRoleTitle || '')}</span>
                    <span class="text-xs text-faint tabular">${formatTime(m.createdAt)}</span>
                  </div>
                  ${m.body ? `<div class="text-sm mt-1" style="white-space:pre-wrap;word-break:break-word;">${formatMessageBody(m.body)}</div>` : ''}
                  ${m.meetRoomId ? `
                    <div class="mt-2">
                      <button class="btn btn-soft btn-sm" data-chat-join-meet="${escapeHtml(m.meetRoomId)}">
                        ${icon('meet', 13)} Join Video Meeting
                      </button>
                    </div>
                  ` : ''}
                  ${(m.attachments || []).length > 0 ? `
                    <div class="flex gap-2 mt-2" style="flex-wrap:wrap;max-width:100%;">
                      ${m.attachments.map((att) => `
                        <div class="flex items-center gap-1" style="flex-wrap:wrap;max-width:100%;">
                          <a class="btn btn-sm chat-att-pill" href="${att.canView ? downloadDriveFileUrl(att.id) : '#'}" style="background:var(--bg-hover);">
                            ${icon(att.kind === 'doc' ? 'doc' : att.kind === 'sheet' ? 'sheet' : att.kind === 'slide' ? 'slide' : 'file', 13)}
                            <span>${escapeHtml(att.name)}</span>
                            ${icon('download', 12)}
                          </a>
                          ${att.canView && ['doc', 'sheet', 'slide'].includes(att.kind) ? `<button class="btn btn-soft btn-sm" data-chat-open-kind="${att.kind}" data-chat-open-id="${att.id}">Open</button>` : ''}
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}
                </div>
              </div>
            `).join('')}
          </div>

          <div class="chat-composer-wrap">
            ${typingUser ? `<div class="text-xs text-muted mb-1">${escapeHtml(typingUser)} is typing...</div>` : ''}
            ${pending.length > 0 ? `
              <div class="flex gap-2 mb-2" style="flex-wrap:wrap;">
                ${pending.map((att) => `
                  <span class="badge badge-accent">
                    ${icon('file', 12)} ${escapeHtml(att.name)}
                    <button type="button" data-remove-att="${att.id}" style="background:none;border:none;cursor:pointer;padding:0;color:inherit;">×</button>
                  </span>
                `).join('')}
              </div>
            ` : ''}

            <div class="chat-composer-row">
              <button class="btn btn-sm" id="btn-chat-attach" title="Share file from Drive">${icon('drive', 14)} Drive</button>
              <select id="chat-mention-picker" class="select" style="width:145px;">
                <option value="">@ Mention...</option>
                ${activePeers.map((m) => `<option value="${escapeHtml(m.name)}">@${escapeHtml(m.name)}</option>`).join('')}
              </select>
              <input id="chat-input" class="input" value="${escapeHtml(appState.chatDraft || '')}" placeholder="Message ${escapeHtml(getChannelDisplayName(activeChannel, user.id))} (use @Name to mention)..." />
              <button class="btn btn-primary btn-sm" id="btn-chat-send">${icon('send', 14)} Send</button>
            </div>
          </div>
        ` : `<div class="card-body text-muted">Select a channel to start chatting.</div>`}
      </div>
    </div>
  `;
}

export function bindChatEvents() {
  const scrollBox = document.getElementById('chat-messages-scroll');
  if (scrollBox) scrollBox.scrollTop = scrollBox.scrollHeight;

  document.querySelectorAll('[data-chat-channel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = btn.getAttribute('data-chat-channel');
      appState.activeChatChannelId = cid;
      loadChatMessages(cid);
    });
  });

  document.getElementById('btn-chat-new-dm')?.addEventListener('click', openNewDmModal);
  document.getElementById('btn-chat-new-group')?.addEventListener('click', openNewGroupChatModal);
  document.getElementById('btn-chat-new-channel')?.addEventListener('click', openNewChannelModal);
  document.getElementById('btn-chat-view-members')?.addEventListener('click', (e) => {
    openChannelMembersModal(e.currentTarget.getAttribute('data-channel-id'));
  });
  document.getElementById('btn-chat-attach')?.addEventListener('click', openDriveAttachModal);

  document.getElementById('btn-chat-start-meet')?.addEventListener('click', async (e) => {
    const channelId = e.currentTarget.getAttribute('data-channel-id');
    try {
      await createMeetRoom({ channelId });
      appState.route = 'meet';
      notify();
      showToast('Meeting started and invite posted to channel.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.querySelectorAll('[data-chat-join-meet]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rid = btn.getAttribute('data-chat-join-meet');
      try {
        await joinMeetRoom(rid);
        appState.route = 'meet';
        notify();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-chat-open-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-chat-open-kind');
      const id = btn.getAttribute('data-chat-open-id');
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

  document.querySelectorAll('[data-remove-att]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-remove-att');
      appState.chatPendingAttachments = (appState.chatPendingAttachments || []).filter((a) => a.id !== id);
      notify();
    });
  });

  document.getElementById('chat-mention-picker')?.addEventListener('change', (e) => {
    const name = e.target.value;
    if (!name) return;
    const input = document.getElementById('chat-input');
    const prefix = input.value && !input.value.endsWith(' ') ? ' ' : '';
    input.value = `${input.value}${prefix}@${name} `;
    appState.chatDraft = input.value;
    e.target.value = '';
    input.focus();
  });

  const inputEl = document.getElementById('chat-input');
  inputEl?.addEventListener('input', (e) => {
    appState.chatDraft = e.target.value;
    if (appState.activeChatChannelId) {
      sendTypingIndicator(appState.activeChatChannelId);
    }
  });

  async function submitMessage() {
    const channelId = appState.activeChatChannelId;
    const text = (document.getElementById('chat-input')?.value || '').trim();
    const attachmentFileIds = (appState.chatPendingAttachments || []).map((a) => a.id);
    if (!channelId || (!text && attachmentFileIds.length === 0)) return;

    try {
      appState.chatDraft = '';
      appState.chatPendingAttachments = [];
      const created = await postChatMessage({ channelId, body: text, attachmentFileIds });
      const exists = (appState.chatMessages || []).some((m) => m.id === created.id);
      if (!exists) {
        appState.chatMessages = [...(appState.chatMessages || []), created];
      }
      await loadChatChannels();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  document.getElementById('btn-chat-send')?.addEventListener('click', submitMessage);
  inputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitMessage();
    }
  });
}
