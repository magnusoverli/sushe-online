const { gothicPlayerComponent } = require('./gothic-player-component');
const { compileView } = require('./compile-view');
const {
  gothicHeaderComponent: defaultGothicHeader,
} = require('./gothic-header-component');
const {
  gothicRule: defaultGothicRule,
} = require('../utils/gothic-ornaments.mjs');

const aggregateListPageTemplateFn = compileView('aggregate-list-page.ejs');

function createAggregateListTemplate(deps) {
  const {
    asset,
    viteAsset,
    viteModulePreloads = () => [],
    generateAccentCssVars,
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
      gothicHeaderComponent,
      gothicPlayerComponent,
      gothicRule,
      safeJsonStringify,
    });
}

module.exports = {
  createAggregateListTemplate,
};
