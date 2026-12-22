import { playAudio } from '../my-audio/player.js';
import { buildAlbumActionMenuHtml } from './album-actions-menu-template.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { createMobileListSelectionActions } from './album-actions-list-selection.js';
import { canManageListItemDisqualification } from '../list-item-disqualification.js';
import { createAlbumIdentity } from '../../utils/album-identity.js';
import { getCurrentUser as getAppCurrentUser } from '../app-state.js';
import { isMainListLocked, setAlbumMenuLock } from '../list-lock-controls.js';
const SHARED_ALBUM_ACTIONS = [
  'edit',
  'recommend',
  'disqualification',
  'remove',
];

export function createMobileAlbumActions(deps = {}) {
  const {
    createActionSheet,
    fetchSpotifyDevices,
    getCurrentList,
    getListData,
    getLists,
    getListMetadata,
    showToast,
    getDeviceIcon,
    playAlbumOnDeviceMobile,
    isViewingRecommendations,
    showMoveConfirmation,
    showCopyConfirmation,
    onPlayAlbum,
    // Edit/recommend/disqualification/remove are the same
    // actions as the desktop context menu's (album-context-menu.js).
    runAlbumAction,
    openTrackPicker = () => {},
    getCurrentUser = () => getAppCurrentUser() || {},
    isYearLockedSync = () => false,
  } = deps;

  function showMobileAlbumMenu(indexOrElement) {
    const currentList = getCurrentList();
    let index = indexOrElement;

    if (typeof indexOrElement !== 'number') {
      const card = indexOrElement.closest('.album-card');
      if (!card) return;
      index = parseInt(card.dataset.index);
    }

    const albumsForSheet = getListData(currentList);
    if (
      isNaN(index) ||
      index < 0 ||
      !albumsForSheet ||
      index >= albumsForSheet.length
    ) {
      console.error('Invalid album index:', index);
      return;
    }

    const album = albumsForSheet[index];
    if (!album) {
      console.error('Album not found at index:', index);
      return;
    }

    const albumId = createAlbumIdentity(album);

    const hasSpotify = getCurrentUser()?.spotifyAuth;
    const hasTidal = getCurrentUser()?.tidalAuth;
    const musicService = getCurrentUser()?.musicService;
    const hasQobuzPreferred = musicService === 'qobuz';
    const hasAnyService = hasSpotify || hasTidal || hasQobuzPreferred;

    // Determine which service to show for "Open in..." based on preference
    // Priority: user preference > only connected service > Spotify (if both)
    let primaryServiceName = '';
    let showSpotifyConnect = false;
    if (musicService === 'qobuz') {
      primaryServiceName = 'Qobuz';
      showSpotifyConnect = false;
    } else if (musicService === 'tidal' && hasTidal) {
      primaryServiceName = 'Tidal';
      showSpotifyConnect = false; // User explicitly chose Tidal
    } else if (musicService === 'spotify' && hasSpotify) {
      primaryServiceName = 'Spotify';
      showSpotifyConnect = true;
    } else if (hasTidal && !hasSpotify) {
      primaryServiceName = 'Tidal';
      showSpotifyConnect = false;
    } else if (hasSpotify) {
      primaryServiceName = 'Spotify';
      showSpotifyConnect = true;
    }

    const listMeta = getListMetadata(getCurrentList());
    const isYearBased =
      listMeta && listMeta.year !== null && listMeta.year !== undefined;
    const viewingRecs = isViewingRecommendations
      ? isViewingRecommendations()
      : false;
    const showRecommend = isYearBased && !viewingRecs;
    const showDisqualificationAction =
      !viewingRecs &&
      canManageListItemDisqualification(
        listMeta,
        getCurrentUser(),
        isYearLockedSync
      );

    indexOrElement?.focus?.({ preventScroll: true });
    const { sheet: actionSheet, close } = createActionSheet({
      label: 'Album actions',
      contentHtml: buildAlbumActionMenuHtml({
        album,
        hasAnyService,
        showSpotifyConnect,
        primaryServiceName,
        showRecommend,
        showDisqualificationAction,
      }),
    });

    setAlbumMenuLock(isMainListLocked(listMeta, isYearLockedSync), (action) =>
      actionSheet.querySelector(`[data-action="${action}"]`)
    );

    // Attach event listeners
    const playToggleBtn = actionSheet.querySelector(
      '[data-action="play-toggle"]'
    );
    const playOptions = actionSheet.querySelector('[data-play-options]');
    const chevron = actionSheet.querySelector('[data-chevron]');
    const openAppBtn = actionSheet.querySelector('[data-action="open-app"]');
    const deviceList = actionSheet.querySelector('[data-device-list]');
    const moveBtn = actionSheet.querySelector('[data-action="move"]');

    actionSheet
      .querySelector('[data-action="my-audio"]')
      ?.addEventListener('click', async () => {
        close();
        const { openAudio } = await import('../my-audio/dialog.js');
        openAudio(album);
      });
    actionSheet
      .querySelector('[data-action="play-local"]')
      ?.addEventListener('click', () => {
        close();
        playAudio(album.album_id);
      });
    let isPlayExpanded = false;
    let devicesLoaded = false;

    // Toggle play options expansion
    const togglePlayOptions = async () => {
      if (!hasAnyService) {
        if (playAudio(album.album_id)) {
          close();
          return;
        }
        showToast('No music service connected', 'error');
        return;
      }

      // If no Spotify (only Tidal), just play directly
      if (!hasSpotify) {
        close();
        onPlayAlbum(albumId);
        return;
      }

      isPlayExpanded = !isPlayExpanded;

      if (isPlayExpanded) {
        playOptions.classList.remove('hidden');
        void playOptions.offsetHeight;
        playOptions.style.maxHeight = playOptions.scrollHeight + 'px';
        if (chevron) chevron.style.transform = 'rotate(180deg)';

        if (!devicesLoaded && hasSpotify) {
          await loadMobileDevices();
        }
      } else {
        playOptions.style.maxHeight = '0';
        if (chevron) chevron.style.transform = 'rotate(0deg)';
        setTimeout(() => {
          if (!isPlayExpanded) playOptions.classList.add('hidden');
        }, 200);
      }
    };

    // Load Spotify devices for mobile
    const loadMobileDevices = async () => {
      const devices = await fetchSpotifyDevices();
      if (!deviceList.isConnected || !isPlayExpanded) return;

      if (devices.length > 0) {
        const deviceItems = devices
          .map((device) => {
            const icon = getDeviceIcon(device.type);
            const activeClass = device.is_active
              ? 'text-green-500'
              : 'text-gray-400';
            const activeBadge = device.is_active
              ? '<span class="ml-auto text-xs text-green-500">(active)</span>'
              : '';
            return `
                <button data-action="play-device" data-device-id="${escapeHtml(device.id)}"
                        class="w-full text-left py-2.5 px-3 hover:bg-gray-800 rounded-sm flex items-center">
                  <i class="${icon} mr-3 ${activeClass} text-sm"></i>
                  <span class="text-sm truncate">${escapeHtml(device.name)}</span>
                  ${activeBadge}
                </button>
              `;
          })
          .join('');
        deviceList.innerHTML = deviceItems;

        // Attach device click handlers
        deviceList
          .querySelectorAll('[data-action="play-device"]')
          .forEach((btn) => {
            btn.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              const deviceId = btn.dataset.deviceId;
              close();
              playAlbumOnDeviceMobile(albumId, deviceId);
            });
          });

        playOptions.style.maxHeight = playOptions.scrollHeight + 'px';
      } else {
        deviceList.innerHTML = `
            <div class="px-3 py-2 text-sm text-faint">No devices found</div>
            <div class="px-3 py-1 text-xs text-faint">Open Spotify on a device</div>
          `;
        playOptions.style.maxHeight = playOptions.scrollHeight + 'px';
      }
      devicesLoaded = true;
    };

    playToggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      togglePlayOptions();
    });

    if (openAppBtn) {
      openAppBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
        onPlayAlbum(albumId);
      });
    }

    moveBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      close();
      showMobileMoveToListSheet(index, albumId);
    });

    actionSheet
      .querySelector('[data-action="pick-tracks"]')
      ?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
        openTrackPicker({ itemId: album._id });
      });

    const copyBtn = actionSheet.querySelector('[data-action="copy"]');
    copyBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      close();
      showMobileCopyToListSheet(index, albumId);
    });

    // Actions shared with the desktop context menu
    for (const name of SHARED_ALBUM_ACTIONS) {
      actionSheet
        .querySelector(`[data-action="${name}"]`)
        ?.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          close();
          runAlbumAction(name, { index, albumId });
        });
    }
  }

  const { showMobileMoveToListSheet, showMobileCopyToListSheet } =
    createMobileListSelectionActions({
      createActionSheet,
      getCurrentList,
      getListData,
      getLists,
      showMoveConfirmation,
      showCopyConfirmation,
      getLockedYears: deps.getLockedYears,
      isYearLockedSync: deps.isYearLockedSync,
    });

  return {
    showMobileAlbumMenu,
    showMobileMoveToListSheet,
    showMobileCopyToListSheet,
  };
}
