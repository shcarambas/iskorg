import { closeModal } from '../../components/modals.js';
import { icon } from '../../icons.js';
import { apiRequest, appState, escapeHtml, getCurrentUser, getDepartment, notify, showToast } from '../../state.js';
import { saveMailDraft, sendMail } from './api.js';

export function openComposeMailModal(preset = {}) {
  if (appState.notifOpen || appState.launcherOpen) {
    appState.notifOpen = false;
    appState.launcherOpen = false;
    notify();
  }

  const user = getCurrentUser();
  const activeMembers = (appState.data?.members || []).filter((m) => !m.isOffboarded && m.id !== user.id);
  const selectedTo = new Set(preset.toIds || []);
  const selectedCc = new Set(preset.ccIds || []);
  let currentExternalTo = Array.isArray(preset.externalTo) ? preset.externalTo.join(', ') : (preset.externalTo || '');
  let currentExternalCc = Array.isArray(preset.externalCc) ? preset.externalCc.join(', ') : (preset.externalCc || '');
  let attachments = (preset.attachments || []).map((a) => ({ id: a.id, name: a.name }));
  let currentSubject = preset.subject || '';
  let currentBody = preset.body || '';
  let pickerOpen = false;
  let driveFiles = [];

  async function ensureDriveFiles() {
    if (driveFiles.length > 0) return;
    const res = await apiRequest('GET', '/api/drive/items?view=flat');
    driveFiles = res.files || [];
  }

  function draw() {
    const root = document.getElementById('modal-root');
    if (!root) return;

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-panel modal-lg" role="dialog" aria-modal="true">
          <div class="modal-header">
            <div class="flex items-center gap-2">
              <span class="badge badge-accent">${icon('mail', 13)} ${escapeHtml(preset.modeTitle || 'Compose Mail')}</span>
              <span class="text-xs text-muted">From: ${escapeHtml(user.email)}</span>
            </div>
            <button class="btn btn-ghost btn-icon" data-close-modal>${icon('x', 16)}</button>
          </div>

          <div class="modal-body flex-col gap-3">
            <div class="grid-2" style="gap:10px;">
              <div>
                <label class="text-xs font-semibold text-secondary">Org Members — To</label>
                <div class="card mt-1" style="padding:8px;max-height:118px;overflow-y:auto;">
                  ${activeMembers.map((m) => `
                    <label class="flex items-center gap-2 text-xs" style="padding:3px 2px;cursor:pointer;">
                      <input type="checkbox" class="mc-to" value="${m.id}" ${selectedTo.has(m.id) ? 'checked' : ''} />
                      <span class="font-medium">${escapeHtml(m.name)}</span>
                      <span class="text-muted">(${escapeHtml(getDepartment(m.departmentId)?.shortName || '')})</span>
                    </label>
                  `).join('')}
                </div>
              </div>
              <div>
                <label class="text-xs font-semibold text-secondary">Org Members — CC (Optional)</label>
                <div class="card mt-1" style="padding:8px;max-height:118px;overflow-y:auto;">
                  ${activeMembers.map((m) => `
                    <label class="flex items-center gap-2 text-xs" style="padding:3px 2px;cursor:pointer;">
                      <input type="checkbox" class="mc-cc" value="${m.id}" ${selectedCc.has(m.id) ? 'checked' : ''} />
                      <span class="font-medium">${escapeHtml(m.name)}</span>
                      <span class="text-muted">(${escapeHtml(m.email)})</span>
                    </label>
                  `).join('')}
                </div>
              </div>
            </div>

            <div class="grid-2" style="gap:10px;">
              <div>
                <label class="text-xs font-semibold text-secondary" for="mc-ext-to">External Email(s) — To (Optional)</label>
                <input id="mc-ext-to" class="input mt-1" value="${escapeHtml(currentExternalTo)}" placeholder="partner@company.com, guest@gmail.com" />
              </div>
              <div>
                <label class="text-xs font-semibold text-secondary" for="mc-ext-cc">External Email(s) — CC (Optional)</label>
                <input id="mc-ext-cc" class="input mt-1" value="${escapeHtml(currentExternalCc)}" placeholder="cc@company.com" />
              </div>
            </div>

            <div>
              <label class="text-xs font-semibold text-secondary" for="mc-subject">Subject</label>
              <input id="mc-subject" class="input mt-1" value="${escapeHtml(currentSubject)}" placeholder="e.g., UP Fair 2026 Logistics Update" />
            </div>

            <div>
              <label class="text-xs font-semibold text-secondary" for="mc-body">Message</label>
              <textarea id="mc-body" class="textarea mt-1" rows="6" placeholder="Write your message (internal or external)...">${escapeHtml(currentBody)}</textarea>
            </div>

            <div>
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-secondary">Drive Attachments (${attachments.length})</span>
                <button type="button" class="btn btn-sm" id="btn-mc-toggle-drive">${icon('drive', 13)} Attach from Drive</button>
              </div>

              ${attachments.length > 0 ? `
                <div class="flex gap-2 mt-2" style="flex-wrap:wrap;">
                  ${attachments.map((att) => `
                    <span class="badge badge-accent">
                      ${icon('file', 12)} ${escapeHtml(att.name)}
                      <button type="button" data-mc-rm-att="${att.id}" style="background:none;border:none;cursor:pointer;padding:0;color:inherit;">×</button>
                    </span>
                  `).join('')}
                </div>
              ` : ''}

              ${pickerOpen ? `
                <div class="card mt-2" style="padding:8px;max-height:140px;overflow-y:auto;background:var(--bg-hover);">
                  ${driveFiles.map((f) => `
                    <button type="button" class="btn btn-sm w-full justify-between mb-1" data-mc-add-att="${f.id}" data-mc-att-name="${escapeHtml(f.name)}">
                      <span class="truncate">${escapeHtml(f.name)}</span>
                      <span class="badge">${escapeHtml(f.kind)}</span>
                    </button>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          </div>

          <div class="modal-footer" style="justify-content:space-between;">
            <button type="button" class="btn" id="btn-mc-draft">Save Draft</button>
            <div class="flex items-center gap-2">
              <button type="button" class="btn" data-close-modal>Cancel</button>
              <button type="button" class="btn btn-primary" id="btn-mc-send">${icon('send', 14)} Send Mail</button>
            </div>
          </div>
        </div>
      </div>
    `;

    function syncFields() {
      currentSubject = document.getElementById('mc-subject')?.value || '';
      currentBody = document.getElementById('mc-body')?.value || '';
      currentExternalTo = document.getElementById('mc-ext-to')?.value || '';
      currentExternalCc = document.getElementById('mc-ext-cc')?.value || '';
      selectedTo.clear();
      document.querySelectorAll('.mc-to:checked').forEach((c) => selectedTo.add(c.value));
      selectedCc.clear();
      document.querySelectorAll('.mc-cc:checked').forEach((c) => selectedCc.add(c.value));
    }

    document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });
    document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));

    document.getElementById('btn-mc-toggle-drive')?.addEventListener('click', async () => {
      syncFields();
      pickerOpen = !pickerOpen;
      if (pickerOpen) await ensureDriveFiles();
      draw();
    });

    document.querySelectorAll('[data-mc-add-att]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFields();
        const id = btn.getAttribute('data-mc-add-att');
        const name = btn.getAttribute('data-mc-att-name');
        if (!attachments.some((a) => a.id === id)) {
          attachments.push({ id, name });
        }
        pickerOpen = false;
        draw();
      });
    });

    document.querySelectorAll('[data-mc-rm-att]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFields();
        const id = btn.getAttribute('data-mc-rm-att');
        attachments = attachments.filter((a) => a.id !== id);
        draw();
      });
    });

    document.getElementById('btn-mc-draft')?.addEventListener('click', async () => {
      syncFields();
      try {
        await saveMailDraft({
          draftId: preset.draftId || null,
          toIds: Array.from(selectedTo),
          ccIds: Array.from(selectedCc),
          externalTo: currentExternalTo,
          externalCc: currentExternalCc,
          subject: currentSubject,
          body: currentBody,
          attachmentFileIds: attachments.map((a) => a.id),
          inReplyToId: preset.inReplyToId || null
        });
        closeModal();
        showToast('Saved to Drafts.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('btn-mc-send')?.addEventListener('click', async () => {
      syncFields();
      try {
        await sendMail({
          draftId: preset.draftId || null,
          toIds: Array.from(selectedTo),
          ccIds: Array.from(selectedCc),
          externalTo: currentExternalTo,
          externalCc: currentExternalCc,
          subject: currentSubject,
          body: currentBody,
          attachmentFileIds: attachments.map((a) => a.id),
          inReplyToId: preset.inReplyToId || null
        });
        closeModal();
        showToast('Mail sent!');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  draw();
}
