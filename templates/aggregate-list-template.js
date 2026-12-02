const fs = require('fs');
const path = require('path');
const ejs = require('ejs');

const viewsDir = path.join(__dirname, '../views');
const aggregateListPageTemplateFn = ejs.compile(
  fs.readFileSync(path.join(viewsDir, 'aggregate-list-page.ejs'), 'utf8'),
  { filename: 'aggregate-list-page.ejs', cache: true }
);

function createAggregateListTemplate(deps) {
  const {
    asset,
    viteAsset,
    viteModulePreloads = () => [],
    generateAccentCssVars,
    headerComponent,
    safeJsonStringify,
  } = deps;

  return (user, year, csrfToken = '') =>
    aggregateListPageTemplateFn({
      user,
      year,
      csrfToken,
      asset,
      viteAsset,
      viteModulePreloads,
      generateAccentCssVars,
      headerComponent,
      safeJsonStringify,
    });
}

module.exports = {
  createAggregateListTemplate,
};
