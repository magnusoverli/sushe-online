// Settings and authentication use the background worker as their source of truth.
const { fetchApiWithTimeout, normalizeApiUrl, sendCheckedMessage } =
  globalThis.SharedUtils;
const { ACTIONS, API, STORAGE_KEYS } = globalThis.ExtensionConstants;
const { accessDeniedMessage, requestServerAccess, signInWithAccess } =
  globalThis.ServerAccess;
const SUCCESS_STATUS_MS = 3000;
const CONNECTION_TEST_TIMEOUT_MS = 10000;
let statusTimer;
let authStatusRequest = 0;
let urlEdited = false;
// While signed in to the saved server, Save only saves.
let signedInTo = null;

const byId = (id) => document.getElementById(id);

function setStatusLine(element, message, type) {
  element.textContent = message;
  element.className = `status ${type}`;
}

async function saveSettings() {
  const input = byId('apiUrl');
  const { apiUrl } = await sendCheckedMessage(ACTIONS.UPDATE_API_URL, {
    apiUrl: normalizeApiUrl(input.value),
  });
  input.value = apiUrl;
  return apiUrl;
}

function showStatus(message, type) {
  const element = byId('status');
  clearTimeout(statusTimer);
  setStatusLine(element, message, type);
  // A previous success timer must not hide later errors or login progress.
  element.hidden = false;
  if (type === 'success') {
    statusTimer = setTimeout(() => {
      element.hidden = true;
    }, SUCCESS_STATUS_MS);
  }
}

function showLogoutConfirm(visible) {
  byId('logoutConfirm').hidden = !visible;
  byId('logoutBtn').disabled = visible;
  if (visible) byId('logoutCancelBtn').focus();
}

function needsSignIn() {
  try {
    return normalizeApiUrl(byId('apiUrl').value) !== signedInTo;
  } catch {
    return true;
  }
}

function updateSaveLabel() {
  byId('saveBtn').textContent = needsSignIn() ? 'Save and sign in' : 'Save';
}

async function onSave(event) {
  event.preventDefault();
  // Setting up or switching servers continues straight into sign-in.
  if (needsSignIn()) return signIn(byId('saveBtn'));
  try {
    // Ask during the click; signing in asks again if this is declined.
    void requestServerAccess(normalizeApiUrl(byId('apiUrl').value));
    const apiUrl = await saveSettings();
    showStatus(`Settings saved successfully for ${apiUrl}.`, 'success');
    await updateAuthStatus();
  } catch (error) {
    showStatus(error.message, 'error');
  }
}

async function signIn(button) {
  button.disabled = true;
  try {
    // Uses the visible URL so login cannot silently use an old server.
    const input = byId('apiUrl');
    const apiUrl = normalizeApiUrl(input.value);
    const result = await signInWithAccess(apiUrl, sendCheckedMessage);
    input.value = result.apiUrl;
    if (result.outcome === 'waiting') {
      showStatus(
        'Choose Allow so the extension can reach your server.',
        'info'
      );
      if (!(await result.granted))
        return showStatus(accessDeniedMessage(apiUrl), 'error');
    }
    showStatus(
      `Opening sign-in for ${new URL(apiUrl).host}. Authorize the extension there, then return here.`,
      'info'
    );
  } catch (error) {
    showStatus(error.message, 'error');
  } finally {
    button.disabled = false;
  }
}

async function onLogoutConfirmed() {
  showLogoutConfirm(false);
  try {
    await sendCheckedMessage(ACTIONS.LOGOUT);
    await updateAuthStatus();
    showStatus('Signed out', 'success');
  } catch (error) {
    showStatus(error.message, 'error');
  }
}

function useExample(event) {
  byId('apiUrl').value = event.currentTarget.textContent.trim();
  urlEdited = true;
  updateSaveLabel();
  byId('apiUrl').focus();
}

async function testConnection() {
  const result = byId('testResult');
  const button = byId('testBtn');
  button.disabled = true;
  button.textContent = 'Testing...';
  setStatusLine(result, '', '');
  try {
    const apiUrl = normalizeApiUrl(byId('apiUrl').value);
    const response = await fetchApiWithTimeout(
      `${apiUrl}${API.LISTS}`,
      { headers: { Accept: 'application/json' } },
      CONNECTION_TEST_TIMEOUT_MS
    );
    if (!response.ok && response.status !== 401) {
      throw new Error(`Server responded with status ${response.status}`);
    }
    // A redirect to an HTML login page is not a successful API response.
    if (response.ok) await response.json();
    setStatusLine(
      result,
      'SuShe Online is reachable. Extension sign-in status is shown under Account.',
      'success'
    );
  } catch (error) {
    setStatusLine(result, `Connection failed: ${error.message}`, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Test connection';
  }
}

async function updateAuthStatus() {
  const request = ++authStatusRequest;
  const status = byId('authStatus');
  try {
    const state = await sendCheckedMessage(ACTIONS.GET_POPUP_STATE);
    if (request !== authStatusRequest) return;
    const loggedIn = !!state.auth?.isAuthenticated;
    signedInTo = loggedIn ? state.auth.apiUrl : null;
    updateSaveLabel();
    const count = state.count || 0;
    setStatusLine(
      status,
      loggedIn
        ? `Signed in · ${count} list${count === 1 ? '' : 's'}`
        : 'Signed out',
      loggedIn ? 'success' : 'warning'
    );
    for (const id of ['urlExamples', 'setupHelp']) byId(id).open = !loggedIn;
    byId('loginBtn').hidden = loggedIn;
    byId('logoutBtn').hidden = !loggedIn;
    if (!loggedIn) showLogoutConfirm(false);
  } catch (error) {
    if (request !== authStatusRequest) return;
    setStatusLine(
      status,
      `Unable to check authentication: ${error.message}`,
      'error'
    );
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  byId('version').textContent =
    `Extension ${chrome.runtime.getManifest().version}`;
  byId('apiUrl').addEventListener('input', () => {
    urlEdited = true;
    updateSaveLabel();
  });
  byId('settingsForm').addEventListener('submit', onSave);
  byId('testBtn').addEventListener('click', testConnection);
  byId('loginBtn').addEventListener('click', () => signIn(byId('loginBtn')));
  byId('logoutBtn').addEventListener('click', () => showLogoutConfirm(true));
  byId('logoutCancelBtn').addEventListener('click', () =>
    showLogoutConfirm(false)
  );
  byId('logoutConfirmBtn').addEventListener('click', onLogoutConfirmed);
  for (const example of document.querySelectorAll('[data-example-url]')) {
    example.addEventListener('click', useExample);
  }
  try {
    const state = await sendCheckedMessage(ACTIONS.GET_API_URL);
    if (!urlEdited) byId('apiUrl').value = state?.apiUrl || '';
    await updateAuthStatus();
  } catch (error) {
    showStatus(error.message, 'error');
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === 'local' &&
    [
      STORAGE_KEYS.AUTH_TOKEN,
      STORAGE_KEYS.TOKEN_EXPIRES_AT,
      STORAGE_KEYS.API_URL,
    ].some((key) => changes[key])
  ) {
    updateAuthStatus();
    if (changes[STORAGE_KEYS.AUTH_TOKEN]?.newValue) {
      showStatus('Signed in', 'success');
    }
  }
});
