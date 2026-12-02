import { apiRequest, appState, notify } from '../../state.js';

export async function loadSheetsList() {
  appState.sheetsLoading = true;
  try {
    const res = await apiRequest('GET', '/api/sheets');
    appState.sheetsList = res.sheets || [];
    if (!appState.activeSheetId && appState.sheetsList.length > 0) {
      appState.activeSheetId = appState.sheetsList[0].id;
    }
    notify();
    return appState.sheetsList;
  } finally {
    appState.sheetsLoading = false;
  }
}

export async function loadSheet(fileId) {
  if (!fileId) return null;
  const res = await apiRequest('GET', `/api/sheets/${encodeURIComponent(fileId)}`);
  appState.activeSheetId = fileId;
  appState.activeSheetData = res;
  notify();
  return res;
}

export async function createSheet({ title, folderId = null }) {
  const res = await apiRequest('POST', '/api/sheets', { title, folderId });
  appState.activeSheetId = res.file.id;
  appState.activeSheetData = { file: res.file, workbook: res.workbook };
  await loadSheetsList();
  return res;
}

export async function saveSheet(fileId, workbook) {
  const res = await apiRequest('PUT', `/api/sheets/${encodeURIComponent(fileId)}`, {
    sheets: workbook.sheets,
    activeSheetIndex: workbook.activeSheetIndex
  });
  appState.activeSheetData = res;
  return res;
}

export function exportSheetCsvUrl(fileId) {
  return `/api/sheets/${encodeURIComponent(fileId)}/export?format=csv&actorId=${encodeURIComponent(appState.currentUserId || '')}`;
}
