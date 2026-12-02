import { closeModal } from '../../components/modals.js';
import { icon } from '../../icons.js';
import { appState, escapeHtml, getCurrentUser, getDepartment, isOrgLeader, notify, showToast } from '../../state.js';
import { createMeetRoom, endMeetRoom, joinMeetRoom, loadMeetRooms, sendMeetChat } from './api.js';
import {
  mountMeetStage,
  toggleMeetCamera,
  toggleMeetMic,
  toggleMeetScreenShare,
  unmountMeetStage
} from './jitsiEmbed.js';

function openNewMeetModal() {
  if (appState.notifOpen || appState.launcherOpen) {
    appState.notifOpen = false;
    appState.launcherOpen = false;
    notify();
  }
  const user = getCurrentUser();
  const activeMembers = (appState.data?.members || []).filter((m) => !m.isOffboarded && m.id !== user.id);
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="text-base font-bold" style="margin:0;">Start New IskOrg Meeting</h3>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body flex-col gap-3">
          <div>
            <label class="text-xs font-semibold text-secondary" for="nm-title">Meeting Title</label>
            <input id="nm-title" class="input mt-1" placeholder="e.g., Finance & Operations Budget Alignment" autofocus />
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary">Invite UP Diliman Teammates</label>
            <div class="card mt-1" style="padding:8px;max-height:160px;overflow-y:auto;">
              ${activeMembers.map((m) => `
                <label class="flex items-center gap-2 text-xs" style="padding:4px 2px;cursor:pointer;">
                  <input type="checkbox" class="nm-invite" value="${m.id}" />
                  <span class="font-medium">${escapeHtml(m.name)}</span>
                  <span class="text-muted">(${escapeHtml(getDepartment(m.departmentId)?.shortName || '')})</span>
                </label>
              `).join('')}
            </div>
          </div>
          <label class="flex items-center gap-2 text-xs" style="cursor:pointer;">
            <input type="checkbox" id="nm-org-open" />
            <span>Open to all active UP Diliman members with the shareable link</span>
          </label>
        </div>
        <div class="modal-footer">
          <button class="btn" data-close-modal>Cancel</button>
          <button class="btn btn-primary" id="btn-nm-start">${icon('meet', 14)} Start Meeting</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  document.getElementById('btn-nm-start')?.addEventListener('click', async () => {
    const title = document.getElementById('nm-title')?.value.trim();
    const invitedIds = Array.from(document.querySelectorAll('.nm-invite:checked')).map((c) => c.value);
    const orgOpen = !!document.getElementById('nm-org-open')?.checked;
    try {
      const room = await createMeetRoom({ title, invitedIds, orgOpen });
      closeModal();
      showToast(`Started meeting "${room.title}" (${room.code}).`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function shareUrlFor(room) {
  const origin = window.location.origin;
  return `${origin}/?meet=${encodeURIComponent(room.code)}`;
}

export function renderMeet() {
  if (!appState.meetRooms && !appState.meetLoading) {
    setTimeout(() => loadMeetRooms(), 0);
    return `<div class="card card-body text-muted">Loading IskOrg Meet...</div>`;
  }

  const user = getCurrentUser();
  const rooms = appState.meetRooms || [];
  const activeRoom =
    (appState.activeMeetRoom && rooms.some((r) => r.id === appState.activeMeetRoom.id) ? appState.activeMeetRoom : null) ||
    rooms.find((r) => r.id === appState.activeMeetId) ||
    rooms[0] ||
    null;

  const isHostOrExecom = activeRoom && (activeRoom.hostId === user.id || isOrgLeader(user));
  const inCall = activeRoom && appState.meetInCall && activeRoom.status === 'active';

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-xl font-bold" style="margin:0;">IskOrg Meet</h1>
          <span class="badge badge-accent">Jitsi Video &amp; Live Sync</span>
        </div>
        <div class="text-xs text-muted mt-1">Video meetings, screen sharing, mute/camera controls, in-call chat, and shareable links</div>
      </div>
      <div class="flex items-center gap-2" style="flex-wrap:wrap;">
        <input id="meet-join-code" class="input" style="width:170px;" placeholder="Enter meet code..." />
        <button class="btn btn-sm" id="btn-meet-join-code">Join Code</button>
        <button class="btn btn-primary btn-sm" id="btn-meet-new">${icon('meet', 14)} New Meeting</button>
      </div>
    </div>

    <div class="meet-shell">
      <div class="card card-body meet-rail">
        <div class="text-xs font-semibold text-muted mb-1" style="text-transform:uppercase;">Meeting Rooms (${rooms.length})</div>
        ${rooms.length === 0 ? `<div class="text-xs text-muted">No active or invited meetings yet.</div>` : rooms.map((r) => `
          <button class="nav-item ${activeRoom?.id === r.id ? 'active' : ''}" data-select-meet="${r.id}" style="flex-direction:column;align-items:flex-start;gap:2px;">
            <span class="flex items-center justify-between w-full gap-2">
              <span class="truncate font-semibold text-xs">${escapeHtml(r.title)}</span>
              <span class="badge ${r.status === 'active' ? 'badge-success' : ''}" style="font-size:10px;">${escapeHtml(r.status)}</span>
            </span>
            <span class="text-xs text-muted" style="font-size:10.5px;">Code: ${escapeHtml(r.code)} · ${(r.participants || []).length} joined</span>
          </button>
        `).join('')}
      </div>

      <div class="card meet-main-card">
        ${activeRoom ? `
          <div class="card-header" style="flex-wrap:wrap;gap:10px;">
            <div style="min-width:0;">
              <div class="flex items-center gap-2" style="flex-wrap:wrap;">
                <h2 class="text-base font-bold" style="margin:0;">${escapeHtml(activeRoom.title)}</h2>
                <span class="badge ${activeRoom.status === 'active' ? 'badge-success' : 'badge-danger'}">${escapeHtml(activeRoom.status)}</span>
                <span class="badge mono">${escapeHtml(activeRoom.code)}</span>
              </div>
              <div class="text-xs text-muted mt-1">
                Host: ${escapeHtml(activeRoom.hostName)} · Link: <code class="text-xs">${escapeHtml(shareUrlFor(activeRoom))}</code>
              </div>
            </div>

            <div class="flex items-center gap-2" style="flex-wrap:wrap;">
              <button class="btn btn-sm" id="btn-meet-copy-link" data-meet-link="${escapeHtml(shareUrlFor(activeRoom))}">
                ${icon('share', 13)} Copy Invite Link
              </button>
              ${activeRoom.status === 'active' ? `
                <button class="btn btn-sm" id="btn-meet-toggle-jitsi">
                  ${appState.meetUseJitsiIframe ? 'Use Local Stage' : 'Load Jitsi Embed'}
                </button>
              ` : ''}
              ${activeRoom.status === 'active' && !inCall ? `
                <button class="btn btn-primary btn-sm" id="btn-meet-enter-call" data-room-id="${activeRoom.id}">${icon('meet', 14)} Join Call</button>
              ` : ''}
              ${isHostOrExecom && activeRoom.status === 'active' ? `
                <button class="btn btn-danger-soft btn-sm" id="btn-meet-end" data-room-id="${activeRoom.id}">End Meeting</button>
              ` : ''}
            </div>
          </div>

          <div class="meet-body-grid">
            <div class="meet-stage-col">
              ${inCall ? `
                <div id="meet-jitsi-stage"></div>
                <div class="meet-controls-bar">
                  <button class="btn btn-sm ${appState.meetMuted ? 'btn-danger-soft' : 'btn-soft'}" id="btn-meet-mic">
                    ${appState.meetMuted ? 'Unmute Mic' : 'Mute Mic'}
                  </button>
                  <button class="btn btn-sm ${appState.meetCameraOn ? 'btn-soft' : ''}" id="btn-meet-cam">
                    ${appState.meetCameraOn ? 'Turn Camera Off' : 'Turn Camera On'}
                  </button>
                  <button class="btn btn-sm ${appState.meetScreenSharing ? 'btn-primary' : ''}" id="btn-meet-screen">
                    ${appState.meetScreenSharing ? 'Stop Screen Share' : 'Share Screen'}
                  </button>
                  <button class="btn btn-danger btn-sm" id="btn-meet-leave">Leave Call</button>
                </div>
              ` : `
                <div class="card-body" style="text-align:center;padding:48px 20px;">
                  <div style="width:54px;height:54px;margin:0 auto 12px;border-radius:14px;background:var(--accent-soft);color:var(--accent);border:1px solid var(--accent-border);display:flex;align-items:center;justify-content:center;">
                    ${icon('meet', 24)}
                  </div>
                  <h3 class="text-base font-bold" style="margin:0 0 6px;">${activeRoom.status === 'active' ? 'Ready to join the call?' : 'This meeting has ended'}</h3>
                  <p class="text-xs text-muted" style="max-width:420px;margin:0 auto 16px;">
                    ${activeRoom.status === 'active'
                      ? 'Join to activate audio/camera controls, screen sharing, Jitsi video embed, and live in-call chat.'
                      : 'You can still review the in-call chat log on the right.'}
                  </p>
                  ${activeRoom.status === 'active' ? `<button class="btn btn-primary" id="btn-meet-enter-call-hero" data-room-id="${activeRoom.id}">${icon('meet', 14)} Join Meeting Now</button>` : ''}
                </div>
              `}
            </div>

            <div class="meet-chat-col">
              <div class="card-header" style="padding:10px 12px;">
                <span class="text-xs font-bold" style="text-transform:uppercase;color:var(--text-muted);">In-Call Chat</span>
                <span class="badge">${(activeRoom.messages || []).length}</span>
              </div>
              <div class="meet-chat-messages" id="meet-chat-scroll">
                ${(activeRoom.messages || []).map((m) => `
                  <div class="text-xs" style="padding:6px 8px;border-radius:8px;background:var(--bg-hover);">
                    <div class="font-bold">${escapeHtml(m.senderName)}</div>
                    <div class="text-secondary mt-1">${escapeHtml(m.body)}</div>
                  </div>
                `).join('')}
              </div>
              <div class="meet-chat-input-row">
                <input id="meet-chat-input" class="input" placeholder="Send in-call message..." ${activeRoom.status === 'ended' ? 'disabled' : ''} />
                <button class="btn btn-primary btn-sm" id="btn-meet-chat-send" ${activeRoom.status === 'ended' ? 'disabled' : ''}>${icon('send', 13)}</button>
              </div>
            </div>
          </div>
        ` : `<div class="card-body text-muted">Create or join a meeting to begin.</div>`}
      </div>
    </div>
  `;
}

export function bindMeetEvents() {
  const rooms = appState.meetRooms || [];
  const activeRoom =
    (appState.activeMeetRoom && rooms.some((r) => r.id === appState.activeMeetRoom.id) ? appState.activeMeetRoom : null) ||
    rooms.find((r) => r.id === appState.activeMeetId) ||
    rooms[0] ||
    null;

  const scrollEl = document.getElementById('meet-chat-scroll');
  if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;

  if (activeRoom && appState.meetInCall && activeRoom.status === 'active') {
    mountMeetStage(activeRoom);
  }

  document.getElementById('btn-meet-new')?.addEventListener('click', openNewMeetModal);

  document.getElementById('btn-meet-join-code')?.addEventListener('click', async () => {
    const code = document.getElementById('meet-join-code')?.value.trim();
    if (!code) return;
    try {
      const room = await joinMeetRoom(code);
      showToast(`Joined "${room.title}".`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.querySelectorAll('[data-select-meet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      unmountMeetStage();
      appState.activeMeetId = btn.getAttribute('data-select-meet');
      appState.activeMeetRoom = rooms.find((r) => r.id === appState.activeMeetId) || null;
      appState.meetInCall = false;
      notify();
    });
  });

  const enterCallHandler = async (btn) => {
    try {
      await joinMeetRoom(btn.getAttribute('data-room-id'));
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
  document.getElementById('btn-meet-enter-call')?.addEventListener('click', (e) => enterCallHandler(e.currentTarget));
  document.getElementById('btn-meet-enter-call-hero')?.addEventListener('click', (e) => enterCallHandler(e.currentTarget));

  document.getElementById('btn-meet-copy-link')?.addEventListener('click', async (e) => {
    const link = e.currentTarget.getAttribute('data-meet-link');
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(link);
    } catch (_) {}
    showToast(`Copied meeting link: ${link}`);
  });

  document.getElementById('btn-meet-toggle-jitsi')?.addEventListener('click', () => {
    appState.meetUseJitsiIframe = !appState.meetUseJitsiIframe;
    notify();
  });

  document.getElementById('btn-meet-mic')?.addEventListener('click', () => {
    toggleMeetMic();
    notify();
  });
  document.getElementById('btn-meet-cam')?.addEventListener('click', async () => {
    await toggleMeetCamera();
    notify();
  });
  document.getElementById('btn-meet-screen')?.addEventListener('click', async () => {
    await toggleMeetScreenShare();
    notify();
  });
  document.getElementById('btn-meet-leave')?.addEventListener('click', () => {
    unmountMeetStage();
    appState.meetInCall = false;
    notify();
  });
  document.getElementById('btn-meet-end')?.addEventListener('click', async (e) => {
    try {
      unmountMeetStage();
      await endMeetRoom(e.currentTarget.getAttribute('data-room-id'));
      showToast('Meeting ended.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  async function submitMeetChat() {
    if (!activeRoom) return;
    const input = document.getElementById('meet-chat-input');
    const text = input?.value.trim();
    if (!text) return;
    input.value = '';
    try {
      await sendMeetChat(activeRoom.id, text);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  document.getElementById('btn-meet-chat-send')?.addEventListener('click', submitMeetChat);
  document.getElementById('meet-chat-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitMeetChat();
    }
  });
}
