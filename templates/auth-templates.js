/**
 * Auth page bodies (views/*.ejs); routes render them into views/layout.ejs
 * (or views/layout-gothic.ejs for the Gothic Precision interface)
 * with htmlTemplate.
 */
const { compileView } = require('./compile-view');

const loginView = compileView('login.ejs');
const registerView = compileView('register.ejs');
const forgotPasswordView = compileView('forgot-password.ejs');
const resetPasswordView = compileView('reset-password.ejs');
const invalidResetTokenView = compileView('invalid-reset-token.ejs');

function createAuthTemplates() {
  const registerTemplate = (req, flash) =>
    registerView({ csrfToken: req.csrfToken(), flash });

  const loginTemplate = (req, flash) =>
    loginView({ req, flash, csrfToken: req.csrfToken() });

  const forgotPasswordTemplate = (req, flash) =>
    forgotPasswordView({ csrfToken: req.csrfToken(), flash });

  const resetPasswordTemplate = (token, csrfToken = '') =>
    resetPasswordView({ token, csrfToken });

  const invalidTokenTemplate = () => invalidResetTokenView();

  return {
    registerTemplate,
    loginTemplate,
    forgotPasswordTemplate,
    resetPasswordTemplate,
    invalidTokenTemplate,
  };
}

module.exports = {
  createAuthTemplates,
};
