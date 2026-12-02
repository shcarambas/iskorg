import { apiRequest, appState, notify } from '../../state.js';

export async function loadDocsList() {
  appState.docsLoading = true;
  try {
    const res = await apiRequest('GET', '/api/docs');
    appState.docsList = res.docs || [];
    if (!appState.activeDocId && appState.docsList.length > 0) {
      appState.activeDocId = appState.docsList[0].id;
    }
    notify();
    return appState.docsList;
  } finally {
    appState.docsLoading = false;
  }
}

export async function loadDoc(fileId) {
  if (!fileId) return null;
  const res = await apiRequest('GET', `/api/docs/${encodeURIComponent(fileId)}`);
  appState.activeDocData = res;
  appState.activeDocId = fileId;
  notify();
  return res;
}

export async function createDoc({ title, folderId = null }) {
  const res = await apiRequest('POST', '/api/docs', { title, folderId });
  appState.activeDocId = res.file.id;
  appState.activeDocData = { file: res.file, doc: res.doc };
  await loadDocsList();
  return res;
}

export async function saveDoc(fileId, payload) {
  const res = await apiRequest('PUT', `/api/docs/${encodeURIComponent(fileId)}`, payload);
  appState.activeDocData = res;
  return res;
}
