import { apiRequest, appState, notify } from '../../state.js';

export async function loadMailFolder(folder = appState.mailFolder || 'inbox') {
  appState.mailLoading = true;
  appState.mailFolder = folder;
  try {
    const params = new URLSearchParams({ folder });
    if (appState.mailSearch.trim()) params.set('q', appState.mailSearch.trim());
    const res = await apiRequest('GET', `/api/mail?${params.toString()}`);
    appState.mailList = res.messages || [];
    appState.mailCounts = res.counts || appState.mailCounts;
    appState.mailUnreadTotal = appState.mailCounts?.inboxUnread || 0;
    notify();
    return res;
  } finally {
    appState.mailLoading = false;
  }
}

export async function loadMailDetail(mailId) {
  if (!mailId) return null;
  const res = await apiRequest('GET', `/api/mail/${encodeURIComponent(mailId)}`);
  appState.activeMailId = mailId;
  appState.activeMailDetail = res;
  appState.mailCounts = res.counts || appState.mailCounts;
  appState.mailUnreadTotal = appState.mailCounts?.inboxUnread || 0;
  // Refresh folder list read state cleanly
  const target = (appState.mailList || []).find((m) => m.id === mailId);
  if (target) target.read = true;
  notify();
  return res;
}

export async function sendMail(payload) {
  const res = await apiRequest('POST', '/api/mail/send', payload);
  appState.mailCounts = res.counts || appState.mailCounts;
  appState.mailUnreadTotal = appState.mailCounts?.inboxUnread || 0;
  await loadMailFolder(appState.mailFolder);
  if (appState.activeMailId) {
    await loadMailDetail(appState.activeMailId);
  }
  return res;
}

export async function saveMailDraft(payload) {
  const res = await apiRequest('POST', '/api/mail/draft', payload);
  appState.mailCounts = res.counts || appState.mailCounts;
  await loadMailFolder(appState.mailFolder);
  return res;
}

export async function updateMailState(mailId, patch) {
  const res = await apiRequest('PATCH', `/api/mail/${encodeURIComponent(mailId)}`, patch);
  appState.mailCounts = res.counts || appState.mailCounts;
  appState.mailUnreadTotal = appState.mailCounts?.inboxUnread || 0;
  await loadMailFolder(appState.mailFolder);
  if (appState.activeMailId === mailId && patch.folder && patch.folder !== appState.mailFolder) {
    appState.activeMailId = null;
    appState.activeMailDetail = null;
    notify();
  }
  return res;
}

export async function deleteMailForever(mailId) {
  const res = await apiRequest('DELETE', `/api/mail/${encodeURIComponent(mailId)}`);
  appState.mailCounts = res.counts || appState.mailCounts;
  appState.mailUnreadTotal = appState.mailCounts?.inboxUnread || 0;
  if (appState.activeMailId === mailId) {
    appState.activeMailId = null;
    appState.activeMailDetail = null;
  }
  await loadMailFolder(appState.mailFolder);
  return res;
}
