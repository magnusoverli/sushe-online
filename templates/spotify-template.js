const { compileView } = require('./compile-view');

const spotifyPageTemplateFn = compileView('spotify-page.ejs');

function createSpotifyTemplate(deps) {
  const {
    asset,
    viteAsset,
    viteModulePreloads = () => [],
    generateAccentCssVars,
    headerComponent,
    contextMenusComponent,
    settingsDrawerComponent,
    modalPortalComponent,
    safeJsonStringify,
  } = deps;

  return (user, csrfToken = '') =>
    spotifyPageTemplateFn({
      user,
      csrfToken,
      asset,
      viteAsset,
      viteModulePreloads,
      generateAccentCssVars,
      headerComponent,
      contextMenusComponent,
      settingsDrawerComponent,
      modalPortalComponent,
      safeJsonStringify,
    });
}

module.exports = {
  createSpotifyTemplate,
};
