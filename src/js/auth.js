/**
 * Entry for the auth pages rendered through views/layout.ejs (login,
 * register, password reset). Deliberately tiny: auth pages don't load the
 * app bundle.
 */
import { initLoginForm } from './auth/login-form.js';
import { unregisterServiceWorkers } from './auth/service-worker-cleanup.js';

function addPasswordToggle(input) {
  const wrapper = document.createElement('div');
  wrapper.className = 'relative';
  const toggle = document
    .getElementById('passwordToggle')
    .content.firstElementChild.cloneNode(true);
  toggle.id =
    input.id === 'password' ? 'togglePassword' : 'toggleConfirmPassword';
  const field =
    input.id === 'confirmPassword' ? 'confirmation password' : 'password';
  toggle.setAttribute('aria-controls', input.id);
  toggle.setAttribute('aria-label', 'Show ' + field);
  input.replaceWith(wrapper);
  wrapper.append(input, toggle);
  toggle.addEventListener('click', () => {
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    toggle
      .querySelector('[data-eye-slash]')
      .classList.toggle('hidden', !reveal);
    toggle.setAttribute('aria-label', (reveal ? 'Hide ' : 'Show ') + field);
  });
}

unregisterServiceWorkers();
document.querySelectorAll('input[type="password"]').forEach(addPasswordToggle);
initLoginForm(document);
