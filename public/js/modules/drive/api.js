import { apiRequest, appState, notify } from '../../state.js';

export async function loadDriveItems() {
  const params = new URLSearchParams();
  if (appState.driveFolderId) params.set('folderId', appState.driveFolderId);
  if (appState.driveView) params.set('view', appState.driveView);
  if (appState.driveSearch.trim()) params.set('q', appState.driveSearch.trim());
  if (appState.driveKindFilter && appState.driveKindFilter !== 'all') {
    params.set('kind', appState.driveKindFilter);
  }
  const res = await apiRequest('GET', `/api/drive/items?${params.toString()}`);
  appState.driveData = res;
  notify();
  return res;
}

export async function createDriveFolder(name, parentId, departmentId) {
  const res = await apiRequest('POST', '/api/drive/folders', {
    name,
    parentId,
    departmentId
  });
  await loadDriveItems();
  return res;
}

export async function uploadDriveFile({ name, mimeType, folderId, contentBase64 }) {
  const res = await apiRequest('POST', '/api/drive/upload', {
    name,
    mimeType,
    folderId,
    contentBase64
  });
  await loadDriveItems();
  return res;
}

export async function updateDriveItem(itemId, patch) {
  const res = await apiRequest('PATCH', `/api/drive/items/${encodeURIComponent(itemId)}`, patch);
  await loadDriveItems();
  return res;
}

export async function deleteDriveItem(itemId, permanent = false) {
  const suffix = permanent ? '?permanent=true' : '';
  const res = await apiRequest('DELETE', `/api/drive/items/${encodeURIComponent(itemId)}${suffix}`);
  await loadDriveItems();
  return res;
}

export async function shareDriveItem(itemId, permissions) {
  const res = await apiRequest('POST', `/api/drive/items/${encodeURIComponent(itemId)}/share`, {
    permissions
  });
  await loadDriveItems();
  return res;
}

export function downloadDriveFileUrl(fileId) {
  return `/api/drive/files/${encodeURIComponent(fileId)}/download?actorId=${encodeURIComponent(appState.currentUserId || '')}`;
}
