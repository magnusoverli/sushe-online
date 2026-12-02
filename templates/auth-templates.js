/**
 * Auth page bodies (views/*.ejs), rendered into views/layout.ejs by the
 * caller's htmlTemplate - except register, which wraps itself.
 */
const { compileView } = require('./compile-view');

const loginView = compileView('login.ejs');
const registerView = compileView('register.ejs');
const forgotPasswordView = compileView('forgot-password.ejs');
const resetPasswordView = compileView('reset-password.ejs');
const invalidResetTokenView = compileView('invalid-reset-token.ejs');

function createAuthTemplates(deps = {}) {
  const { htmlTemplate } = deps;

  // NOTE: the /register route wraps this in htmlTemplate again, so the page
  // currently renders a layout inside the layout. Kept as-is to preserve the
  // page's appearance; see the route before changing either side.
  const registerTemplate = (req, flash) =>
    htmlTemplate(
      registerView({ csrfToken: req.csrfToken(), flash }),
      'Join SuShe Online',
      null
    );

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
