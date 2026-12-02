import { icon } from '../icons.js';
import { appState, escapeHtml, notify, showToast } from '../state.js';

const WORKSPACE_APPS = [
  { id: 'dashboard', label: 'Org Hub', icon: 'dashboard', ready: true, desc: 'Events, RBAC & CRM' },
  { id: 'drive', label: 'Drive', icon: 'drive', ready: true, desc: 'Files & Permissions' },
  { id: 'chat', label: 'Chat', icon: 'chat', ready: true, desc: 'DMs & Channels' },
  { id: 'docs', label: 'Docs', icon: 'doc', ready: true, desc: 'Live Rich Docs' },
  { id: 'mail', label: 'Mail', icon: 'mail', ready: true, desc: 'Internal Inbox' },
  { id: 'meet', label: 'Meet', icon: 'meet', ready: true, desc: 'Video Meetings' },
  { id: 'sheets', label: 'Sheets', icon: 'sheet', ready: true, desc: 'Spreadsheets' },
  { id: 'slides', label: 'Slides', icon: 'slide', ready: true, desc: 'Presentations' }
];

export function renderAppLauncher() {
  return `
    <div class="launcher-wrapper">
      <button class="btn btn-icon ${appState.launcherOpen ? 'btn-soft' : ''}" id="btn-launcher-toggle" title="IskOrg Workspace App Launcher" aria-label="Workspace Apps">
        ${icon('grid', 16)}
      </button>
      ${appState.launcherOpen ? `
        <div class="launcher-popover" role="menu">
          <div class="launcher-header">
            <span class="text-xs font-bold" style="text-transform:uppercase;letter-spacing:0.04em;color:var(--text-muted);">IskOrg Workspace</span>
            <span class="badge badge-accent" style="font-size:10.5px;">UP Diliman SSO</span>
          </div>
          <div class="launcher-grid">
            ${WORKSPACE_APPS.map((app) => {
              const isCurrent = appState.route === app.id || (app.id === 'dashboard' && !['drive', 'chat', 'docs', 'mail', 'meet', 'sheets', 'slides'].includes(appState.route));
              return `
                <button
                  class="launcher-tile ${isCurrent && app.ready ? 'active' : ''} ${app.ready ? '' : 'upcoming'}"
                  data-launch-app="${app.id}"
                  data-ready="${app.ready}"
                  data-phase="${app.phase || ''}"
                  data-label="${escapeHtml(app.label)}"
                >
                  <div class="launcher-icon-box">${icon(app.icon, 20)}</div>
                  <div class="text-xs font-semibold mt-1">${escapeHtml(app.label)}</div>
                  <div class="text-xs text-muted" style="font-size:10.5px;">${app.ready ? escapeHtml(app.desc) : `Phase ${app.phase}`}</div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

export function bindAppLauncherEvents() {
  document.getElementById('btn-launcher-toggle')?.addEventListener('click', (e) => {
    e.stopPropagation();
    appState.launcherOpen = !appState.launcherOpen;
    appState.notifOpen = false;
    notify();
  });

  document.querySelectorAll('[data-launch-app]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const appId = btn.getAttribute('data-launch-app');
      const ready = btn.getAttribute('data-ready') === 'true';
      const phase = btn.getAttribute('data-phase');
      const label = btn.getAttribute('data-label');

      appState.launcherOpen = false;
      if (ready) {
        appState.route = appId;
        if (appId === 'chat') {
          appState.chatMessagesChannelId = null;
        } else if (appId === 'docs') {
          appState.docsList = null;
          appState.activeDocData = null;
        } else if (appId === 'mail') {
          appState.mailList = null;
          appState.activeMailDetail = null;
        } else if (appId === 'meet') {
          appState.meetRooms = null;
        } else if (appId === 'sheets') {
          appState.sheetsList = null;
          appState.activeSheetData = null;
        } else if (appId === 'slides') {
          appState.slidesList = null;
          appState.activeSlideData = null;
        }
        notify();
      } else {
        notify();
        showToast(`${label} is scheduled for Phase ${phase}. Confirm to proceed after Drive review.`, 'warning');
      }
    });
  });
}
