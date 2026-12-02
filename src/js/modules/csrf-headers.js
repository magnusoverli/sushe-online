// CSRF token for this page (from the page data; refreshed by the API client
// when the server rotates it).
let csrfToken = '';

export function getCsrfToken() {
  return csrfToken;
}

export function setCsrfToken(token) {
  csrfToken = typeof token === 'string' ? token : '';
}

export function csrfHeaders(token = csrfToken) {
  return typeof token === 'string' && token ? { 'X-CSRF-Token': token } : {};
}
