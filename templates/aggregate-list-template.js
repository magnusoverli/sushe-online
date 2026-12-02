const { compileView } = require('./compile-view');

const aggregateListPageTemplateFn = compileView('aggregate-list-page.ejs');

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
