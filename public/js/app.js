import { bindAppLauncherEvents, renderAppLauncher } from './components/appLauncher.js';
import { icon } from './icons.js';
import { loadChatChannels, loadChatMessages } from './modules/chat/api.js';
import { bindChatEvents, renderChat } from './modules/chat/view.js';
import { connectWorkspaceSocket, disconnectWorkspaceSocket } from './modules/chat/wsClient.js';
import { loadDoc, loadDocsList } from './modules/docs/api.js';
import { unmountDocEditor } from './modules/docs/editor.js';
import { bindDocsEvents, renderDocs } from './modules/docs/view.js';
import { loadMailFolder } from './modules/mail/api.js';
import { bindMailEvents, renderMail } from './modules/mail/view.js';
import { joinMeetRoom, loadMeetRooms } from './modules/meet/api.js';
import { unmountMeetStage } from './modules/meet/jitsiEmbed.js';
import { bindMeetEvents, renderMeet } from './modules/meet/view.js';
import { loadSheet, loadSheetsList } from './modules/sheets/api.js';
import { bindSheetsEvents, renderSheets } from './modules/sheets/view.js';
import { loadSlideDeck, loadSlidesList } from './modules/slides/api.js';
import { bindSlidesEvents, renderSlides } from './modules/slides/view.js';
import { openUnifiedSearchModal } from './modules/search/searchModal.js';
import { loadDriveItems } from './modules/drive/api.js';
import { bindDriveEvents, renderDrive } from './modules/drive/view.js';
import {
  apiPost,
  appState,
  canAccessBudgets,
  canAccessPartnerships,
  escapeHtml,
  fetchState,
  getActiveThemeDeptId,
  getCurrentUser,
  getDepartment,
  getMemberScopeLabel,
  getPresenceMeta,
  getRoleBadgeLabel,
  getRoleLabel,
  isOrgLeader,
  notify,
  PRESENCE_OPTIONS,
  renderAvatar,
  saveProfilePreferences,
  showToast,
  subscribe
} from './state.js';
import { bindAdminEvents, renderAdmin } from './views/admin.js';
import { bindBudgetsEvents, renderBudgets } from './views/budgets.js';
import { bindCalendarEvents, renderCalendar } from './views/calendar.js';
import { bindDashboardEvents, renderDashboard } from './views/dashboard.js';
import { bindLandingEvents, renderLanding } from './views/landing.js';
import { bindLibrariesEvents, renderLibraries } from './views/libraries.js';
import { bindMembersEvents, renderMembers } from './views/members.js';
import { bindPartnershipsEvents, renderPartnerships } from './views/partnerships.js';
import { bindProfileEvents, renderProfile } from './views/profile.js';
import { bindRegistrationEvents, renderRegistration } from './views/register.js';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar' },
  { id: 'partnerships', label: 'Partnerships', icon: 'handshake' },
  { id: 'libraries', label: 'Shared Libraries', icon: 'folder' },
  { id: 'budgets', label: 'Budgets', icon: 'wallet' },
  { id: 'members', label: 'Members', icon: 'users' },
  { id: 'admin', label: 'Admin Controls', icon: 'shield' }
];

const WORKSPACE_NAV = [
  { id: 'drive', label: 'Drive', icon: 'drive' },
  { id: 'chat', label: 'Chat', icon: 'chat' },
  { id: 'docs', label: 'Docs', icon: 'doc' },
  { id: 'sheets', label: 'Sheets', icon: 'sheet' },
  { id: 'slides', label: 'Slides', icon: 'slide' },
  { id: 'mail', label: 'Mail', icon: 'mail' },
  { id: 'meet', label: 'Meet', icon: 'meet' }
];

