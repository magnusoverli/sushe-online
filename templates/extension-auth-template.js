const fs = require('fs');
const path = require('path');
const ejs = require('ejs');

const extensionAuthPageTemplateFn = ejs.compile(
  fs.readFileSync(path.join(__dirname, '../views/extension-auth.ejs'), 'utf8'),
  { filename: 'extension-auth.ejs', cache: true }
);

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
