/**
 * Entry for the auth pages rendered through views/layout.ejs (login,
 * register, password reset). Deliberately tiny: auth pages don't load the
 * app bundle.
 */
import { initLoginForm } from './auth/login-form.js';
import { unregisterServiceWorkers } from './auth/service-worker-cleanup.js';

unregisterServiceWorkers();
initLoginForm(document);
