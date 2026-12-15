// Popup script for SuShe Online extension
// Renders background-owned extension state.

const { ACTIONS, STORAGE_KEYS } = globalThis.ExtensionConstants;
const {
  detectSusheOrigin,
  normalizeApiUrl,
  sendCheckedMessage,
  sortListYears,
} = globalThis.SharedUtils;
const { accessDeniedMessage, serverHost, signInWithAccess } =
  globalThis.ServerAccess;
const WATCHED_KEYS = [
  STORAGE_KEYS.AUTH_TOKEN,
  STORAGE_KEYS.API_URL,
  STORAGE_KEYS.TOKEN_EXPIRES_AT,
  STORAGE_KEYS.LISTS_LAST_FETCHED,
  STORAGE_KEYS.USER_LISTS,
];
let stateRequest = 0;
let currentApiUrl = null;
let suggestionChecked = false;
let suggestedOrigin = null;

const byId = (id) => document.getElementById(id);

function showStatus(message, type = 'info') {
  const status = document.createElement('div');
  status.className = `status ${type}`;
  status.textContent = message;
  byId('status').replaceChildren(status);
  // A taller status line must not push the footer past the popup's height.
  refitLists();
}

function showError(message) {
  showStatus(message, 'error');
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Show the controls for one popup state: 'setup' (no URL yet), 'signedOut'
 * or 'signedIn'. Lists are shown separately once they are known.
 */
function showMode(mode) {
  const signedIn = mode === 'signedIn';
  byId('setupForm').hidden = mode !== 'setup';
  byId('loginBtn').hidden = signedIn || mode === 'setup';
  byId('refreshBtn').hidden = !signedIn;
  byId('openBtn').hidden = !currentApiUrl;
  byId('logoutBtn').hidden = !signedIn;
  if (!signedIn) byId('lists').hidden = true;
}

function renderListRow(list) {
  const item = document.createElement('div');
  item.className = list.isMain ? 'list-item is-main' : 'list-item';

  const name = document.createElement('span');
  name.className = 'list-name';
  name.textContent = list.name;
  name.title = list.name;
  item.appendChild(name);

  if (list.isMain) {
    const mark = document.createElement('span');
    mark.className = 'list-main-mark';
    mark.title = 'Main list';
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', 'Main list');
    item.appendChild(mark);
  }

  const count = document.createElement('span');
  count.className = 'list-count';
  count.textContent = plural(list.count || 0, 'album');
  item.appendChild(count);
  return item;
}

// Chrome never makes a popup taller than this; the popup must fit inside.
const POPUP_MAX_HEIGHT = 600;
let expandedYear = null;
let lastGroups = null;

function renderYearGroup(year, lists, expanded) {
  const group = document.createElement('div');
  group.className = expanded ? 'list-group is-open' : 'list-group';
  const heading = document.createElement('button');
  heading.type = 'button';
  heading.className = 'list-year';
  heading.setAttribute('aria-expanded', String(expanded));
  const label = document.createElement('span');
  label.textContent = year;
  const count = document.createElement('span');
  count.className = 'list-year-count';
  count.textContent = plural(lists.length, 'list');
  heading.append(label, count);
  heading.addEventListener('click', () => {
    expandedYear = year;
    renderLists(lastGroups);
  });
  group.appendChild(heading);
  if (expanded)
    for (const list of lists) group.appendChild(renderListRow(list));
  return group;
}

function renderMore(hiddenLists) {
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'list-more';
  more.textContent = `${plural(hiddenLists, 'more list')} in SuShe Online`;
  more.addEventListener('click', openSushe);
  return more;
}

/**
 * Hide what does not fit, oldest first: whole collapsed years, then the open
 * year's last rows (never its main list). A note says how many are hidden.
 */
function fitToPopup() {
  const container = byId('listItems');
  container.querySelector('.list-more')?.remove();
  for (const element of container.querySelectorAll('[hidden]'))
    element.hidden = false;
  const overflows = () => document.body.scrollHeight > POPUP_MAX_HEIGHT;
  if (!overflows()) return;
  const groups = [...container.querySelectorAll('.list-group')];
  const collapsed = groups.filter((g) => !g.classList.contains('is-open'));
  const open = groups.find((g) => g.classList.contains('is-open'));
  const rows = open
    ? [...open.querySelectorAll('.list-item:not(.is-main)')].reverse()
    : [];
  const candidates = [
    ...collapsed.reverse().map((group) => ({
      element: group,
      count: lastGroups[group.dataset.year].length,
    })),
    ...rows.map((row) => ({ element: row, count: 1 })),
  ];
  let hidden = 0;
  const more = renderMore(0);
  container.appendChild(more);
  for (const candidate of candidates) {
    if (!overflows()) break;
    candidate.element.hidden = true;
    hidden += candidate.count;
    more.textContent = `${plural(hidden, 'more list')} in SuShe Online`;
  }
}

function renderLists(groups) {
  lastGroups = groups;
  const fragment = document.createDocumentFragment();
  // Numeric years descending, then 'Uncategorized' at the end.
  const years = sortListYears(groups);
  if (!years.includes(expandedYear)) expandedYear = years[0] ?? null;
  for (const year of years) {
    const group = renderYearGroup(year, groups[year], year === expandedYear);
    group.dataset.year = year;
    fragment.appendChild(group);
  }
  byId('listItems').replaceChildren(fragment);
  refitLists();
}

function refitLists() {
  if (lastGroups && !byId('lists').hidden) fitToPopup();
}

// Bundled fonts can arrive after the first render and change row heights.
document.fonts?.ready.then(refitLists);

// The active tab's SuShe Online origin, if it is one.
async function findOpenInstance() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.url ? detectSusheOrigin(tab.url) : null;
}

