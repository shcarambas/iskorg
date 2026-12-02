import { escapeHtml } from '../../state.js';

let revealInstance = null;

export const SLIDE_THEMES = {
  'up-maroon': { label: 'UP Maroon & White', bg: '#ffffff', border: '#7b1113', defaultText: '#1a1111', isDark: false },
  'maroon-hero': { label: 'Maroon Dark Canvas', bg: '#7b1113', border: '#5e0c0e', defaultText: '#ffffff', isDark: true },
  'clean-academic': { label: 'Clean Academic', bg: '#fdfbfb', border: '#e5e7eb', defaultText: '#111827', isDark: false },
  'dark-slate': { label: 'Midnight Slate', bg: '#111827', border: '#374151', defaultText: '#f9fafb', isDark: true }
};

export function renderSlideElementHtml(el, selectedId = null, theme = null) {
  const isSel = selectedId && el.id === selectedId;
  const common = `left:${el.x || 40}px;top:${el.y || 40}px;width:${el.w || 220}px;height:${el.h || 60}px;`;

  if (el.type === 'image') {
    return `
      <div class="slide-el ${isSel ? 'selected' : ''}" data-slide-el="${el.id}" style="${common}overflow:hidden;border-radius:8px;background:#f3f4f6;">
        <img src="${escapeHtml(el.src || '')}" alt="${escapeHtml(el.text || 'Slide image')}" style="width:100%;height:100%;object-fit:cover;display:block;" />
      </div>
    `;
  }

  const shapeRadius =
    el.shapeKind === 'circle' ? '999px' : el.shapeKind === 'badge' ? '999px' : '10px';
  const alignCss =
    el.type === 'shape'
      ? 'display:flex;align-items:center;justify-content:center;text-align:center;padding:10px 14px;'
      : 'padding:4px 6px;';

  const isTransparent = !el.bg || el.bg === 'transparent';
  const darkText = ['#1a1111', '#534242', '#7b1113', '#111827'].includes((el.color || '').toLowerCase());
  const effectiveColor = theme?.isDark && isTransparent && darkText ? theme.defaultText : (el.color || '#1a1111');

  return `
    <div
      class="slide-el ${isSel ? 'selected' : ''}"
      data-slide-el="${el.id}"
      style="${common}background:${escapeHtml(el.bg || 'transparent')};color:${escapeHtml(effectiveColor)};font-size:${el.fontSize || 18}px;font-weight:${el.bold ? '700' : '400'};border-radius:${shapeRadius};${alignCss}white-space:pre-wrap;line-height:1.3;"
    >${escapeHtml(el.text || '')}</div>
  `;
}

export function openRevealPresentMode(deck, fileName) {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot || !deck) return;

  const theme = SLIDE_THEMES[deck.theme] || SLIDE_THEMES['up-maroon'];
  const slides = deck.slides || [];

  modalRoot.innerHTML = `
    <div class="present-overlay" id="present-overlay">
      <div class="present-topbar">
        <div class="flex items-center gap-2">
          <span class="badge" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.25);">Reveal.js Present Mode</span>
          <span class="text-sm font-semibold" style="color:#fff;">${escapeHtml(fileName || 'Presentation')}</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs" style="color:rgba(255,255,255,0.7);">Use ← / → keys to navigate</span>
          <button class="btn btn-sm" id="btn-exit-present">Exit Present (Esc)</button>
        </div>
      </div>

      <div class="reveal" id="iskorg-reveal-root" style="flex:1;width:100%;height:calc(100vh - 54px);">
        <div class="slides">
          ${slides.map((sl) => `
            <section>
              <div class="slide-canvas present-canvas" style="background:${theme.bg};border:2px solid ${theme.border};margin:0 auto;">
                ${(sl.elements || []).map((el) => renderSlideElementHtml(el, null, theme)).join('')}
              </div>
            </section>
          `).join('')}
        </div>
      </div>
    </div>
  `;

  function exitPresent() {
    if (revealInstance) {
      try { revealInstance.destroy(); } catch (_) {}
      revealInstance = null;
    }
    window.removeEventListener('keydown', onEsc);
    modalRoot.innerHTML = '';
  }

  function onEsc(e) {
    if (e.key === 'Escape') exitPresent();
  }

  window.addEventListener('keydown', onEsc);
  document.getElementById('btn-exit-present')?.addEventListener('click', exitPresent);

  if (typeof window.Reveal === 'function') {
    const el = document.getElementById('iskorg-reveal-root');
    revealInstance = new window.Reveal(el, {
      embedded: true,
      controls: true,
      progress: true,
      keyboard: true,
      hash: false,
      transition: 'slide',
      width: 820,
      height: 460
    });
    revealInstance.initialize();
  }
}
