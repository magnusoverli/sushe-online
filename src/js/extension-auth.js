/**
 * Entry for the browser extension authorization page
 * (views/extension-auth.ejs). Generates an extension token and hands it to
 * the extension's content script via the sushe-auth-complete event.
 */
import { csrfHeaders } from './modules/csrf-headers.js';
import { readPageData } from './modules/page-data.js';
import { setupAuthorization } from './modules/extension-auth-trigger.js';

const EXTENSION_RESPONSE_TIMEOUT_MS = 15000;
const CLOSE_AFTER_SUCCESS_MS = 2000;

/** Send the token to the extension and wait for its acknowledgement. */
export function connectExtension(data, win = window) {
  return new Promise((resolve, reject) => {
    function complete(event) {
      clearTimeout(timeout);
      win.removeEventListener('sushe-auth-result', complete);
      if (event.detail && event.detail.success) resolve();
      else
        reject(
          new Error(
            (event.detail && event.detail.error) ||
              'Extension authorization failed'
          )
        );
    }
    win.addEventListener('sushe-auth-result', complete);
    const timeout = setTimeout(() => {
      win.removeEventListener('sushe-auth-result', complete);
      reject(
        new Error(
          'No response from the extension. Open its Settings, start login again, and check that it has access to this site.'
        )
      );
    }, EXTENSION_RESPONSE_TIMEOUT_MS);
    win.dispatchEvent(
      new CustomEvent('sushe-auth-complete', {
        detail: { token: data.token, expiresAt: data.expiresAt },
      })
    );
  });
}

async function generateToken(csrfToken) {
  const btn = document.getElementById('authorizeBtn');
  const status = document.getElementById('status');

  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Generating token...';
  status.innerHTML = '';

  try {
    const response = await fetch('/api/auth/extension-token', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...csrfHeaders(csrfToken),
      },
    });

    if (!response.ok) {
      throw new Error('Failed to generate token');
    }

    const data = await response.json();

    btn.textContent = 'Connecting to extension...';
    await connectExtension(data);
    btn.textContent = 'Authorization Complete';
    status.innerHTML =
      '<div class="success">✓ Extension authorized! Taking you back…</div>';
    // The extension closes its own login tab; this covers older versions.
    setTimeout(() => window.close(), CLOSE_AFTER_SUCCESS_MS);
  } catch (error) {
    console.error('Error generating token:', error);
    status.textContent =
      error.message || 'Authorization failed. Please try again.';
    btn.disabled = false;
    btn.innerHTML = 'Retry';
  }
}

const { csrfToken } = readPageData();
setupAuthorization(() => generateToken(csrfToken));
