const { compileView } = require('./compile-view');

const spotifyPageTemplateFn = compileView('spotify-page.ejs');
const {
  gothicHeaderComponent: defaultGothicHeader,
} = require('./gothic-header-component');
const {
  gothicPlayerComponent: defaultGothicPlayer,
} = require('./gothic-player-component');
const {
  gothicSidebarHead: defaultGothicSidebarHead,
  gothicSidebarActions: defaultGothicSidebarActions,
} = require('./gothic-sidebar-parts');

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
    // Gothic Precision chrome, used when the user has opted in.
    gothicHeaderComponent = defaultGothicHeader,
    gothicPlayerComponent = defaultGothicPlayer,
    gothicSidebarHead = defaultGothicSidebarHead,
    gothicSidebarActions = defaultGothicSidebarActions,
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
      gothicHeaderComponent,
      gothicPlayerComponent,
      gothicSidebarHead,
      gothicSidebarActions,
    });
}

module.exports = {
  createSpotifyTemplate,
};
