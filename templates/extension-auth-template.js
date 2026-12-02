const { compileView } = require('./compile-view');

const extensionAuthPageTemplateFn = compileView('extension-auth.ejs');

function createExtensionAuthTemplate(deps) {
  const { asset, viteAsset, safeJsonStringify } = deps;

  return (csrfToken = '') =>
    extensionAuthPageTemplateFn({
      csrfToken,
      asset,
      viteAsset,
      safeJsonStringify,
    });
}

module.exports = {
  createExtensionAuthTemplate,
};