async function suggestApiUrl() {
  if (suggestionChecked) return;
  suggestionChecked = true;
  const origin = await findOpenInstance().catch(() => null);
  const input = byId('setupUrl');
  if (!origin || input.value) return;
  input.value = origin;
  suggestedOrigin = origin;
  showSuggestion();
}

function showSuggestion() {
  showStatus(
    'Found SuShe Online in your current tab. Connect to sign in with it.',
    'info'
  );
}

function renderState(response) {
  const auth = response.auth || {};
  currentApiUrl = auth.apiUrl || null;

  if (!currentApiUrl) {
    showMode('setup');
    if (suggestedOrigin) showSuggestion();
    else
      showStatus(
        'Not configured. Enter the address of your SuShe Online instance to get started.',
        'warning'
      );
    void suggestApiUrl();
    return;
  }

  if (!auth.isAuthenticated) {
    showMode('signedOut');
    if (auth.hasToken && auth.isExpired) {
      showError('Session expired. Please sign in again.');
    } else {
      showStatus('Not logged in. Sign in to add albums to your lists.');
    }
    return;
  }

  showMode('signedIn');
  if (response.count === 0) {
    byId('lists').hidden = true;
    if (response.warning) showError(response.warning);
    else
      showStatus(
        'No lists found. Create a list in SuShe Online first.',
        'warning'
      );
    return;
  }

  byId('listCount').textContent = String(response.count);
  const cacheNotice = response.stale ? ' (cached)' : '';
  showStatus(
    `Signed in · ${plural(response.count, 'list')} loaded${cacheNotice}`,
    response.stale ? 'warning' : 'success'
  );
  byId('lists').hidden = false;
  renderLists(response.lists);
}

async function loadLists() {
  const request = ++stateRequest;
  try {
    const response = await sendCheckedMessage(ACTIONS.GET_POPUP_STATE);
    if (request !== stateRequest) return;
    renderState(response);
  } catch (error) {
    if (request !== stateRequest) return;
    console.error('[Popup] Failed to load lists:', error);
    showError(error.message);
    byId('lists').hidden = true;
  }
}

function setRefreshing(refreshing) {
  const button = byId('refreshBtn');
  button.disabled = refreshing;
  button.querySelector('.g-icon').classList.toggle('g-spin', refreshing);
  button.querySelector('.label').textContent = refreshing
    ? 'Refreshing...'
    : 'Refresh';
}

async function refreshLists() {
  setRefreshing(true);
  try {
    await sendCheckedMessage(ACTIONS.REFRESH_LISTS);
    await loadLists();
  } catch (error) {
    showError(error.message);
  } finally {
    setRefreshing(false);
  }
}

function openOptions() {
  return chrome.runtime
    .openOptionsPage()
    .catch((error) => showError(error.message));
}

function openSushe() {
  if (!currentApiUrl) return;
  chrome.tabs
    .create({ url: `${currentApiUrl}/` })
    .then(() => window.close())
    .catch((error) => showError(error.message));
}

const AUTHORIZE_PROMPT = 'Authorize the extension in the tab that opened.';

// Runs from a click: Chrome only asks for server access during the click.
async function signIn(apiUrl) {
  const result = await signInWithAccess(apiUrl, sendCheckedMessage);
  currentApiUrl = result.apiUrl;
  if (result.outcome === 'started') return showStatus(AUTHORIZE_PROMPT);
  showStatus(`Choose Allow so the extension can reach ${serverHost(apiUrl)}.`);
  if (await result.granted) showStatus(AUTHORIZE_PROMPT);
  else showError(accessDeniedMessage(apiUrl));
}

async function openLogin() {
  if (!currentApiUrl) {
    showMode('setup');
    byId('setupUrl').focus();
    return;
  }
  try {
    await signIn(currentApiUrl);
  } catch (error) {
    showError(error.message);
  }
}

async function connect(event) {
  event.preventDefault();
  const button = event.submitter || byId('setupForm').querySelector('button');
  button.disabled = true;
  try {
    await signIn(normalizeApiUrl(byId('setupUrl').value));
  } catch (error) {
    showError(error.message);
  } finally {
    button.disabled = false;
  }
}

async function logout() {
  try {
    await sendCheckedMessage(ACTIONS.LOGOUT);
    await loadLists();
  } catch (error) {
    showError(error.message);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  loadLists();
  byId('refreshBtn').addEventListener('click', refreshLists);
  byId('optionsBtn').addEventListener('click', openOptions);
  byId('loginBtn').addEventListener('click', openLogin);
  byId('openBtn').addEventListener('click', openSushe);
  byId('logoutBtn').addEventListener('click', logout);
  byId('setupForm').addEventListener('submit', connect);
});

// Re-render whenever the background changes sign-in, URL or cached lists.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && WATCHED_KEYS.some((key) => changes[key])) {
    loadLists();
  }
});