function renderOffboardedScreen(user) {
  return `
    <div class="card card-body" style="max-width:560px;margin:48px auto;text-align:center;padding:36px;">
      <div style="width:54px;height:54px;margin:0 auto 14px;border-radius:14px;background:var(--danger-soft);color:var(--danger);border:1px solid var(--danger-border);display:flex;align-items:center;justify-content:center;">
        ${icon('lock', 24)}
      </div>
      <span class="badge badge-danger mb-2">Account Offboarded · Access Revoked</span>
      <h2 class="text-xl font-bold" style="margin:6px 0;">Access Revoked for ${escapeHtml(user.name)}</h2>
      <p class="text-sm text-secondary" style="margin-bottom:18px;">
        This account was offboarded on <strong>${escapeHtml(user.offboardedAt || 'Turnover')}</strong>. All document, budget, and CRM system permissions have been immediately revoked, while historical task and partnership logs remain preserved for incoming officers.
      </p>
      <div class="flex justify-center gap-2" style="justify-content:center;">
        <button class="btn btn-primary" id="btn-switch-back-execom">Switch Back to President Session</button>
        <button class="btn" id="btn-go-landing">Return to Login Portal</button>
      </div>
    </div>
  `;
}

function renderAppShell() {
  const data = appState.data;
  const user = getCurrentUser();
  const userDept = getDepartment(user.departmentId);
  const activeTheme = getActiveThemeDeptId();
  const themeDept = activeTheme === 'master' ? null : getDepartment(activeTheme);

  const myNotifications = (data.notifications || []).filter((n) => n.recipientId === user.id);
  const unreadCount = myNotifications.filter((n) => !n.read).length;
  const pendingARCount = (data.accessRequests || []).filter((r) => r.status === 'Pending').length;

  let pageHtml = '';
  if (user.isOffboarded) {
    pageHtml = renderOffboardedScreen(user);
  } else {
    switch (appState.route) {
      case 'calendar':
        pageHtml = renderCalendar();
        break;
      case 'partnerships':
        pageHtml = renderPartnerships();
        break;
      case 'libraries':
        pageHtml = renderLibraries();
        break;
      case 'budgets':
        pageHtml = renderBudgets();
        break;
      case 'members':
        pageHtml = renderMembers();
        break;
      case 'profile':
        pageHtml = renderProfile();
        break;
      case 'admin':
        pageHtml = renderAdmin();
        break;
      case 'drive':
        pageHtml = renderDrive();
        break;
      case 'chat':
        pageHtml = renderChat();
        break;
      case 'docs':
        pageHtml = renderDocs();
        break;
      case 'mail':
        pageHtml = renderMail();
        break;
      case 'meet':
        pageHtml = renderMeet();
        break;
      case 'sheets':
        pageHtml = renderSheets();
        break;
      case 'slides':
        pageHtml = renderSlides();
        break;
      case 'dashboard':
      default:
        pageHtml = renderDashboard();
        break;
    }
  }

  return `
    <div class="app-shell">
      ${appState.mobileMenuOpen ? '<div class="mobile-sidebar-backdrop" id="mobile-sidebar-backdrop"></div>' : ''}
      <aside class="sidebar ${appState.sidebarCollapsed ? 'collapsed' : ''} ${appState.mobileMenuOpen ? 'mobile-open' : ''}">
        <div class="sidebar-brand">
          <div class="brand-mark">
            <img src="/assets/logo-icon.png" alt="IskOrg" class="brand-logo-img" />
            <div class="brand-text truncate">
              <div class="font-bold text-sm truncate">IskOrg</div>
              <div class="text-xs text-muted truncate">${escapeHtml(data.organization.shortName)} · ${escapeHtml(data.organization.academicYear)}</div>
            </div>
          </div>
          <button class="btn btn-ghost btn-icon" id="btn-toggle-sidebar" title="Toggle sidebar">
            ${icon('sidebar', 16)}
          </button>
        </div>

        <nav class="sidebar-nav">
          <div class="nav-section-label">Org Hub</div>
          ${NAV_ITEMS.map((item) => {
            const isActive = appState.route === item.id;
            let badgeHtml = '';
            if (item.id === 'admin' && pendingARCount > 0 && (isOrgLeader(user) || user.role === 'dept_president')) {
              badgeHtml = `<span class="nav-badge">${pendingARCount}</span>`;
            } else if (item.id === 'budgets' && !canAccessBudgets(user)) {
              badgeHtml = `<span class="nav-label" style="margin-left:auto;opacity:0.65;">${icon('lock', 12)}</span>`;
            } else if (item.id === 'partnerships' && !canAccessPartnerships(user)) {
              badgeHtml = `<span class="nav-label" style="margin-left:auto;opacity:0.65;">${icon('lock', 12)}</span>`;
            }
            return `
              <button class="nav-item ${isActive ? 'active' : ''}" data-route="${item.id}" title="${escapeHtml(item.label)}">
                ${icon(item.icon, 16)}
                <span class="nav-label">${escapeHtml(item.label)}</span>
                ${badgeHtml}
              </button>
            `;
          }).join('')}
          <div class="nav-section-label">Workspace</div>
          ${WORKSPACE_NAV.map((item) => {
            const isActive = appState.route === item.id;
            let badge = '';
            if (item.id === 'chat' && appState.chatUnreadTotal > 0) {
              badge = `<span class="nav-badge">${appState.chatUnreadTotal}</span>`;
            } else if (item.id === 'mail' && appState.mailUnreadTotal > 0) {
              badge = `<span class="nav-badge">${appState.mailUnreadTotal}</span>`;
            }
            return `
              <button class="nav-item ${isActive ? 'active' : ''}" data-route="${item.id}" title="${escapeHtml(item.label)}">
                ${icon(item.icon, 16)}
                <span class="nav-label">${escapeHtml(item.label)}</span>
                ${badge}
              </button>
            `;
          }).join('')}
        </nav>

        <div class="sidebar-footer">
          <div class="flex items-center gap-2">
            ${renderAvatar(user)}
            <div class="sidebar-footer-text truncate">
              <div class="text-xs font-semibold truncate">${escapeHtml(user.nickname || user.name)}</div>
              <div class="text-xs text-muted truncate">${getMemberScopeLabel(user) ? `${escapeHtml(getMemberScopeLabel(user))} · ` : ''}${escapeHtml(getRoleBadgeLabel(user))}</div>
            </div>
          </div>
          <button class="btn btn-sm w-full sidebar-footer-text ${appState.route === 'profile' ? 'btn-soft' : ''}" data-route="profile">
            ${icon('user', 13)} View Profile
          </button>
          ${!user.isOffboarded ? `
            <div class="sidebar-footer-text" style="display:flex;align-items:center;gap:6px;margin:2px 0;">
              <span class="presence-dot" style="background:${getPresenceMeta(user).color};"></span>
              <select id="sidebar-presence-select" class="select" style="height:26px;font-size:11px;padding:2px 6px;flex:1;" title="${escapeHtml(user.customStatus || 'Set availability status')}">
                ${PRESENCE_OPTIONS.map((opt) => `<option value="${opt.key}" ${getPresenceMeta(user).key === opt.key ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
              </select>
            </div>
            ${user.customStatus ? `<div class="sidebar-footer-text text-xs text-muted truncate" title="${escapeHtml(user.customStatus)}">${escapeHtml(user.customStatus)}</div>` : ''}
          ` : ''}
          <button class="btn btn-sm w-full sidebar-footer-text" id="btn-sign-out">
            ${icon('logout', 13)} Sign Out
          </button>
        </div>
      </aside>

      <div class="main-column">
        <header class="topbar">
          <div class="topbar-left">
            <button class="btn btn-ghost btn-icon mobile-menu-btn" id="btn-mobile-menu" aria-label="Open navigation menu" title="Menu">
              ${icon('sidebar', 18)}
            </button>
            <span class="dept-pill badge-accent">
              ${themeDept ? escapeHtml(themeDept.name) : 'All Departments'}
            </span>
            <span class="text-xs text-muted truncate topbar-user-meta" style="display:inline-flex;align-items:center;gap:6px;">
              Logged in as <strong>${escapeHtml(user.name)}</strong>${user.nickname ? ` ("${escapeHtml(user.nickname)}")` : ''} (${escapeHtml(user.roleTitle)})
            </span>
          </div>

          <div class="topbar-right">
            <button class="btn btn-sm search-trigger-btn" id="btn-unified-search" title="Unified Search across Drive, Mail, Chat, Meet & Org Hub (Cmd+K)">
              ${icon('search', 14)}
              <span>Search</span>
              <kbd class="kbd-hint">⌘K</kbd>
            </button>

            <div class="role-switcher-box" title="Test how UI theme, layout, and RBAC permissions adapt across roles & departments">
              <label for="role-switcher-select">Role &amp; Dept Switcher</label>
              <select id="role-switcher-select" class="role-switcher-select">
                ${data.members.map((m) => {
                  const scope = getMemberScopeLabel(m);
                  const r = getRoleBadgeLabel(m);
                  return `<option value="${m.id}" ${m.id === user.id ? 'selected' : ''}>${escapeHtml(m.name)}${scope ? ` — ${escapeHtml(scope)}` : ''} (${r})</option>`;
                }).join('')}
              </select>
            </div>

            <button class="btn btn-icon" id="btn-topbar-dark-mode" title="${user.darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}" aria-label="Toggle dark mode">
              ${user.darkMode ? icon('sun', 16) : icon('moon', 16)}
            </button>

            <div class="notif-wrapper">
              <button class="btn btn-icon" id="btn-notif-toggle" aria-label="Notifications">
                ${icon('bell', 16)}
                ${unreadCount > 0 ? `<span class="notif-dot"></span>` : ''}
              </button>
              ${appState.notifOpen ? `
                <div class="notif-popover">
                  <div class="card-header" style="padding:12px 14px;">
                    <span class="text-sm font-bold">Notifications (${unreadCount} unread)</span>
                    <button class="btn btn-ghost btn-sm" id="btn-mark-read">Mark all read</button>
                  </div>
                  <div style="padding:10px 14px;" class="flex-col gap-2">
                    ${myNotifications.length === 0 ? `<div class="text-xs text-muted" style="padding:12px 0;">No notifications for ${escapeHtml(user.name)}.</div>` : myNotifications.map((n) => {
                      const typeLabel = n.type === 'chat_mention' ? 'Mention' : n.type === 'new_mail' ? 'Mail' : n.type === 'meet_invite' ? 'Meet' : n.type === 'drive_share' ? 'Drive' : n.type === 'access_request' ? 'Access' : n.type === 'nudge' ? 'Nudge' : 'System';
                      return `
                      <div class="card" style="padding:10px;background:${n.read ? 'var(--bg-surface)' : 'var(--accent-soft)'};border-color:${n.read ? 'var(--border)' : 'var(--accent-border)'};">
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-xs font-bold">${escapeHtml(n.title)}</span>
                          <div class="flex items-center gap-1" style="flex-shrink:0;">
                            <span class="badge" style="font-size:9.5px;">${typeLabel}</span>
                            ${!n.read ? `<span class="badge badge-accent" style="font-size:10px;">New</span>` : ''}
                          </div>
                        </div>
                        <div class="text-xs text-secondary mt-1">${escapeHtml(n.message)}</div>
                      </div>
                    `;
                    }).join('')}
                  </div>
                </div>
              ` : ''}
            </div>

            ${renderAppLauncher()}
          </div>
        </header>

        <main class="page-content">
          ${pageHtml}
        </main>
      </div>
    </div>
  `;
}

function bindAppShellEvents() {
  const user = getCurrentUser();

  document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
    appState.mobileMenuOpen = !appState.mobileMenuOpen;
    notify();
  });

  document.getElementById('mobile-sidebar-backdrop')?.addEventListener('click', () => {
    appState.mobileMenuOpen = false;
    notify();
  });

  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
    if (window.innerWidth <= 768) {
      appState.mobileMenuOpen = false;
    } else {
      appState.sidebarCollapsed = !appState.sidebarCollapsed;
    }
    notify();
  });

  document.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextRoute = btn.getAttribute('data-route');
      if (appState.route === 'docs' && nextRoute !== 'docs') {
        unmountDocEditor();
      }
      if (appState.route === 'meet' && nextRoute !== 'meet') {
        unmountMeetStage();
      }
      appState.route = nextRoute;
      appState.notifOpen = false;
      appState.launcherOpen = false;
      appState.mobileMenuOpen = false;
      if (appState.route === 'drive') {
        appState.driveData = null;
      } else if (appState.route === 'chat') {
        appState.chatChannels = null;
        appState.chatMessagesChannelId = null;
      } else if (appState.route === 'docs') {
        appState.docsList = null;
        appState.activeDocData = null;
      } else if (appState.route === 'mail') {
        appState.mailList = null;
        appState.activeMailDetail = null;
      } else if (appState.route === 'meet') {
        appState.meetRooms = null;
      } else if (appState.route === 'sheets') {
        appState.sheetsList = null;
        appState.activeSheetData = null;
      } else if (appState.route === 'slides') {
        appState.slidesList = null;
        appState.activeSlideData = null;
      }
      notify();
    });
  });

  document.getElementById('role-switcher-select')?.addEventListener('change', async (e) => {
    const nextId = e.target.value;
    const nextUser = appState.data.members.find((m) => m.id === nextId);
    unmountDocEditor();
    unmountMeetStage();
    appState.currentUserId = nextId;
    appState.execomView = isOrgLeader(nextUser) ? 'master' : nextUser?.departmentId || 'master';
    appState.notifOpen = false;
    appState.launcherOpen = false;
    appState.driveData = null;
    appState.driveFolderId = null;
    appState.chatChannels = null;
    appState.activeChatChannelId = null;
    appState.chatMessages = [];
    appState.chatMessagesChannelId = null;
    appState.chatUnreadTotal = 0;
    appState.docsList = null;
    appState.activeDocData = null;
    appState.mailList = null;
    appState.mailFolder = 'inbox';
    appState.mailCounts = null;
    appState.mailUnreadTotal = 0;
    appState.activeMailId = null;
    appState.activeMailDetail = null;
    appState.meetRooms = null;
    appState.activeMeetId = null;
    appState.activeMeetRoom = null;
    appState.meetInCall = false;
    appState.sheetsList = null;
    appState.activeSheetData = null;
    appState.slidesList = null;
    appState.activeSlideData = null;
    const nextDeptName = getDepartment(nextUser?.departmentId)?.name;
    showToast(
      nextUser?.isOffboarded
        ? `Switched to offboarded alumni (${nextUser.name}) — Access Revoked.`
        : `Switched to ${nextUser?.name}${nextDeptName ? ` · ${nextDeptName}` : ''} (${getRoleLabel(nextUser?.role)})`
    );
    await fetchState();
    connectWorkspaceSocket();
    if (appState.route === 'drive' && !nextUser?.isOffboarded) {
      loadDriveItems();
    } else if (appState.route === 'chat' && !nextUser?.isOffboarded) {
      loadChatChannels().then(() => {
        if (appState.activeChatChannelId) loadChatMessages(appState.activeChatChannelId);
      });
    } else if (appState.route === 'docs' && !nextUser?.isOffboarded) {
      loadDocsList().then(() => {
        if (appState.activeDocId) loadDoc(appState.activeDocId);
      });
    } else if (appState.route === 'mail' && !nextUser?.isOffboarded) {
      loadMailFolder(appState.mailFolder || 'inbox');
    } else if (appState.route === 'meet' && !nextUser?.isOffboarded) {
      loadMeetRooms();
    } else if (appState.route === 'sheets' && !nextUser?.isOffboarded) {
      loadSheetsList().then(() => {
        if (appState.activeSheetId) loadSheet(appState.activeSheetId);
      });
    } else if (appState.route === 'slides' && !nextUser?.isOffboarded) {
      loadSlidesList().then(() => {
        if (appState.activeSlideFileId) loadSlideDeck(appState.activeSlideFileId);
      });
    } else if (!nextUser?.isOffboarded) {
      loadChatChannels();
      loadMailFolder('inbox');
    }
  });

  document.getElementById('btn-notif-toggle')?.addEventListener('click', () => {
    appState.notifOpen = !appState.notifOpen;
    appState.launcherOpen = false;
    notify();
  });

  document.getElementById('btn-topbar-dark-mode')?.addEventListener('click', async () => {
    try {
      await saveProfilePreferences({ darkMode: !user.darkMode });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('sidebar-presence-select')?.addEventListener('change', async (e) => {
    try {
      await saveProfilePreferences({ presenceStatus: e.target.value });
      showToast('Status updated.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-unified-search')?.addEventListener('click', () => {
    openUnifiedSearchModal();
  });

  bindAppLauncherEvents();

  document.getElementById('btn-mark-read')?.addEventListener('click', async () => {
    try {
      await apiPost('/api/notifications/read', {});
      appState.notifOpen = false;
      notify();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-sign-out')?.addEventListener('click', () => {
    appState.screen = 'landing';
    appState.notifOpen = false;
    appState.mobileMenuOpen = false;
    disconnectWorkspaceSocket();
    notify();
  });

  document.getElementById('btn-switch-back-execom')?.addEventListener('click', () => {
    appState.currentUserId = 'u-maya';
    appState.execomView = 'master';
    notify();
  });

  document.getElementById('btn-go-landing')?.addEventListener('click', () => {
    appState.screen = 'landing';
    notify();
  });

  if (!user.isOffboarded) {
    switch (appState.route) {
      case 'calendar':
        bindCalendarEvents();
        break;
      case 'partnerships':
        bindPartnershipsEvents();
        break;
      case 'libraries':
        bindLibrariesEvents();
        break;
      case 'budgets':
        bindBudgetsEvents();
        break;
      case 'members':
        bindMembersEvents();
        break;
      case 'profile':
        bindProfileEvents();
        break;
      case 'admin':
        bindAdminEvents();
        break;
      case 'drive':
        bindDriveEvents();
        break;
      case 'chat':
        bindChatEvents();
        break;
      case 'docs':
        bindDocsEvents();
        break;
      case 'mail':
        bindMailEvents();
        break;
      case 'meet':
        bindMeetEvents();
        break;
      case 'sheets':
        bindSheetsEvents();
        break;
      case 'slides':
        bindSlidesEvents();
        break;
      case 'dashboard':
      default:
        bindDashboardEvents();
        break;
    }
  }
}

function render() {
  const root = document.getElementById('root');
  if (!root) return;
  if (!appState.data) {
    root.innerHTML = `<div style="padding:48px;text-align:center;" class="text-muted">Loading UP Diliman IskOrg workspace...</div>`;
    return;
  }

  if (appState.screen === 'landing') {
    disconnectWorkspaceSocket();
    root.innerHTML = renderLanding();
    bindLandingEvents();
  } else if (appState.screen === 'register') {
    disconnectWorkspaceSocket();
    root.innerHTML = renderRegistration();
    bindRegistrationEvents();
  } else {
    connectWorkspaceSocket();
    if (appState.pendingMeetCode && !getCurrentUser()?.isOffboarded) {
      const code = appState.pendingMeetCode;
      appState.pendingMeetCode = null;
      appState.route = 'meet';
      joinMeetRoom(code).catch((err) => showToast(err.message, 'error'));
    }
    if (appState.chatChannels === null && !appState.chatLoading && !getCurrentUser()?.isOffboarded) {
      loadChatChannels();
    }
    if (appState.mailList === null && !appState.mailLoading && !getCurrentUser()?.isOffboarded) {
      loadMailFolder(appState.mailFolder || 'inbox');
    }
    root.innerHTML = renderAppShell();
    bindAppShellEvents();
  }
}

subscribe(render);
fetchState();

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && appState.screen === 'app' && !getCurrentUser()?.isOffboarded) {
    e.preventDefault();
    openUnifiedSearchModal();
  }
});
