import { appState, getCurrentUser, notify, showToast } from '../../state.js';
import { handleDocSocketEvent } from '../docs/editor.js';
import { loadMailFolder } from '../mail/api.js';
import { loadMeetRooms } from '../meet/api.js';
import { loadChatChannels, loadChatMessages, markChatRead } from './api.js';

let socket = null;
let connectedActorId = null;
let wsPort = null;
let wsChecked = false;
let wsEnabled = true;
let typingTimer = null;

export async function connectWorkspaceSocket() {
  const user = getCurrentUser();
  if (!user || user.isOffboarded || appState.screen !== 'app') {
    disconnectWorkspaceSocket();
    return;
  }

  if (socket && connectedActorId === user.id && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  disconnectWorkspaceSocket();

  try {
    if (!wsChecked) {
      const res = await fetch('/api/ws-info');
      const info = await res.json();
      wsChecked = true;
      wsEnabled = info.wsEnabled !== false && Boolean(info.wsPort);
      wsPort = info.wsPort || null;
    }

    if (!wsEnabled || !wsPort || window.location.protocol === 'https:') {
      return;
    }

    const host = window.location.hostname || '127.0.0.1';
    const ws = new WebSocket(`ws://${host}:${wsPort}/?actorId=${encodeURIComponent(user.id)}`);
    socket = ws;
    connectedActorId = user.id;

    ws.onmessage = async (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'notif:new' && payload.notification) {
          appState.data.notifications = appState.data.notifications || [];
          const exists = appState.data.notifications.some((n) => n.id === payload.notification.id);
          if (!exists) {
            appState.data.notifications.unshift(payload.notification);
            showToast(payload.notification.title, 'success');
            notify();
          }
        } else if (payload.type === 'chat:message') {
          if (appState.route === 'chat' && appState.activeChatChannelId === payload.channelId) {
            const exists = (appState.chatMessages || []).some((m) => m.id === payload.message.id);
            if (!exists) {
              appState.chatMessages = [...(appState.chatMessages || []), payload.message];
              if (payload.message.senderId !== user.id) {
                await markChatRead(payload.channelId);
              }
              notify();
            }
          }
          await loadChatChannels();
        } else if (payload.type === 'chat:typing') {
          appState.chatTypingByChannel[payload.channelId] = payload.senderName;
          notify();
          clearTimeout(typingTimer);
          typingTimer = setTimeout(() => {
            delete appState.chatTypingByChannel[payload.channelId];
            notify();
          }, 2200);
        } else if (payload.type === 'chat:channel_created') {
          await loadChatChannels();
        } else if (payload.type && payload.type.startsWith('doc:')) {
          handleDocSocketEvent(payload);
        } else if (payload.type === 'mail:new') {
          loadMailFolder(appState.mailFolder || 'inbox');
        } else if (payload.type === 'meet:invite') {
          loadMeetRooms();
        } else if (payload.type === 'meet:chat' && appState.activeMeetRoom && appState.activeMeetRoom.id === payload.roomId) {
          appState.activeMeetRoom.messages = appState.activeMeetRoom.messages || [];
          if (!appState.activeMeetRoom.messages.some((m) => m.id === payload.message.id)) {
            appState.activeMeetRoom.messages.push(payload.message);
            notify();
          }
        } else if (payload.type === 'meet:update' && payload.room) {
          if (appState.activeMeetRoom && appState.activeMeetRoom.id === payload.room.id) {
            appState.activeMeetRoom = payload.room;
          }
          loadMeetRooms();
        }
      } catch (_) {
        // Ignore malformed socket frames
      }
    };

    ws.onclose = () => {
      if (socket === ws) {
        socket = null;
        connectedActorId = null;
      }
    };
  } catch (_) {
    // Graceful fallback if WS blocked
  }
}

export function disconnectWorkspaceSocket() {
  if (socket) {
    try {
      socket.close();
    } catch (_) {
      // ignore
    }
  }
  socket = null;
  connectedActorId = null;
}

export function sendSocketPayload(obj) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(obj));
  }
}

export function sendTypingIndicator(channelId) {
  sendSocketPayload({ type: 'chat:typing', channelId });
}
