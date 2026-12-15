const { generateAccentCssVars } = require('./utils/color-utils');
const {
  createAssetHelper,
  safeJsonStringify,
  modalShell,
  menuItem,
  formatDate,
  formatDateTime,
} = require('./utils/template-helpers');
const { compileView } = require('./templates/compile-view');
const { createAuthTemplates } = require('./templates/auth-templates');
const { headerComponent } = require('./templates/header-component');
const { gothicLogo, gothicRule } = require('./templates/gothic-ornaments');
const {
  UI_VARIANTS,
  DEFAULT_UI_VARIANT,
  normalizeUiVariant,
} = require('./utils/ui-variant');
const {
  createExtensionAuthTemplate,
} = require('./templates/extension-auth-template');

const {
  createAggregateListTemplate,
} = require('./templates/aggregate-list-template');

const { createSpotifyTemplate } = require('./templates/spotify-template');
const { createSpotifyComponents } = require('./templates/spotify-components');
const { createStyleAssetResolver } = require('./utils/static-assets');
const fs = require('fs');
const path = require('path');
// Use a timestamp-based asset version to avoid browser caching issues
const assetVersion = process.env.ASSET_VERSION || Date.now().toString();
const asset = createAssetHelper(assetVersion, {
  hashedAssets: createStyleAssetResolver({
    cache: process.env.NODE_ENV === 'production',
  }),
});

function createViteManifestHelpers(deps = {}) {
  const {
    fsModule = fs,
    manifest = null,
    manifestPath = path.join(__dirname, 'public/js/.vite/manifest.json'),
    // Like the stylesheet hashes: read once in production, re-read in dev so
    // pages pick up `vite build --watch` output without a server restart.
    cache = process.env.NODE_ENV === 'production',
  } = deps;
  let viteManifest = manifest;

  function getViteManifest() {
    if (viteManifest && (cache || manifest)) return viteManifest;

    try {
      viteManifest = JSON.parse(fsModule.readFileSync(manifestPath, 'utf8'));
    } catch (_error) {
      viteManifest = {};
    }

    return viteManifest;
  }

  function viteAsset(entry = 'src/js/main.js') {
    const file = getViteManifest()[entry]?.file;
    return file ? `/js/${file}` : `/js/${path.posix.basename(entry)}`;
  }

  function viteModulePreloads(entry = 'src/js/main.js') {
    const currentManifest = getViteManifest();
    const seen = new Set();
    const preloadHrefs = [];

    function collectStaticImports(manifestKey) {
      const imports = currentManifest[manifestKey]?.imports || [];
      imports.forEach((importKey) => {
        if (seen.has(importKey)) return;
        seen.add(importKey);

        const file = currentManifest[importKey]?.file;
        if (file) {
          preloadHrefs.push(`/js/${file}`);
        }

        collectStaticImports(importKey);
      });
    }

    collectStaticImports(entry);
    return preloadHrefs;
  }

  return {
    viteAsset,
    viteModulePreloads,
  };
}

const { viteAsset, viteModulePreloads } = createViteManifestHelpers();

const layoutTemplateFn = compileView('layout.ejs');
const gothicLayoutTemplateFn = compileView('layout-gothic.ejs');

// Base HTML template rendered with EJS. uiVariant picks the classic layout
// or the Gothic Precision one; both wrap the same page bodies.
const htmlTemplate = (
  content,
  title = 'SuShe Auth',
  user = null,
  uiVariant = DEFAULT_UI_VARIANT
) => {
  const data = {
    content,
    title,
    user,
    asset,
    viteAsset,
    viteModulePreloads,
    generateAccentCssVars,
  };
  if (normalizeUiVariant(uiVariant) === UI_VARIANTS.GOTHIC) {
    return gothicLayoutTemplateFn({ ...data, gothicLogo, gothicRule });
  }
  return layoutTemplateFn(data);
};

const {
  registerTemplate,
  loginTemplate,
  forgotPasswordTemplate,
  resetPasswordTemplate,
  invalidTokenTemplate,
} = createAuthTemplates();

const { contextMenusComponent, settingsDrawerComponent, modalPortalComponent } =
  createSpotifyComponents({
    modalShell,
    menuItem,
  });

const spotifyTemplate = createSpotifyTemplate({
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

const extensionAuthTemplate = createExtensionAuthTemplate({
  asset,
  viteAsset,
  safeJsonStringify,
  generateAccentCssVars,
  gothicLogo,
  gothicRule,
});

const aggregateListTemplate = createAggregateListTemplate({
  asset,
  viteAsset,
  viteModulePreloads,
  generateAccentCssVars,
  headerComponent,
  safeJsonStringify,
});

module.exports = {
  htmlTemplate,
  registerTemplate,
  loginTemplate,
  forgotPasswordTemplate,
  resetPasswordTemplate,
  invalidTokenTemplate,
  spotifyTemplate,
  aggregateListTemplate,
  extensionAuthTemplate,
  headerComponent,
  formatDate,
  formatDateTime,
  asset,
  viteAsset,
  viteModulePreloads,
  createViteManifestHelpers,
};
