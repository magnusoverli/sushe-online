const { compileView } = require('./compile-view');
const {
  gothicHeaderComponent: defaultGothicHeader,
} = require('./gothic-header-component');
const { gothicRule: defaultGothicRule } = require('./gothic-ornaments');

const aggregateListPageTemplateFn = compileView('aggregate-list-page.ejs');

function createAggregateListTemplate(deps) {
  const {
    asset,
    viteAsset,
    viteModulePreloads = () => [],
    generateAccentCssVars,
    headerComponent,
    gothicHeaderComponent = defaultGothicHeader,
    gothicRule = defaultGothicRule,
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
      gothicHeaderComponent,
      gothicRule,
      safeJsonStringify,
    });
}

module.exports = {
  createAggregateListTemplate,
};
