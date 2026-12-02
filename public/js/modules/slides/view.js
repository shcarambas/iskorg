import { closeModal } from '../../components/modals.js';
import { icon } from '../../icons.js';
import { appState, escapeHtml, getDepartment, notify, showToast } from '../../state.js';
import { openDriveShareModal, openShareByMailModal, openShareToChatModal } from '../drive/shareModal.js';
import { createSlideDeck, loadSlideDeck, loadSlidesList, saveSlideDeck } from './api.js';
import { openRevealPresentMode, renderSlideElementHtml, SLIDE_THEMES } from './presenter.js';

let slideSaveTimer = null;

function openNewSlideModal() {
  if (appState.notifOpen || appState.launcherOpen) {
    appState.notifOpen = false;
    appState.launcherOpen = false;
    notify();
  }
  const folders = (appState.data?.driveFolders || []).filter((f) => !f.trashed);
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 class="text-base font-bold" style="margin:0;">Create New IskOrg Presentation</h3>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body flex-col gap-3">
          <div>
            <label class="text-xs font-semibold text-secondary" for="nsl-title">Deck Title</label>
            <input id="nsl-title" class="input mt-1" placeholder="e.g., UP Fair 2026 Opening Deck" autofocus />
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary" for="nsl-folder">Save in Drive Folder</label>
            <select id="nsl-folder" class="select mt-1">
              <option value="">Drive Root</option>
              ${folders.map((f) => `<option value="${f.id}">${escapeHtml(f.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" data-close-modal>Cancel</button>
          <button class="btn btn-primary" id="btn-nsl-create">${icon('plus', 14)} Create Deck</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  document.getElementById('btn-nsl-create')?.addEventListener('click', async () => {
    const title = document.getElementById('nsl-title')?.value.trim();
    const folderId = document.getElementById('nsl-folder')?.value || null;
    if (!title) {
      showToast('Enter a deck title.', 'warning');
      return;
    }
    try {
      await createSlideDeck({ title, folderId });
      closeModal();
      showToast(`Created "${title}.slide" in Drive.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function scheduleDeckSave(fileId, deck) {
  const statusEl = document.getElementById('slide-save-status');
  if (statusEl) statusEl.textContent = 'Saving...';
  clearTimeout(slideSaveTimer);
  slideSaveTimer = setTimeout(async () => {
    try {
      await saveSlideDeck(fileId, deck);
      if (statusEl) statusEl.textContent = 'Autosaved';
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
    }
  }, 450);
}

export function renderSlides() {
  if (!appState.slidesList && !appState.slidesLoading) {
    setTimeout(async () => {
      const list = await loadSlidesList();
      if (appState.activeSlideFileId) await loadSlideDeck(appState.activeSlideFileId);
      else if (list.length > 0) await loadSlideDeck(list[0].id);
    }, 0);
    return `<div class="card card-body text-muted">Loading IskOrg Slides...</div>`;
  }

  const decksList = appState.slidesList || [];
  const payload = appState.activeSlideData;
  const activeFile = payload?.file;
  const deck = payload?.deck;

  if (appState.activeSlideFileId && (!activeFile || activeFile.id !== appState.activeSlideFileId)) {
    setTimeout(() => loadSlideDeck(appState.activeSlideFileId), 0);
  }

  const canEdit = activeFile?.effectivePermission === 'edit';
  const slides = deck?.slides || [];
  const slideIdx = Math.min(Math.max(0, appState.activeSlideIndex || 0), Math.max(0, slides.length - 1));
  const currentSlide = slides[slideIdx];
  const theme = SLIDE_THEMES[deck?.theme] || SLIDE_THEMES['up-maroon'];
  const selectedEl = (currentSlide?.elements || []).find((e) => e.id === appState.activeSlideElementId) || null;

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-xl font-bold" style="margin:0;">IskOrg Slides</h1>
          <span class="badge badge-accent">Visual Decks &amp; Reveal.js Present</span>
        </div>
        <div class="text-xs text-muted mt-1">Slide canvas with text, shapes, images, themes, and full-screen presentation mode</div>
      </div>
      <div class="flex items-center gap-2">
        <button class="btn btn-sm" data-nav-drive>${icon('drive', 14)} Open Drive</button>
        <button class="btn btn-primary btn-sm" id="btn-slides-new">${icon('plus', 14)} New Deck</button>
      </div>
    </div>

    <div class="docs-shell">
      <div class="card card-body docs-rail">
        <div class="text-xs font-semibold text-muted mb-1" style="text-transform:uppercase;">Decks in Drive (${decksList.length})</div>
        ${decksList.map((d) => `
          <button class="nav-item ${activeFile?.id === d.id ? 'active' : ''}" data-open-deck="${d.id}" style="flex-direction:column;align-items:flex-start;gap:2px;">
            <span class="flex items-center gap-2 w-full">
              ${icon('slide', 14)}
              <span class="truncate font-semibold text-xs">${escapeHtml(d.name)}</span>
            </span>
            <span class="text-xs text-muted" style="font-size:10.5px;padding-left:22px;">
              ${escapeHtml(getDepartment(d.departmentId)?.shortName || '')} · ${escapeHtml(d.effectivePermission)}
            </span>
          </button>
        `).join('')}

        ${deck ? `
          <div class="text-xs font-semibold text-muted mt-4 mb-1" style="text-transform:uppercase;">Slides (${slides.length})</div>
          ${slides.map((sl, i) => `
            <button class="nav-item ${i === slideIdx ? 'active' : ''}" data-select-slide="${i}">
              <span class="badge tabular">${i + 1}</span>
              <span class="truncate text-xs">${escapeHtml(sl.title || `Slide ${i + 1}`)}</span>
            </button>
          `).join('')}
          ${canEdit ? `<button class="btn btn-sm mt-2 w-full" id="btn-slide-add">${icon('plus', 13)} Add Slide</button>` : ''}
        ` : ''}
      </div>

      <div class="card doc-editor-card">
        ${activeFile && deck && currentSlide ? `
          <div class="card-header" style="flex-wrap:wrap;gap:8px;">
            <div class="flex items-center gap-2" style="flex-wrap:wrap;">
              <h2 class="text-base font-bold" style="margin:0;">${escapeHtml(activeFile.name)}</h2>
              <span class="badge ${canEdit ? 'badge-accent' : 'badge-warning'}">${canEdit ? 'Edit Access' : `Read-Only (${escapeHtml(activeFile.effectivePermission)})`}</span>
              <span id="slide-save-status" class="text-xs text-muted">Autosave ready</span>
            </div>

            <div class="flex items-center gap-2" style="flex-wrap:wrap;">
              <select id="sel-slide-theme" class="select" style="width:165px;" ${canEdit ? '' : 'disabled'}>
                ${Object.entries(SLIDE_THEMES).map(([k, v]) => `<option value="${k}" ${deck.theme === k ? 'selected' : ''}>Theme: ${escapeHtml(v.label)}</option>`).join('')}
              </select>
              ${activeFile.canShare ? `<button class="btn btn-sm" id="btn-slide-share">${icon('share', 13)} Share</button>` : ''}
              <button class="btn btn-sm" id="btn-slide-to-chat">${icon('chat', 13)} To Chat</button>
              <button class="btn btn-sm" id="btn-slide-by-mail">${icon('mail', 13)} By Mail</button>
              <button class="btn btn-primary btn-sm" id="btn-slide-present">${icon('slide', 14)} Present</button>
            </div>
          </div>

          ${canEdit ? `
            <div class="doc-table-bar">
              <span class="text-xs font-semibold text-muted">Insert:</span>
              <button class="btn btn-sm" id="btn-sl-add-text">+ Text</button>
              <button class="btn btn-sm" id="btn-sl-add-rect">+ Shape Box</button>
              <button class="btn btn-sm" id="btn-sl-add-circle">+ Circle</button>
              <button class="btn btn-sm" id="btn-sl-add-image">+ Image URL</button>
              ${slides.length > 1 ? `<button class="btn btn-danger-soft btn-sm" id="btn-sl-del-slide" style="margin-left:auto;">Delete Slide</button>` : ''}
            </div>
          ` : ''}

          <div class="slide-workspace">
            <div class="slide-canvas-wrap">
              <div class="slide-canvas" style="background:${theme.bg};border:2px solid ${theme.border};">
                ${(currentSlide.elements || []).map((el) => renderSlideElementHtml(el, appState.activeSlideElementId, theme)).join('')}
              </div>
            </div>

            ${canEdit && selectedEl ? `
              <div class="slide-inspector card" style="margin:12px 16px 16px;padding:12px 14px;background:var(--bg-hover);">
                <div class="flex items-center justify-between mb-2">
                  <span class="text-xs font-bold" style="text-transform:uppercase;color:var(--text-muted);">Selected Element (${escapeHtml(selectedEl.type)})</span>
                  <button class="btn btn-danger-soft btn-sm" id="btn-sl-del-el">${icon('trash', 12)} Remove</button>
                </div>
                <div class="grid-4" style="gap:8px;">
                  ${selectedEl.type === 'image' ? `
                    <div style="grid-column:span 2;">
                      <label class="text-xs text-muted">Image URL</label>
                      <input id="sl-el-src" class="input mt-1" value="${escapeHtml(selectedEl.src || '')}" />
                    </div>
                  ` : `
                    <div style="grid-column:span 2;">
                      <label class="text-xs text-muted">Text</label>
                      <textarea id="sl-el-text" class="textarea mt-1" rows="2">${escapeHtml(selectedEl.text || '')}</textarea>
                    </div>
                  `}
                  <div>
                    <label class="text-xs text-muted">X / Y (px)</label>
                    <div class="flex gap-1 mt-1">
                      <input id="sl-el-x" type="number" class="input" value="${selectedEl.x || 0}" />
                      <input id="sl-el-y" type="number" class="input" value="${selectedEl.y || 0}" />
                    </div>
                  </div>
                  <div>
                    <label class="text-xs text-muted">W / H (px)</label>
                    <div class="flex gap-1 mt-1">
                      <input id="sl-el-w" type="number" class="input" value="${selectedEl.w || 200}" />
                      <input id="sl-el-h" type="number" class="input" value="${selectedEl.h || 60}" />
                    </div>
                  </div>
                </div>
                ${selectedEl.type !== 'image' ? `
                  <div class="flex items-center gap-2 mt-2" style="flex-wrap:wrap;">
                    <label class="text-xs text-muted">Font px: <input id="sl-el-size" type="number" class="input" style="width:70px;display:inline-block;" value="${selectedEl.fontSize || 18}" /></label>
                    <label class="text-xs text-muted">Text Color: <input id="sl-el-color" type="color" value="${escapeHtml(selectedEl.color || '#1a1111')}" /></label>
                    <label class="text-xs text-muted">Fill: <input id="sl-el-bg" type="color" value="${selectedEl.bg && selectedEl.bg !== 'transparent' ? escapeHtml(selectedEl.bg) : '#fdf2f2'}" /></label>
                    <button class="btn btn-sm ${selectedEl.bold ? 'btn-soft' : ''}" id="btn-sl-el-bold"><strong>Bold</strong></button>
                  </div>
                ` : ''}
              </div>
            ` : ''}
          </div>
        ` : `<div class="card-body text-muted">Select or create a presentation deck.</div>`}
      </div>
    </div>
  `;
}

export function bindSlidesEvents() {
  const payload = appState.activeSlideData;
  const activeFile = payload?.file;
  const deck = payload?.deck;
  const canEdit = activeFile?.effectivePermission === 'edit';
  const slides = deck?.slides || [];
  const slideIdx = Math.min(Math.max(0, appState.activeSlideIndex || 0), Math.max(0, slides.length - 1));
  const currentSlide = slides[slideIdx];
  const selectedEl = (currentSlide?.elements || []).find((e) => e.id === appState.activeSlideElementId) || null;

  document.getElementById('btn-slides-new')?.addEventListener('click', openNewSlideModal);
  document.querySelector('[data-nav-drive]')?.addEventListener('click', () => {
    appState.route = 'drive';
    appState.driveData = null;
    notify();
  });

  document.querySelectorAll('[data-open-deck]').forEach((btn) => {
    btn.addEventListener('click', () => loadSlideDeck(btn.getAttribute('data-open-deck')));
  });

  document.querySelectorAll('[data-select-slide]').forEach((btn) => {
    btn.addEventListener('click', () => {
      appState.activeSlideIndex = Number(btn.getAttribute('data-select-slide'));
      appState.activeSlideElementId = null;
      notify();
    });
  });

  document.getElementById('btn-slide-share')?.addEventListener('click', () => {
    if (activeFile) openDriveShareModal(activeFile);
  });
  document.getElementById('btn-slide-to-chat')?.addEventListener('click', () => {
    if (activeFile) openShareToChatModal(activeFile);
  });
  document.getElementById('btn-slide-by-mail')?.addEventListener('click', () => {
    if (activeFile) openShareByMailModal(activeFile);
  });

  document.getElementById('btn-slide-present')?.addEventListener('click', () => {
    if (deck) openRevealPresentMode(deck, activeFile?.name);
  });

  function mutateDeck(fn) {
    if (!canEdit || !deck) return;
    fn();
    notify();
    scheduleDeckSave(activeFile.id, deck);
  }

  document.getElementById('sel-slide-theme')?.addEventListener('change', (e) => {
    mutateDeck(() => { deck.theme = e.target.value; });
  });

  document.getElementById('btn-slide-add')?.addEventListener('click', () => {
    mutateDeck(() => {
      const n = slides.length + 1;
      slides.push({
        id: `sl-${Date.now()}`,
        title: `Slide ${n}`,
        notes: '',
        elements: [
          {
            id: `el-${Date.now()}`,
            type: 'text',
            x: 60,
            y: 60,
            w: 580,
            h: 64,
            text: `Slide ${n} Headline`,
            fontSize: 28,
            bold: true,
            color: SLIDE_THEMES[deck.theme]?.defaultText || '#1a1111',
            bg: 'transparent'
          }
        ]
      });
      appState.activeSlideIndex = slides.length - 1;
      appState.activeSlideElementId = null;
    });
  });

  document.getElementById('btn-sl-del-slide')?.addEventListener('click', () => {
    if (slides.length <= 1) return;
    mutateDeck(() => {
      slides.splice(slideIdx, 1);
      appState.activeSlideIndex = Math.max(0, slideIdx - 1);
      appState.activeSlideElementId = null;
    });
  });

  function addElement(el) {
    mutateDeck(() => {
      currentSlide.elements = currentSlide.elements || [];
      currentSlide.elements.push(el);
      appState.activeSlideElementId = el.id;
    });
  }

  document.getElementById('btn-sl-add-text')?.addEventListener('click', () => {
    addElement({
      id: `el-${Date.now()}`,
      type: 'text',
      x: 80,
      y: 120,
      w: 360,
      h: 64,
      text: 'New Text Block',
      fontSize: 20,
      bold: false,
      color: SLIDE_THEMES[deck.theme]?.defaultText || '#1a1111',
      bg: 'transparent'
    });
  });

  document.getElementById('btn-sl-add-rect')?.addEventListener('click', () => {
    const isDark = SLIDE_THEMES[deck.theme]?.isDark;
    addElement({
      id: `el-${Date.now()}`,
      type: 'shape',
      shapeKind: 'rect',
      x: 490,
      y: 280,
      w: 220,
      h: 110,
      text: 'Highlight Card',
      fontSize: 16,
      bold: true,
      color: isDark ? '#7b1113' : '#ffffff',
      bg: isDark ? '#ffffff' : '#7b1113'
    });
  });

  document.getElementById('btn-sl-add-circle')?.addEventListener('click', () => {
    addElement({
      id: `el-${Date.now()}`,
      type: 'shape',
      shapeKind: 'circle',
      x: 160,
      y: 140,
      w: 140,
      h: 140,
      text: 'Metric',
      fontSize: 18,
      bold: true,
      color: '#7b1113',
      bg: '#fdf2f2'
    });
  });

  document.getElementById('btn-sl-add-image')?.addEventListener('click', () => {
    const svgPlaceholder =
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="100%" height="100%" fill="#fdf2f2"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#7b1113" font-family="sans-serif" font-size="16" font-weight="bold">UP Diliman Visual Asset</text></svg>'
      );
    addElement({
      id: `el-${Date.now()}`,
      type: 'image',
      x: 120,
      y: 120,
      w: 260,
      h: 150,
      src: svgPlaceholder
    });
  });

  document.querySelectorAll('[data-slide-el]').forEach((node) => {
    node.addEventListener('click', (e) => {
      e.stopPropagation();
      appState.activeSlideElementId = node.getAttribute('data-slide-el');
      notify();
    });
  });

  if (selectedEl && canEdit) {
    document.getElementById('btn-sl-del-el')?.addEventListener('click', () => {
      mutateDeck(() => {
        currentSlide.elements = currentSlide.elements.filter((e) => e.id !== selectedEl.id);
        appState.activeSlideElementId = null;
      });
    });

    document.getElementById('sl-el-text')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.text = e.target.value; });
    });
    document.getElementById('sl-el-src')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.src = e.target.value; });
    });
    document.getElementById('sl-el-x')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.x = Number(e.target.value || 0); });
    });
    document.getElementById('sl-el-y')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.y = Number(e.target.value || 0); });
    });
    document.getElementById('sl-el-w')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.w = Math.max(40, Number(e.target.value || 120)); });
    });
    document.getElementById('sl-el-h')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.h = Math.max(24, Number(e.target.value || 40)); });
    });
    document.getElementById('sl-el-size')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.fontSize = Math.max(10, Number(e.target.value || 16)); });
    });
    document.getElementById('sl-el-color')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.color = e.target.value; });
    });
    document.getElementById('sl-el-bg')?.addEventListener('change', (e) => {
      mutateDeck(() => { selectedEl.bg = e.target.value; });
    });
    document.getElementById('btn-sl-el-bold')?.addEventListener('click', () => {
      mutateDeck(() => { selectedEl.bold = !selectedEl.bold; });
    });
  }
}
