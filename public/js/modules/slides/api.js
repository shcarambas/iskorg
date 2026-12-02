import { apiRequest, appState, notify } from '../../state.js';

export async function loadSlidesList() {
  appState.slidesLoading = true;
  try {
    const res = await apiRequest('GET', '/api/slides');
    appState.slidesList = res.decks || [];
    if (!appState.activeSlideFileId && appState.slidesList.length > 0) {
      appState.activeSlideFileId = appState.slidesList[0].id;
    }
    notify();
    return appState.slidesList;
  } finally {
    appState.slidesLoading = false;
  }
}

export async function loadSlideDeck(fileId) {
  if (!fileId) return null;
  const res = await apiRequest('GET', `/api/slides/${encodeURIComponent(fileId)}`);
  appState.activeSlideFileId = fileId;
  appState.activeSlideData = res;
  appState.activeSlideIndex = 0;
  appState.activeSlideElementId = null;
  notify();
  return res;
}

export async function createSlideDeck({ title, folderId = null }) {
  const res = await apiRequest('POST', '/api/slides', { title, folderId });
  appState.activeSlideFileId = res.file.id;
  appState.activeSlideData = { file: res.file, deck: res.deck };
  appState.activeSlideIndex = 0;
  appState.activeSlideElementId = null;
  await loadSlidesList();
  return res;
}

export async function saveSlideDeck(fileId, deck) {
  const res = await apiRequest('PUT', `/api/slides/${encodeURIComponent(fileId)}`, {
    theme: deck.theme,
    slides: deck.slides
  });
  appState.activeSlideData = res;
  return res;
}
