/**
 * Login form behaviour: initial focus, password visibility toggle,
 * client-side validation and the submitting state.
 */

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email) {
  return EMAIL_PATTERN.test(email);
}

function showFieldError(input, error, invalid) {
  error.classList.toggle('hidden', !invalid);
  input.classList.toggle('border-red-600', invalid);
  if (invalid) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', error.id);
  } else {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
}

/**
 * @param {Document} doc
 * @returns {boolean} true when a login form was found and wired up
 */
export function initLoginForm(doc) {
  const form = doc.getElementById('loginForm');
  if (!form) return false;

  const emailInput = doc.getElementById('email');
  const passwordInput = doc.getElementById('password');
  const emailError = doc.getElementById('emailError');
  const passwordError = doc.getElementById('passwordError');
  const loginButton = doc.getElementById('loginButton');
  const buttonText = doc.getElementById('buttonText');
  const buttonLoader = doc.getElementById('buttonLoader');
  const togglePassword = doc.getElementById('togglePassword');

  if (emailInput.value) {
    passwordInput.focus();
  } else {
    emailInput.focus();
  }

  togglePassword.addEventListener('click', () => {
    const type = passwordInput.type === 'password' ? 'text' : 'password';
    passwordInput.type = type;
    togglePassword
      .querySelector('[data-eye-slash]')
      .classList.toggle('hidden', type === 'password');
    togglePassword.setAttribute(
      'aria-label',
      type === 'password' ? 'Show password' : 'Hide password'
    );
  });

  emailInput.addEventListener('blur', () => {
    const email = emailInput.value.trim();
    showFieldError(emailInput, emailError, !!email && !isValidEmail(email));
  });

  passwordInput.addEventListener('blur', () => {
    showFieldError(passwordInput, passwordError, !passwordInput.value);
  });

  form.addEventListener('submit', (e) => {
    const invalidEmail = !isValidEmail(emailInput.value.trim());
    const missingPassword = !passwordInput.value;
    showFieldError(emailInput, emailError, invalidEmail);
    showFieldError(passwordInput, passwordError, missingPassword);
    if (invalidEmail || missingPassword) {
      e.preventDefault();
      return;
    }

    loginButton.disabled = true;
    buttonText.classList.add('hidden');
    buttonLoader.classList.remove('hidden');
  });

  emailInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && emailInput.value) {
      e.preventDefault();
      passwordInput.focus();
    }
  });

  return true;
}
