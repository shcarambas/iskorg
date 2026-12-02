// Centralized state store, API client, and RBAC permission helpers

export const appState = {
  screen: 'landing', // 'landing' | 'app'
  route: 'dashboard', // 'dashboard' | 'calendar' | 'partnerships' | 'libraries' | 'budgets' | 'profile' | 'admin' | 'drive'
  sidebarCollapsed: false,
  mobileMenuOpen: false,
  currentUserId: 'u-maya',
  execomView: 'master', // 'master' | departmentId
  notifOpen: false,
  launcherOpen: false,
  data: null,
  selectedFolderId: null,
  calendarMode: 'month', // 'month' | 'list' | 'dept'
  calendarDeptId: null,
  calendarMemberFilter: 'all',
  memberSearch: '',
  memberDeptFilter: 'All',
  memberStatusFilter: 'All',
  orgAppLookupQuery: '',
  orgAppLookupResults: null,
  partnerSearch: '',
  partnerStageFilter: 'All',
  partnerProjectFilter: 'All',
  driveView: 'all', // 'all' | 'my' | 'shared' | 'starred' | 'trash'
  driveFolderId: null,
  driveKindFilter: 'all',
  driveSearch: '',
  driveLayout: 'list', // 'list' | 'grid'
  driveData: null,
  chatChannels: null,
  activeChatChannelId: null,
  chatMessages: [],
  chatMessagesChannelId: null,
  chatLoading: false,
  chatUnreadTotal: 0,
  chatTypingByChannel: {},
  chatPendingAttachments: [],
  chatDraft: '',
  docsList: null,
  docsLoading: false,
  activeDocId: null,
  activeDocData: null,
  mailFolder: 'inbox',
  mailSearch: '',
  mailList: null,
  mailLoading: false,
  mailCounts: null,
  mailUnreadTotal: 0,
  activeMailId: null,
  activeMailDetail: null,
  meetRooms: null,
  meetLoading: false,
  meetJitsiDomain: 'meet.jit.si',
  activeMeetId: null,
  activeMeetRoom: null,
  meetInCall: false,
  meetMuted: false,
  meetCameraOn: false,
  meetScreenSharing: false,
  meetUseJitsiIframe: false,
  pendingMeetCode: new URLSearchParams(window.location.search).get('meet') || null,
  sheetsList: null,
  sheetsLoading: false,
  activeSheetId: null,
  activeSheetData: null,
  slidesList: null,
  slidesLoading: false,
  activeSlideFileId: null,
  activeSlideData: null,
  activeSlideIndex: 0,
  activeSlideElementId: null
};

let listeners = [];

export function subscribe(fn) {
  listeners.push(fn);
}

export function notify() {
  applyDepartmentTheme();
  listeners.forEach((fn) => fn());
}

