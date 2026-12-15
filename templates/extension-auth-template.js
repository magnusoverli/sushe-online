const { compileView } = require('./compile-view');

const extensionAuthPageTemplateFn = compileView('extension-auth.ejs');

function createExtensionAuthTemplate(deps) {
  const {
    asset,
    viteAsset,
    safeJsonStringify,
    generateAccentCssVars,
    gothicLogo,
    gothicRule,
  } = deps;

  // Always Gothic Precision, like the extension itself; the user's accent
  // still colours the authorize button.
  return (csrfToken = '', user = null) =>
    extensionAuthPageTemplateFn({
      csrfToken,
      user,
      asset,
      viteAsset,
      safeJsonStringify,
      generateAccentCssVars,
      gothicLogo,
      gothicRule,
    });
}

module.exports = {
  createExtensionAuthTemplate,
};
