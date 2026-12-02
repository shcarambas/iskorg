import { closeModal } from '../../components/modals.js';
import { icon } from '../../icons.js';
import { appState, escapeHtml, getDepartment, notify, showToast } from '../../state.js';
import { openDriveShareModal, openShareByMailModal, openShareToChatModal } from '../drive/shareModal.js';
import { createSheet, exportSheetCsvUrl, loadSheet, loadSheetsList, saveSheet } from './api.js';
import { colLetter, evaluateCell, formatCellDisplay } from './formulaEngine.js';

let selectedCell = 'A1';
let sheetSaveTimer = null;

function openNewSheetModal() {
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
          <h3 class="text-base font-bold" style="margin:0;">Create New IskOrg Sheet</h3>
          <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
        </div>
        <div class="modal-body flex-col gap-3">
          <div>
            <label class="text-xs font-semibold text-secondary" for="ns-title">Spreadsheet Name</label>
            <input id="ns-title" class="input mt-1" placeholder="e.g., Summit Sponsorship Ledger" autofocus />
          </div>
          <div>
            <label class="text-xs font-semibold text-secondary" for="ns-folder">Save in Drive Folder</label>
            <select id="ns-folder" class="select mt-1">
              <option value="">Drive Root</option>
              ${folders.map((f) => `<option value="${f.id}">${escapeHtml(f.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn" data-close-modal>Cancel</button>
          <button class="btn btn-primary" id="btn-ns-create">${icon('plus', 14)} Create Sheet</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  document.getElementById('btn-ns-create')?.addEventListener('click', async () => {
    const title = document.getElementById('ns-title')?.value.trim();
    const folderId = document.getElementById('ns-folder')?.value || null;
    if (!title) {
      showToast('Enter a spreadsheet name.', 'warning');
      return;
    }
    try {
      await createSheet({ title, folderId });
      closeModal();
      showToast(`Created "${title}.sheet" in Drive.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function scheduleSheetSave(fileId, workbook) {
  const statusEl = document.getElementById('sheet-save-status');
  if (statusEl) statusEl.textContent = 'Saving...';
  clearTimeout(sheetSaveTimer);
  sheetSaveTimer = setTimeout(async () => {
    try {
      await saveSheet(fileId, workbook);
      if (statusEl) statusEl.textContent = 'Autosaved';
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
    }
  }, 450);
}

export function renderSheets() {
  if (!appState.sheetsList && !appState.sheetsLoading) {
    setTimeout(async () => {
      const list = await loadSheetsList();
      if (appState.activeSheetId) await loadSheet(appState.activeSheetId);
      else if (list.length > 0) await loadSheet(list[0].id);
    }, 0);
    return `<div class="card card-body text-muted">Loading IskOrg Sheets...</div>`;
  }

  const sheetsList = appState.sheetsList || [];
  const payload = appState.activeSheetData;
  const activeFile = payload?.file;
  const workbook = payload?.workbook;

  if (appState.activeSheetId && (!activeFile || activeFile.id !== appState.activeSheetId)) {
    setTimeout(() => loadSheet(appState.activeSheetId), 0);
  }

  const canEdit = activeFile?.effectivePermission === 'edit';
  const activeTabIdx = workbook?.activeSheetIndex || 0;
  const sheet = workbook?.sheets?.[activeTabIdx] || workbook?.sheets?.[0];
  const cells = sheet?.cells || {};
  const rows = sheet?.rows || 20;
  const cols = sheet?.cols || 8;
  const selCellObj = cells[selectedCell] || { raw: '', format: {} };

  return `
    <div class="flex items-center justify-between mb-4" style="flex-wrap:wrap;gap:12px;">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-xl font-bold" style="margin:0;">IskOrg Sheets</h1>
          <span class="badge badge-accent">Formulas &amp; CSV/XLSX</span>
        </div>
        <div class="text-xs text-muted mt-1">Supports SUM, AVERAGE, COUNT, IF formulas, cell formatting, and SheetJS CSV/XLSX import &amp; export</div>
      </div>
      <div class="flex items-center gap-2">
        <button class="btn btn-sm" data-nav-drive>${icon('drive', 14)} Open Drive</button>
        <button class="btn btn-primary btn-sm" id="btn-sheets-new">${icon('plus', 14)} New Sheet</button>
      </div>
    </div>

    <div class="docs-shell">
      <div class="card card-body docs-rail">
        <div class="text-xs font-semibold text-muted mb-1" style="text-transform:uppercase;">Spreadsheets in Drive (${sheetsList.length})</div>
        ${sheetsList.map((s) => `
          <button class="nav-item ${activeFile?.id === s.id ? 'active' : ''}" data-open-sheet="${s.id}" style="flex-direction:column;align-items:flex-start;gap:2px;">
            <span class="flex items-center gap-2 w-full">
              ${icon('sheet', 14)}
              <span class="truncate font-semibold text-xs">${escapeHtml(s.name)}</span>
            </span>
            <span class="text-xs text-muted" style="font-size:10.5px;padding-left:22px;">
              ${escapeHtml(getDepartment(s.departmentId)?.shortName || '')} · ${escapeHtml(s.effectivePermission)}
            </span>
          </button>
        `).join('')}
      </div>

      <div class="card doc-editor-card">
        ${activeFile && sheet ? `
          <div class="card-header" style="flex-wrap:wrap;gap:8px;">
            <div class="flex items-center gap-2" style="flex-wrap:wrap;">
              <h2 class="text-base font-bold" style="margin:0;">${escapeHtml(activeFile.name)}</h2>
              <span class="badge ${canEdit ? 'badge-accent' : 'badge-warning'}">${canEdit ? 'Edit Access' : `Read-Only (${escapeHtml(activeFile.effectivePermission)})`}</span>
              <span id="sheet-save-status" class="text-xs text-muted">Autosave ready</span>
            </div>

            <div class="flex items-center gap-2" style="flex-wrap:wrap;">
              ${canEdit ? `
                <label class="btn btn-sm" style="cursor:pointer;">
                  ${icon('upload', 13)} Import CSV/XLSX
                  <input type="file" id="sheet-import-input" accept=".csv,.xlsx,.xls" style="display:none;" />
                </label>
              ` : ''}
              <a class="btn btn-sm" href="${exportSheetCsvUrl(activeFile.id)}">${icon('download', 13)} Export CSV</a>
              <button class="btn btn-sm" id="btn-sheet-export-xlsx">${icon('download', 13)} Export XLSX</button>
              <button class="btn btn-sm" id="btn-sheet-to-chat">${icon('chat', 13)} To Chat</button>
              <button class="btn btn-sm" id="btn-sheet-by-mail">${icon('mail', 13)} By Mail</button>
              ${activeFile.canShare ? `<button class="btn btn-sm" id="btn-sheet-share">${icon('share', 13)} Share</button>` : ''}
            </div>
          </div>

          <div class="doc-table-bar" style="justify-content:space-between;">
            <div class="flex items-center gap-1" style="flex-wrap:wrap;">
              <button class="btn btn-sm ${selCellObj.format?.bold ? 'btn-soft' : ''}" id="btn-sf-bold" ${canEdit ? '' : 'disabled'}><strong>B</strong></button>
              <button class="btn btn-sm ${selCellObj.format?.italic ? 'btn-soft' : ''}" id="btn-sf-italic" ${canEdit ? '' : 'disabled'}><em>I</em></button>
              <button class="btn btn-sm ${selCellObj.format?.numFmt === 'currency' ? 'btn-soft' : ''}" id="btn-sf-peso" ${canEdit ? '' : 'disabled'}>₱ Currency</button>
              <button class="btn btn-sm" id="btn-sf-align" ${canEdit ? '' : 'disabled'}>Align: ${escapeHtml(selCellObj.format?.align || 'left')}</button>
              <select id="sel-sf-bg" class="select" style="width:125px;padding:4px 6px;font-size:12px;" ${canEdit ? '' : 'disabled'}>
                <option value="">Fill: White</option>
                <option value="#fdf2f2" ${selCellObj.format?.bg === '#fdf2f2' ? 'selected' : ''}>Fill: Maroon Tint</option>
                <option value="#f7f3f3" ${selCellObj.format?.bg === '#f7f3f3' ? 'selected' : ''}>Fill: Warm Gray</option>
                <option value="#ecfdf5" ${selCellObj.format?.bg === '#ecfdf5' ? 'selected' : ''}>Fill: Mint</option>
              </select>
            </div>
            <div class="flex items-center gap-2" style="flex:1;min-width:220px;">
              <span class="badge mono font-bold">${escapeHtml(selectedCell)}</span>
              <span class="text-xs font-bold text-muted">fx</span>
              <input id="sheet-formula-input" class="input mono" style="padding:5px 8px;font-size:12.5px;" value="${escapeHtml(selCellObj.raw || '')}" placeholder="Value or =SUM(B2:B5), =AVERAGE(...), =COUNT(...), =IF(...)" ${canEdit ? '' : 'readonly'} />
            </div>
          </div>

          <div class="sheet-grid-wrap">
            <table class="sheet-table">
              <thead>
                <tr>
                  <th class="sheet-row-head"></th>
                  ${Array.from({ length: cols }, (_, c) => `<th>${colLetter(c)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${Array.from({ length: rows }, (_, ri) => {
                  const r = ri + 1;
                  return `
                    <tr>
                      <th class="sheet-row-head tabular">${r}</th>
                      ${Array.from({ length: cols }, (_, c) => {
                        const ref = `${colLetter(c)}${r}`;
                        const cell = cells[ref] || { raw: '', format: {} };
                        const evaluated = evaluateCell(ref, cells);
                        const disp = formatCellDisplay(evaluated, cell.format);
                        const fmt = cell.format || {};
                        const style = [
                          fmt.bold ? 'font-weight:700;' : '',
                          fmt.italic ? 'font-style:italic;' : '',
                          fmt.align ? `text-align:${fmt.align};` : '',
                          fmt.bg ? `background:${fmt.bg};` : '',
                          fmt.color ? `color:${fmt.color};` : ''
                        ].join('');
                        return `
                          <td class="sheet-cell ${selectedCell === ref ? 'selected' : ''}" data-sheet-cell="${ref}" style="${style}">
                            ${escapeHtml(disp)}
                          </td>
                        `;
                      }).join('')}
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>

          <div class="card-header" style="padding:8px 14px;border-top:1px solid var(--border);border-bottom:none;">
            <div class="flex items-center gap-2">
              ${(workbook.sheets || []).map((st, idx) => `
                <button class="btn btn-sm ${idx === activeTabIdx ? 'btn-soft' : ''}" data-sheet-tab="${idx}">${escapeHtml(st.name)}</button>
              `).join('')}
              ${canEdit ? `<button class="btn btn-ghost btn-sm" id="btn-sheet-add-tab">+ Tab</button>` : ''}
            </div>
          </div>
        ` : `<div class="card-body text-muted">Select or create a spreadsheet to start.</div>`}
      </div>
    </div>
  `;
}

export function bindSheetsEvents() {
  const payload = appState.activeSheetData;
  const activeFile = payload?.file;
  const workbook = payload?.workbook;
  const canEdit = activeFile?.effectivePermission === 'edit';
  const activeTabIdx = workbook?.activeSheetIndex || 0;
  const sheet = workbook?.sheets?.[activeTabIdx];

  document.getElementById('btn-sheets-new')?.addEventListener('click', openNewSheetModal);
  document.querySelector('[data-nav-drive]')?.addEventListener('click', () => {
    appState.route = 'drive';
    appState.driveData = null;
    notify();
  });

  document.querySelectorAll('[data-open-sheet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedCell = 'A1';
      loadSheet(btn.getAttribute('data-open-sheet'));
    });
  });

  document.getElementById('btn-sheet-share')?.addEventListener('click', () => {
    if (activeFile) openDriveShareModal(activeFile);
  });
  document.getElementById('btn-sheet-to-chat')?.addEventListener('click', () => {
    if (activeFile) openShareToChatModal(activeFile);
  });
  document.getElementById('btn-sheet-by-mail')?.addEventListener('click', () => {
    if (activeFile) openShareByMailModal(activeFile);
  });

  document.querySelectorAll('[data-sheet-cell]').forEach((td) => {
    td.addEventListener('click', () => {
      selectedCell = td.getAttribute('data-sheet-cell');
      notify();
      document.getElementById('sheet-formula-input')?.focus();
    });
  });

  function updateSelectedCell(mutator) {
    if (!canEdit || !sheet) return;
    sheet.cells = sheet.cells || {};
    sheet.cells[selectedCell] = sheet.cells[selectedCell] || { raw: '', format: {} };
    mutator(sheet.cells[selectedCell]);
    // Pre-compute value for CSV export
    sheet.cells[selectedCell].computed = String(evaluateCell(selectedCell, sheet.cells));
    notify();
    scheduleSheetSave(activeFile.id, workbook);
  }

  const formulaInput = document.getElementById('sheet-formula-input');
  formulaInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && canEdit) {
      e.preventDefault();
      const val = formulaInput.value;
      updateSelectedCell((c) => { c.raw = val; });
    }
  });
  formulaInput?.addEventListener('blur', () => {
    if (!canEdit || !sheet) return;
    const currentRaw = sheet.cells?.[selectedCell]?.raw || '';
    if (formulaInput.value !== currentRaw) {
      updateSelectedCell((c) => { c.raw = formulaInput.value; });
    }
  });

  document.getElementById('btn-sf-bold')?.addEventListener('click', () => {
    updateSelectedCell((c) => {
      c.format = c.format || {};
      c.format.bold = !c.format.bold;
    });
  });
  document.getElementById('btn-sf-italic')?.addEventListener('click', () => {
    updateSelectedCell((c) => {
      c.format = c.format || {};
      c.format.italic = !c.format.italic;
    });
  });
  document.getElementById('btn-sf-peso')?.addEventListener('click', () => {
    updateSelectedCell((c) => {
      c.format = c.format || {};
      c.format.numFmt = c.format.numFmt === 'currency' ? '' : 'currency';
    });
  });
  document.getElementById('btn-sf-align')?.addEventListener('click', () => {
    const order = ['left', 'center', 'right'];
    updateSelectedCell((c) => {
      c.format = c.format || {};
      const next = order[(order.indexOf(c.format.align || 'left') + 1) % order.length];
      c.format.align = next;
    });
  });
  document.getElementById('sel-sf-bg')?.addEventListener('change', (e) => {
    updateSelectedCell((c) => {
      c.format = c.format || {};
      c.format.bg = e.target.value;
    });
  });

  document.querySelectorAll('[data-sheet-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!workbook) return;
      workbook.activeSheetIndex = Number(btn.getAttribute('data-sheet-tab'));
      notify();
    });
  });

  document.getElementById('btn-sheet-add-tab')?.addEventListener('click', () => {
    if (!canEdit || !workbook) return;
    workbook.sheets.push({ name: `Sheet${workbook.sheets.length + 1}`, rows: 20, cols: 8, cells: {} });
    workbook.activeSheetIndex = workbook.sheets.length - 1;
    notify();
    scheduleSheetSave(activeFile.id, workbook);
  });

  // Export XLSX via SheetJS
  document.getElementById('btn-sheet-export-xlsx')?.addEventListener('click', () => {
    if (!sheet || typeof window.XLSX === 'undefined') {
      showToast('SheetJS library unavailable.', 'error');
      return;
    }
    const aoa = [];
    for (let r = 1; r <= (sheet.rows || 20); r++) {
      const row = [];
      for (let c = 0; c < (sheet.cols || 8); c++) {
        const ref = `${colLetter(c)}${r}`;
        const val = evaluateCell(ref, sheet.cells || {});
        const num = Number(val);
        row.push(val !== '' && !Number.isNaN(num) && typeof val !== 'boolean' ? num : val);
      }
      aoa.push(row);
    }
    const ws = window.XLSX.utils.aoa_to_sheet(aoa);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, sheet.name || 'Sheet1');
    window.XLSX.writeFile(wb, `${activeFile.name.replace(/\.sheet$/i, '')}.xlsx`);
    showToast('Exported .xlsx workbook.');
  });

  // Import CSV / XLSX via SheetJS
  document.getElementById('sheet-import-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file || !sheet || typeof window.XLSX === 'undefined') return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const data = new Uint8Array(evt.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        const firstName = wb.SheetNames[0];
        const ws = wb.Sheets[firstName];
        const aoa = window.XLSX.utils.sheet_to_json(ws, { header: 1 });
        const newCells = {};
        const maxRows = Math.max(20, Math.min(50, aoa.length));
        const maxCols = Math.max(8, Math.min(14, aoa.reduce((m, r) => Math.max(m, r.length), 0)));
        aoa.slice(0, maxRows).forEach((rowArr, ri) => {
          rowArr.slice(0, maxCols).forEach((val, ci) => {
            if (val === undefined || val === null || val === '') return;
            const ref = `${colLetter(ci)}${ri + 1}`;
            newCells[ref] = { raw: String(val), format: ri === 0 ? { bold: true, bg: '#fdf2f2' } : {} };
          });
        });
        sheet.rows = maxRows;
        sheet.cols = maxCols;
        sheet.cells = newCells;
        await saveSheet(activeFile.id, workbook);
        notify();
        showToast(`Imported "${file.name}" into IskOrg Sheets.`);
      } catch (err) {
        showToast(`Import failed: ${err.message}`, 'error');
      }
    };
    reader.readAsArrayBuffer(file);
  });
}