export function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `<div style="flex:1">${escapeHtml(message)}</div>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3600);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatPeso(amount) {
  return '₱' + Number(amount || 0).toLocaleString('en-PH');
}

export function getCurrentUser() {
  if (!appState.data) return null;
  return appState.data.members.find((m) => m.id === appState.currentUserId) || appState.data.members[0];
}

export function getDepartment(deptId) {
  return appState.data?.departments.find((d) => d.id === deptId) || null;
}

export function getMember(memberId) {
  return appState.data?.members.find((m) => m.id === memberId) || null;
}

export function getEvent(eventId) {
  return appState.data?.events.find((e) => e.id === eventId) || null;
}

export function getPartnerProjects(partner) {
  const eventIds = Array.isArray(partner?.projectIds) ? partner.projectIds : [];
  const events = eventIds.map((id) => getEvent(id)).filter(Boolean);
  const customProject = String(partner?.customProject || '').trim();
  const labels = events.map((ev) => ev.title);
  if (customProject) labels.push(customProject);
  return { eventIds, events, customProject, labels };
}

export function getActiveThemeDeptId() {
  const user = getCurrentUser();
  if (!user) return 'master';
  if (user.isOffboarded) return 'master';
  if (user.role === 'president' || user.role === 'execom') {
    return appState.execomView || 'master';
  }
  return user.departmentId || 'master';
}

export function applyDepartmentTheme() {
  const user = getCurrentUser();
  const inApp = appState.screen === 'app' && user && !user.isOffboarded;
  const theme = inApp ? getActiveThemeDeptId() : 'master';
  document.documentElement.setAttribute('data-dept-theme', theme);

  if (inApp && user.darkMode) {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }

  if (inApp && user.customBgColor) {
    document.documentElement.style.setProperty('--bg-page', user.customBgColor);
  } else {
    document.documentElement.style.removeProperty('--bg-page');
  }
}

export function renderAvatar(member, extraClass = '', style = '') {
  const cls = extraClass ? `avatar ${extraClass}` : 'avatar';
  const styleAttr = style ? ` style="${style}"` : '';
  if (member?.avatarUrl) {
    return `<span class="${cls}"${styleAttr}><img src="${escapeHtml(member.avatarUrl)}" alt="${escapeHtml(member.name || 'Avatar')}" class="avatar-img" /></span>`;
  }
  return `<span class="${cls}"${styleAttr}>${escapeHtml(member?.avatarInitials || '?')}</span>`;
}

export const PRESENCE_OPTIONS = [
  { key: 'active', label: 'Active Now', color: '#10b981' },
  { key: 'busy', label: 'Busy', color: '#ef4444' },
  { key: 'away', label: 'Away', color: '#f59e0b' },
  { key: 'offline', label: 'Offline', color: '#94a3b8' }
];

export function getPresenceMeta(member) {
  if (!member || member.isOffboarded) {
    return PRESENCE_OPTIONS[3];
  }
  const key = member.presenceStatus || 'active';
  return PRESENCE_OPTIONS.find((o) => o.key === key) || PRESENCE_OPTIONS[0];
}

export function renderPresenceBadge(member, showCustom = true) {
  const meta = getPresenceMeta(member);
  const custom = showCustom && member?.customStatus ? ` · ${escapeHtml(member.customStatus)}` : '';
  return `<span class="badge" style="gap:5px;max-width:100%;"><span class="presence-dot" style="background:${meta.color};"></span><span class="truncate">${escapeHtml(meta.label)}${custom}</span></span>`;
}

// RBAC Helpers
export function hasGrant(user, resourceType, resourceId) {
  if (!user || !appState.data?.accessGrants) return false;
  return appState.data.accessGrants.some(
    (g) => g.memberId === user.id && g.resourceType === resourceType && g.resourceId === resourceId
  );
}

export function isOverallPresident(user) {
  return Boolean(user && !user.isOffboarded && user.role === 'president');
}

export function isOrgLeader(user) {
  return Boolean(user && !user.isOffboarded && (user.role === 'president' || user.role === 'execom'));
}

export function isExecom(user) {
  return isOrgLeader(user);
}

export function isDeptPresident(user) {
  return Boolean(user && !user.isOffboarded && user.role === 'dept_president');
}

export function canEditDepartmentField(actor, targetMember) {
  if (!actor || actor.isOffboarded || !targetMember) return false;
  if (isOrgLeader(actor)) return true;
  if (actor.role === 'dept_president' && actor.departmentId === targetMember.departmentId) return true;
  return false;
}

export function canAccessFolder(user, folder) {
  if (!user || user.isOffboarded) return false;
  if (isOrgLeader(user)) return true;
  if (!folder.restrictedToDept) return true;
  if (user.departmentId === folder.departmentId) return true;
  if (hasGrant(user, 'library_folder', folder.id)) return true;
  // Also allow if granted access to any file inside that folder
  const files = (appState.data?.libraryFiles || []).filter((f) => f.folderId === folder.id);
  if (files.some((f) => hasGrant(user, 'library_file', f.id))) return true;
  return false;
}

export function canAccessFile(user, file) {
  if (!user || user.isOffboarded) return false;
  if (isOrgLeader(user)) return true;
  if (hasGrant(user, 'library_file', file.id)) return true;
  const folder = (appState.data?.libraryFolders || []).find((f) => f.id === file.folderId);
  if (folder && !folder.restrictedToDept && !file.confidential) return true;
  if (user.departmentId === file.departmentId) return true;
  return false;
}

export function canAccessBudgets(user) {
  if (!user || user.isOffboarded) return false;
  if (isOrgLeader(user)) return true;
  if (user.departmentId === 'finance') return true;
  return false;
}

export function canAccessPartnerships(user) {
  if (!user || user.isOffboarded) return false;
  if (isOrgLeader(user)) return true;
  if (user.departmentId === 'marketing') return true;
  return false;
}

export function canViewDeptBudget(user, _deptId) {
  return canAccessBudgets(user);
}

export function canViewEventBudget(user, _event) {
  return canAccessBudgets(user);
}

export function canViewPartnerMoa(user, _partner) {
  return canAccessPartnerships(user);
}

export function canNudgeTask(user, task) {
  if (!user || user.isOffboarded) return false;
  if (isOrgLeader(user)) return true;
  if (user.role === 'dept_president' && user.departmentId === task.departmentId) return true;
  return false;
}

export function getRoleLabel(role) {
  if (role === 'president' || role === 'execom') return 'President';
  if (role === 'dept_president') return 'Assistant Vice President';
  return 'General Member';
}

export function getRoleBadgeLabel(member) {
  if (!member) return 'Member';
  if (member.isOffboarded) return 'Offboarded Alumni';
  if (member.role === 'president' || member.role === 'execom') return 'President';
  if (member.role === 'dept_president') return 'AVP';
  return 'Member';
}

export function getMemberScopeLabel(member) {
  if (!member || !member.departmentId || member.role === 'president') return '';
  return getDepartment(member.departmentId)?.shortName || '';
}

const PROFILE_PREFS_KEY = 'iskorg_profile_prefs_v1';

function loadLocalProfilePrefs() {
  try {
    return JSON.parse(localStorage.getItem(PROFILE_PREFS_KEY) || '{}') || {};
  } catch (_) {
    return {};
  }
}

function saveLocalProfilePref(memberId, patch) {
  try {
    const all = loadLocalProfilePrefs();
    all[memberId] = { ...(all[memberId] || {}), ...patch };
    localStorage.setItem(PROFILE_PREFS_KEY, JSON.stringify(all));
  } catch (_) {
    // Ignore storage quota errors
  }
}

function applyLocalProfilePrefs(data) {
  if (!data?.members) return data;
  const all = loadLocalProfilePrefs();
  data.members.forEach((m) => {
    const local = all[m.id];
    if (!local) return;
    if (m.nickname === undefined && local.nickname !== undefined) m.nickname = local.nickname;
    if (m.darkMode === undefined && local.darkMode !== undefined) m.darkMode = local.darkMode;
    if (m.customBgColor === undefined && local.customBgColor !== undefined) m.customBgColor = local.customBgColor;
    if (m.avatarUrl === undefined && local.avatarUrl !== undefined) m.avatarUrl = local.avatarUrl;
    if (m.presenceStatus === undefined && local.presenceStatus !== undefined) m.presenceStatus = local.presenceStatus;
    if (m.customStatus === undefined && local.customStatus !== undefined) m.customStatus = local.customStatus;
  });
  return data;
}

export async function parseJsonResponse(res, endpoint = '') {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (_) {
    const looksLikeHtml = /^\s*</.test(text);
    if (looksLikeHtml) {
      throw new Error(`API route ${endpoint || res.url} is not active yet. Please restart the server (./start.sh or start.bat) and refresh.`);
    }
    throw new Error('Unexpected server response format.');
  }
}

// API Calls
export async function fetchState() {
  const res = await fetch('/api/state');
  const data = await parseJsonResponse(res, '/api/state');
  appState.data = applyLocalProfilePrefs(data);
  if (!appState.selectedFolderId && appState.data.libraryFolders.length > 0) {
    appState.selectedFolderId = appState.data.libraryFolders[0].id;
  }
  notify();
}

export async function apiRequest(method, endpoint, payload = null) {
  const opts = {
    method,
    headers: {
      'X-Actor-Id': appState.currentUserId || ''
    }
  };
  if (payload !== null && method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(payload);
  }
  const res = await fetch(endpoint, opts);
  const json = await parseJsonResponse(res, endpoint);
  if (!res.ok) {
    throw new Error(json.error || 'Request failed');
  }
  if (json.state) {
    appState.data = applyLocalProfilePrefs(json.state);
    notify();
  }
  return json;
}

export async function apiPost(endpoint, payload = {}) {
  return apiRequest('POST', endpoint, payload);
}

export async function saveProfilePreferences(patch) {
  const user = getCurrentUser();
  if (!user) return;

  const normalized = {};
  if ('nickname' in patch) normalized.nickname = String(patch.nickname || '').trim() || null;
  if ('darkMode' in patch) normalized.darkMode = Boolean(patch.darkMode);
  if ('customBgColor' in patch) normalized.customBgColor = String(patch.customBgColor || '').trim() || null;
  if ('avatarUrl' in patch) normalized.avatarUrl = String(patch.avatarUrl || '').trim() || null;
  if ('presenceStatus' in patch) normalized.presenceStatus = String(patch.presenceStatus || 'active').trim();
  if ('customStatus' in patch) normalized.customStatus = String(patch.customStatus || '').trim() || null;

  saveLocalProfilePref(user.id, normalized);

  try {
    await apiPost('/api/members/profile', patch);
  } catch (err) {
    // If the server hasn't been restarted yet, apply locally so personalization still works immediately
    if (String(err?.message || '').includes('not active yet') || String(err?.message || '').includes('not found')) {
      Object.assign(user, normalized);
      notify();
      return;
    }
    throw err;
  }
}
