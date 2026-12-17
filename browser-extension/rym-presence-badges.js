// Adds lightweight SuShe presence badges to visible RYM album links.
/* global MutationObserver, location */

(function () {
  if (globalThis.RymPresenceBadges) return;
  globalThis.RymPresenceBadges = { installed: true };
  const { ACTIONS, STORAGE_KEYS } = globalThis.ExtensionConstants;
  const albumIdentity = globalThis.AlbumIdentity;
  const rymExtractor = globalThis.RymAlbumExtractor;
  const badgeAttribute = 'data-sushe-presence-badge';
  const badgeKeyAttribute = 'data-sushe-presence-badge-key';
  const badgeListsAttribute = 'data-sushe-presence-lists';
  const badgeVariantAttribute = 'data-sushe-presence-variant';
  const badgeLinkListAttribute = 'data-sushe-list-id';
  const badgeLinkAlbumAttribute = 'data-sushe-album-id';
  const badgeLinkMainAttribute = 'data-sushe-list-main';
  const badgeLinkYearAttribute = 'data-sushe-list-year';
  const badgeApiBaseAttribute = 'data-sushe-api-base';
  // Any of the album's lists is a main list (drives the amber styling).
  const badgeInMainAttribute = 'data-sushe-in-main';
  const albumAttribute = 'data-sushe-presence-key';
  const platformRowAttribute = 'data-sushe-presence-platform-row';
  const maxAlbumsPerScan = 100;
  const freshValidationIntervalMs = 60 * 1000;
  let scanTimer = null;
  let validationInFlight = false;
  let lastValidationAt = 0;
  let scanInFlight = false;
  let scanAgain = false;
  let accountRevision = 0;

  function injectBadgeStyles() {
    if (document.getElementById('sushe-presence-badge-styles')) return;

    const style = document.createElement('style');
    style.id = 'sushe-presence-badge-styles';
    const font = chrome.runtime.getURL(
      'fonts/cormorant-garamond-latin-wght-normal.woff2'
    );
    const mainMark = chrome.runtime.getURL('icons/main-mark.svg');
    // Scope the extension's display face and colours to the RYM badges.
    style.textContent = `
      @font-face {
        font-family: 'SuShe Cormorant';
        font-weight: 300 700;
        font-display: swap;
        src: url("${font}") format('woff2');
      }
      .sushe-presence-badge[data-sushe-presence-badge] {
        --sushe-mark: #c0d0e0;
        box-sizing: border-box;
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        vertical-align: middle;
        gap: 4px;
        height: 19px;
        margin: 0 0 0 6px;
        padding: 0 6px 0 4px;
        border: 1px solid #515862;
        border-radius: 0;
        background: #0c0d0f;
        color: #f7f6f3;
        font: 600 13px/1 'SuShe Cormorant', Georgia, serif;
        letter-spacing: 0.06em;
        text-decoration: none;
        white-space: nowrap;
      }
      .sushe-presence-badge::before {
        content: '';
        width: 12px;
        height: 12px;
        background: var(--sushe-mark);
        clip-path: polygon(50% 8%, 78% 50%, 50% 92%, 22% 50%, 50% 8%,
                           50% 25%, 33% 50%, 50% 75%, 67% 50%, 50% 25%);
      }
      .sushe-presence-badge[data-sushe-in-main='true'] {
        --sushe-mark: #d4a845;
        border-color: #987b39;
      }
      .sushe-presence-badge[data-sushe-in-main='true']::before {
        clip-path: none;
        mask: url("${mainMark}") center / contain no-repeat;
      }
      .sushe-presence-badge--platform[data-sushe-presence-badge] {
        position: relative;
        width: 36px;
        height: 36px;
        margin: 0 4px 0 0;
        padding: 0 0 10px;
        font-size: 26px;
        letter-spacing: 0;
        transition: border-color 150ms ease, background-color 150ms ease;
      }
      .sushe-presence-badge--platform::before {
        position: absolute;
        bottom: 1px;
      }
      .sushe-presence-badge--platform::after {
        content: '';
        position: absolute;
        bottom: 7px;
        width: 14px;
        height: 1px;
        border-inline: 7px solid #727984;
        box-sizing: content-box;
      }
      .sushe-presence-badge--platform[data-sushe-presence-badge]:hover {
        background: #1b1e23;
        border-color: var(--sushe-mark);
      }
      .sushe-presence-badge--platform:focus-visible {
        outline: 2px solid var(--sushe-mark);
        outline-offset: 2px;
      }
      .sushe-presence-platform-row {
        display: flex;
        align-items: center;
        margin-top: 12px;
      }
    `;
    document.documentElement.appendChild(style);
  }

  function getAlbumContainer(anchor) {
    return (
      anchor.closest('.page_section_charts_item_wrapper') ||
      anchor.closest('.page_charts_section_charts_item_wrapper') ||
      anchor.closest('[class*="chart_item"]') ||
      anchor.closest('[class*="release_row"]') ||
      anchor.closest('tr') ||
      anchor.parentElement
    );
  }

  function isTextAlbumLink(anchor) {
    return anchor.textContent.trim().length > 0 && !anchor.querySelector('img');
  }

  function getBadgeAlbumIdentityFromUrl(url) {
    const releaseMatch = String(url || '').match(/\/release\/([^/?#]+)\//);
    if (!releaseMatch || releaseMatch[1].toLowerCase() !== 'album') return null;

    return albumIdentity.getAlbumIdentityFromUrl(url);
  }

  function shouldReplaceTarget(existing, candidateAnchor) {
    return (
      !isTextAlbumLink(existing.anchor) && isTextAlbumLink(candidateAnchor)
    );
  }

  function addTarget(targetByContainer, identity, anchor, container) {
    const key = albumIdentity.getIdentityKeys(identity)[0];
    if (!key || !anchor || !container) return;

    const existing = targetByContainer.get(container);
    if (existing && !shouldReplaceTarget(existing, anchor)) return;

    targetByContainer.set(container, {
      anchor,
      container,
      identity,
      key,
      variant: 'listing',
    });
  }

  function collectListingTargets() {
    const targetByContainer = new Map();
    const anchors = Array.from(
      document.querySelectorAll('a[href*="/release/"]')
    );

    for (const anchor of anchors) {
      if (!isTextAlbumLink(anchor)) continue;

      const identity = getBadgeAlbumIdentityFromUrl(anchor.href);
      if (!identity) continue;

      addTarget(targetByContainer, identity, anchor, getAlbumContainer(anchor));
    }

    return Array.from(targetByContainer.values());
  }

  function findAlbumCover() {
    const selectors = [
      'img.coverart_img',
      'img[itemprop="image"]',
      '.release_left_column img',
      '[class*="release_left"] img',
      '[class*="coverart"] img',
    ];

    for (const selector of selectors) {
      const covers = Array.from(document.querySelectorAll(selector));
      const visibleCover = covers.find(
        (cover) =>
          typeof cover.getClientRects !== 'function' ||
          cover.getClientRects().length > 0
      );
      if (visibleCover) return visibleCover;
      if (covers[0]) return covers[0];
    }

    return null;
  }

  function getCoverScope(cover) {
    return (
      cover.closest('.release_left_column') ||
      cover.closest('[class*="release_left"]') ||
      cover.parentElement?.parentElement ||
      cover.parentElement
    );
  }

  function isPlatformLink(anchor) {
    return !!rymExtractor?.getPlatformService(anchor.href);
  }

  function findCommonPlatformRow(platformLinks, scope) {
    let candidate = platformLinks[0]?.parentElement;
    while (candidate && candidate !== scope) {
      const candidateLinks = Array.from(
        candidate.querySelectorAll('a[href]')
      ).filter(isPlatformLink);
      if (candidateLinks.length === platformLinks.length) return candidate;
      candidate = candidate.parentElement;
    }
    return null;
  }

  function findNativePlatformRow(scope) {
    const platformLinks = Array.from(scope.querySelectorAll('a[href]')).filter(
      isPlatformLink
    );
    if (platformLinks.length > 0) {
      return (
        findCommonPlatformRow(platformLinks, scope) ||
        platformLinks[0].parentElement
      );
    }

    const selectors = [
      '.release_media_links',
      '[class*="media_links"]',
      '[class*="streaming_links"]',
    ];
    for (const selector of selectors) {
      const row = scope.querySelector(selector);
      if (row) return row;
    }

    return null;
  }

  function ensureFallbackPlatformRow(cover) {
    const existing = document.querySelector(`[${platformRowAttribute}]`);
    if (existing) return existing;

    const row = document.createElement('div');
    row.className = 'sushe-presence-platform-row';
    row.setAttribute(platformRowAttribute, 'true');

    const placement = cover.closest('a') || cover;
    placement.insertAdjacentElement('afterend', row);
    return row;
  }

  function removeAlbumDetailDuplicates(platformRow) {
    for (const badge of document.querySelectorAll(`[${badgeAttribute}]`)) {
      if (badge.parentElement !== platformRow) badge.remove();
    }

    for (const container of document.querySelectorAll(`[${albumAttribute}]`)) {
      if (container !== platformRow) container.removeAttribute(albumAttribute);
    }
  }

  function collectAlbumDetailTarget(identity) {
    const cover = findAlbumCover();
    if (!cover) {
      removeAlbumDetailDuplicates(null);
      return [];
    }

    const scope = getCoverScope(cover);
    const nativePlatformRow = findNativePlatformRow(scope);
    const fallbackPlatformRow = document.querySelector(
      `[${platformRowAttribute}]`
    );
    if (
      nativePlatformRow &&
      fallbackPlatformRow &&
      fallbackPlatformRow !== nativePlatformRow
    ) {
      fallbackPlatformRow.remove();
    }
    const platformRow =
      nativePlatformRow ||
      fallbackPlatformRow ||
      ensureFallbackPlatformRow(cover);
    removeAlbumDetailDuplicates(platformRow);

    const key = albumIdentity.getIdentityKeys(identity)[0];
    if (!key) return [];

    return [
      {
        anchor: null,
        container: platformRow,
        identity,
        key,
        variant: 'platform',
      },
    ];
  }

  function collectAlbumTargets() {
    const pageIdentity = getBadgeAlbumIdentityFromUrl(location.href);
    if (!pageIdentity) return collectListingTargets();

    try {
      const extractedIdentity = rymExtractor?.extractIdentity(
        document,
        location.href
      );
      if (extractedIdentity) {
        pageIdentity.numericId = extractedIdentity.numericId;
        pageIdentity.artist = extractedIdentity.artist;
        pageIdentity.album = extractedIdentity.title;
      }
    } catch (_error) {
      // URL identity still provides canonical-path and normalized-name matching.
    }
    return collectAlbumDetailTarget(pageIdentity);
  }

  function getUniqueAlbums(targets) {
    const albumByKey = new Map();
    for (const target of targets) {
      if (!albumByKey.has(target.key)) {
        albumByKey.set(target.key, {
          key: target.key,
          artist: target.identity.artist,
          album: target.identity.album,
          numericId: target.identity.numericId || null,
          canonicalPath: target.identity.canonicalPath || null,
          canonicalUrl: target.identity.albumUrl || null,
        });
      }
    }
    return Array.from(albumByKey.values());
  }

  function getListNames(matches) {
    return (matches || [])
      .map((match) => match.listName)
      .filter(Boolean)
      .filter((name, index, names) => names.indexOf(name) === index);
  }

  function getStoredBadgeListNames(badge) {
    const stored = badge.getAttribute(badgeListsAttribute);
    if (stored) {
      return stored.split('\n').filter(Boolean);
    }

    return badge.title
      .replace(/^In(?: SuShe)?:\s*/, '')
      .split(/,\s*/)
      .filter(Boolean);
  }

  function updateBadgeListNames(
    badge,
    matches,
    variant = 'listing',
    options = {}
  ) {
    const existingListNames = options.replaceExisting
      ? []
      : getStoredBadgeListNames(badge);
    const listNames = [...existingListNames, ...getListNames(matches)].filter(
      (name, index, names) => names.indexOf(name) === index
    );

    badge.setAttribute(badgeListsAttribute, listNames.join('\n'));
    const inMain =
      (!options.replaceExisting &&
        badge.getAttribute(badgeInMainAttribute) === 'true') ||
      (matches || []).some((match) => match.isMain);
    badge.setAttribute(badgeInMainAttribute, String(inMain));
    const listLabel = listNames.join(', ');
    badge.title =
      variant === 'platform' ? `In SuShe: ${listLabel}` : `In: ${listLabel}`;
    badge.setAttribute(
      'aria-label',
      `In SuShe: ${listLabel}${inMain ? ' (on a main list)' : ''}`
    );
  }

  function comparePresenceMatches(left, right) {
    if (!!left?.isMain !== !!right?.isMain) return left?.isMain ? -1 : 1;

    const leftYear = Number(left?.year) || 0;
    const rightYear = Number(right?.year) || 0;
    if (leftYear !== rightYear) return rightYear - leftYear;

    return String(left?.listName || '').localeCompare(
      String(right?.listName || '')
    );
  }

  function getPreferredMatch(matches) {
    return [...(matches || [])]
      .filter((match) => match.listId && match.albumId)
      .sort(comparePresenceMatches)[0];
  }

  function getStoredLinkMatch(badge) {
    const listId = badge.getAttribute(badgeLinkListAttribute);
    const albumId = badge.getAttribute(badgeLinkAlbumAttribute);
    if (!listId || !albumId) return null;

    return {
      listId,
      albumId,
      isMain: badge.getAttribute(badgeLinkMainAttribute) === 'true',
      year: badge.getAttribute(badgeLinkYearAttribute) || null,
    };
  }

  function buildAlbumLink(apiBase, match) {
    return globalThis.SharedUtils.buildAlbumUrl(
      apiBase,
      match?.listId,
      match?.albumId
    );
  }

  function updateBadgeLink(badge, matches, options = {}) {
    if (badge.getAttribute(badgeVariantAttribute) !== 'platform') return;

    const storedMatch = getStoredLinkMatch(badge);
    const linkMatches = (matches || []).map((match) => ({
      ...match,
      albumId: match.albumId || storedMatch?.albumId,
    }));
    const candidate = getPreferredMatch(linkMatches);
    const existing = options.replaceExisting ? null : storedMatch;
    const preferred =
      existing &&
      (!candidate || comparePresenceMatches(existing, candidate) <= 0)
        ? existing
        : candidate;
    const apiBase =
      options.apiBase || badge.getAttribute(badgeApiBaseAttribute);
    const href = buildAlbumLink(apiBase, preferred);
    if (!href) {
      if (options.replaceExisting) {
        for (const attribute of [
          'href',
          badgeLinkListAttribute,
          badgeLinkAlbumAttribute,
          badgeApiBaseAttribute,
        ])
          badge.removeAttribute(attribute);
      }
      return;
    }

    badge.href = href;
    badge.setAttribute('target', '_blank');
    badge.setAttribute('rel', 'noopener noreferrer');
    badge.setAttribute(badgeLinkListAttribute, preferred.listId);
    badge.setAttribute(badgeLinkAlbumAttribute, preferred.albumId);
    badge.setAttribute(badgeLinkMainAttribute, String(!!preferred.isMain));
    badge.setAttribute(badgeLinkYearAttribute, preferred.year || '');
    badge.setAttribute(badgeApiBaseAttribute, apiBase);
  }

  function handleBadgeClick(event, badge) {
    if (badge.getAttribute('data-sushe-native-link') === 'true') return;
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    const listId = badge.getAttribute(badgeLinkListAttribute);
    const albumId = badge.getAttribute(badgeLinkAlbumAttribute);
    if (!listId || !albumId) return;

    event.preventDefault();
    chrome.runtime
      .sendMessage({
        action: ACTIONS.OPEN_ALBUM_IN_SUSHE,
        listId,
        albumId,
      })
      .then((response) => {
        if (!response?.success)
          throw new Error(response?.error || 'Navigation unavailable');
      })
      .catch(() => {
        badge.setAttribute('data-sushe-native-link', 'true');
        badge.title =
          'Could not reuse the SuShe tab. Click again to open the album in a new tab.';
        badge.setAttribute('aria-label', badge.title);
      });
  }

  function findBadgeForTarget(target) {
    const scope = target.variant === 'platform' ? document : target.container;
    return Array.from(scope.querySelectorAll(`[${badgeAttribute}]`)).find(
      (badge) =>
        badge.getAttribute(badgeKeyAttribute) === target.key ||
        (!badge.getAttribute(badgeKeyAttribute) &&
          target.container.getAttribute(albumAttribute) === target.key)
    );
  }

  function removeBadge(target) {
    const badge = findBadgeForTarget(target);
    if (badge) badge.remove();
    if (target.container.getAttribute(albumAttribute) === target.key) {
      target.container.removeAttribute(albumAttribute);
    }
  }

  function renderBadge(target, matches, options = {}) {
    if (!matches || matches.length === 0) return;

    const existingBadge = findBadgeForTarget(target);
    if (
      existingBadge &&
      target.container.getAttribute(albumAttribute) === target.key
    ) {
      if (existingBadge) {
        updateBadgeListNames(existingBadge, matches, target.variant, options);
        updateBadgeLink(existingBadge, matches, options);
      }
      return;
    }

    if (existingBadge && target.variant === 'platform') {
      target.container.appendChild(existingBadge);
      updateBadgeListNames(existingBadge, matches, target.variant, options);
      updateBadgeLink(existingBadge, matches, options);
      target.container.setAttribute(albumAttribute, target.key);
      return;
    }

    const badge = document.createElement(
      target.variant === 'platform' ? 'a' : 'span'
    );
    badge.className =
      target.variant === 'platform'
        ? 'sushe-presence-badge sushe-presence-badge--platform'
        : 'sushe-presence-badge';
    badge.setAttribute(badgeAttribute, 'true');
    badge.setAttribute(badgeKeyAttribute, target.key);
    badge.setAttribute(badgeVariantAttribute, target.variant);

    badge.textContent = target.variant === 'platform' ? 'S' : 'S·U·S·H·E';
    if (target.variant !== 'platform') badge.setAttribute('role', 'img');

    updateBadgeListNames(badge, matches, target.variant, options);
    updateBadgeLink(badge, matches, options);

    if (target.variant === 'platform') {
      badge.addEventListener('click', (event) =>
        handleBadgeClick(event, badge)
      );
    }

    if (target.variant === 'platform') {
      target.container.appendChild(badge);
    } else {
      target.anchor.insertAdjacentElement('afterend', badge);
    }
    target.container.setAttribute(albumAttribute, target.key);
  }

  function applyPresenceMatches(targets, matches, options = {}) {
    for (const target of targets) {
      for (const badge of target.container.querySelectorAll(
        `[${badgeAttribute}]`
      )) {
        if (badge.getAttribute(badgeKeyAttribute) !== target.key)
          badge.remove();
      }
      const targetMatches = matches?.[target.key];
      if (targetMatches?.length) {
        renderBadge(target, targetMatches, {
          replaceExisting: options.replaceExisting,
          apiBase: options.apiBase,
        });
      } else if (options.removeMissing) {
        removeBadge(target);
      }
    }
  }

  async function validateVisiblePresence(targets) {
    if (validationInFlight) return;
    if (Date.now() - lastValidationAt < freshValidationIntervalMs) return;

    validationInFlight = true;
    try {
      await requestPresence(targets, true);
      lastValidationAt = Date.now();
    } catch (error) {
      console.debug(
        'Fresh SuShe presence validation unavailable:',
        error.message
      );
    } finally {
      validationInFlight = false;
    }
  }

  async function requestPresence(targets, forceRefresh = false) {
    const revision = accountRevision;
    // Refresh the shared index once, then read subsequent batches from that index.
    for (let offset = 0; offset < targets.length; offset += maxAlbumsPerScan) {
      const batch = targets.slice(offset, offset + maxAlbumsPerScan);
      const response = await chrome.runtime.sendMessage({
        action: ACTIONS.GET_ALBUM_PRESENCE,
        albums: getUniqueAlbums(batch),
        forceRefresh: forceRefresh && offset === 0,
      });
      if (revision !== accountRevision) return;
      if (!response?.success)
        throw new Error(response?.error || 'Presence unavailable');
      applyPresenceMatches(batch, response.matches, {
        removeMissing: true,
        replaceExisting: true,
        apiBase: response.apiBase,
      });
    }
  }

  async function scanForPresence() {
    if (scanInFlight) {
      scanAgain = true;
      return;
    }
    injectBadgeStyles();

    const targets = collectAlbumTargets();
    if (targets.length === 0) return;
    scanInFlight = true;
    try {
      await requestPresence(targets);
      await validateVisiblePresence(targets);
    } catch (error) {
      console.debug('SuShe presence lookup unavailable:', error.message);
    } finally {
      scanInFlight = false;
      if (scanAgain) {
        scanAgain = false;
        scheduleScan();
      }
    }
  }

  function renderAddedAlbumBadge(album, list, apiBase) {
    if (!albumIdentity.getIdentityKeys(album).length) return;

    injectBadgeStyles();

    const matches = [
      {
        albumId: album.album_id || album.albumId || '',
        listId: list.listId,
        listName: list.listName,
        year: list.year || null,
        isMain: !!list.isMain,
      },
    ];

    for (const target of collectAlbumTargets()) {
      if (albumIdentity.identitiesMatch(target.identity, album))
        renderBadge(target, matches, { apiBase });
    }
  }

  function scheduleScan() {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scanForPresence();
    }, 300);
  }

  scheduleScan();

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.action !== ACTIONS.ALBUM_ADDED_TO_LIST) return false;

    accountRevision++;
    renderAddedAlbumBadge(message.album, message.list, message.apiBase);
    return false;
  });

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (
      area !== 'local' ||
      ![STORAGE_KEYS.AUTH_TOKEN, STORAGE_KEYS.API_URL].some(
        (key) => changes[key]
      )
    )
      return;
    accountRevision++;
    lastValidationAt = 0;
    for (const badge of document.querySelectorAll(`[${badgeAttribute}]`))
      badge.remove();
    scheduleScan();
  });
  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  const interval = setInterval(() => {
    if (document.visibilityState !== 'hidden') scheduleScan();
  }, freshValidationIntervalMs);
  interval.unref?.();
  document.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') scheduleScan();
  });
  globalThis.addEventListener?.('pagehide', (event) => {
    if (!event.persisted) {
      clearInterval(interval);
      clearTimeout(scanTimer);
      observer.disconnect();
    }
  });
})();
