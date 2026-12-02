import { apiRequest, appState, notify } from '../../state.js';

export async function loadChatChannels() {
  appState.chatLoading = true;
  try {
    const res = await apiRequest('GET', '/api/chat/channels');
    appState.chatChannels = res.channels || [];
    appState.chatUnreadTotal = res.totalUnread || 0;
    if (!appState.activeChatChannelId && appState.chatChannels.length > 0) {
      appState.activeChatChannelId = appState.chatChannels[0].id;
    }
    notify();
    return res;
  } finally {
    appState.chatLoading = false;
  }
}

export async function loadChatMessages(channelId) {
  if (!channelId) return null;
  appState.chatMessagesChannelId = channelId;
  const res = await apiRequest('GET', `/api/chat/messages?channelId=${encodeURIComponent(channelId)}`);
  appState.chatMessages = res.messages || [];
  await markChatRead(channelId);
  await loadChatChannels();
  notify();
  return res;
}

export async function markChatRead(channelId) {
  if (!channelId) return;
  await apiRequest('POST', '/api/chat/read', { channelId });
}

export async function postChatMessage({ channelId, body, mentionIds = [], attachmentFileIds = [] }) {
  const res = await apiRequest('POST', '/api/chat/messages', {
    channelId,
    body,
    mentionIds,
    attachmentFileIds
  });
  return res.message;
}

export async function createChatChannel(payload) {
  const res = await apiRequest('POST', '/api/chat/channels', payload);
  await loadChatChannels();
  if (res.channel?.id) {
    appState.activeChatChannelId = res.channel.id;
    await loadChatMessages(res.channel.id);
  }
  return res.channel;
}
