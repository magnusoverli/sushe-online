import { findRecording, playAudio } from '../my-audio/player.js';
/**
 * Track picker: choose an album's first (I) and second (II) track.
 *
 * One controller drives both shells (desktop popover, mobile sheet). Picks
 * change only through the I and II buttons, the slot clear buttons, swap, and
 * the manual number fields shown when the track list cannot load. Every
 * change saves straight away through the track pick service.
 */
import { stateEvents } from '../state-events.js';
import { isMobileViewport } from '../../utils/viewport.js';
import { resolvePickTitles } from '../../utils/track-pick-rules.js';
import { trackTitle } from '../../utils/track-reference.js';
import { renderTrackPicker, filterTrackRows } from './track-picker-view.js';
import { createPopoverShell, createSheetShell } from './track-picker-shell.js';
import { createTrackPickerKeys } from './track-picker-keys.js';
import {
  focusSelector,
  restoreFocus,
  revealRow,
} from './track-picker-focus.js';

export const PLAYBACK_CHANGE_EVENT = 'spotify-playback-change';

function sortTracks(tracks = []) {
  return [...tracks].sort((a, b) => (a?.position || 0) - (b?.position || 0));
}

export function buildTrackRows(tracks, formatDuration) {
  return sortTracks(tracks).map((track, index) => {
    const title = trackTitle(track);
    const numbered = title.match(/^(\d+)\.\s*(.*)$/);
    return {
      title,
      number: String(track?.position || numbered?.[1] || index + 1),
      duration: formatDuration(track),
    };
  });
}

export function createTrackPicker(deps = {}) {
  const {
    trackPickService,
    getListData,
    getCurrentListId,
    ensureListDetails,
    fetchTracksForAlbum,
    formatTrackTime = () => '',
    getTrackLength = (track) => track?.length || null,
    playSpecificTrack = null,
    getNowPlaying = () => null,
    onPicksChanged = () => {},
    showToast = () => {},
    createActionSheet,
    isMobile = () => isMobileViewport(),
    win = typeof window !== 'undefined' ? window : null,
  } = deps;

  let session = null;

  const formatDuration = (track) => {
    const length = getTrackLength(track);
    return length ? formatTrackTime(length) : '';
  };

  function findItem(s = session) {
    return getListData(s.listId)?.find((item) => item._id === s.itemId);
  }

  function model(item) {
    const rows = buildTrackRows(item.tracks || [], formatDuration);
    const rawPicks = {
      primary: item.primary_track || '',
      secondary: item.secondary_track || '',
    };
    const picks = resolvePickTitles(
      { primaryTrack: rawPicks.primary, secondaryTrack: rawPicks.secondary },
      item.tracks || []
    );
    return {
      album: item.album || '',
      artist: item.artist || '',
      variant: session.variant,
      status: session.status,
      rows,
      localTitles: new Set(
        rows
          .filter((row) => findRecording(item.album_id, row.title))
          .map((row) => row.title)
      ),
      picks,
      rawPicks,
      nowPlaying: getNowPlaying(item, [picks.primary, picks.secondary]),
      canPlay: typeof playSpecificTrack === 'function',
      filter: session.filter,
      focusedTitle: session.focusedTitle,
    };
  }

  function visibleRows() {
    const item = findItem();
    if (!item) return [];
    return filterTrackRows(
      buildTrackRows(item.tracks || [], formatDuration),
      session.filter
    );
  }

  function render() {
    if (!session) return;
    const item = findItem();
    if (!item || getCurrentListId() !== session.listId) return close();
    const { root } = session.shell;
    const rows = root.querySelector('.tp-rows');
    const scrollTop = rows?.scrollTop || 0;
    const active = root.ownerDocument.activeElement;
    const refocus = root.contains(active) ? focusSelector(active) : null;
    root.innerHTML = renderTrackPicker(model(item));
    const nextRows = root.querySelector('.tp-rows');
    if (nextRows) nextRows.scrollTop = scrollTop;
    if (refocus) restoreFocus(root, refocus);
  }

  async function run(action, errorMessage) {
    try {
      await action();
      onPicksChanged();
    } catch (error) {
      console.error(errorMessage, error);
      showToast(errorMessage, 'error');
    }
  }

  const pick = (title, slot) =>
    run(
      () => trackPickService.updateTrackPick(session.itemId, title, slot),
      'Error saving track pick'
    );
  const swap = () =>
    run(
      () => trackPickService.swapTrackPicks(session.itemId),
      'Error swapping track picks'
    );

  function play(title) {
    const list = getListData(getCurrentListId()) || [];
    const index = list.findIndex((item) => item._id === session.itemId);
    if (index >= 0 && title) playSpecificTrack?.(index, title);
  }

  function setManualPick(slot, value) {
    if (!findItem()) return;
    const number = String(value || '').trim();
    const itemId = session.itemId;
    run(
      () =>
        trackPickService.setTrackPickSlot(
          itemId,
          slot,
          /^\d+$/.test(number) ? `#${number}` : ''
        ),
      'Error saving track pick'
    );
  }

  async function loadTracks() {
    const current = session;
    const item = findItem(current);
    if (!item) return;
    current.status = 'loading';
    render();
    try {
      await ensureListDetails?.(current.listId);
      if (session !== current || getCurrentListId() !== current.listId) return;
      const latest = findItem(current);
      if (latest && !latest.tracks?.length) await fetchTracksForAlbum(latest);
      if (session !== current) return;
      current.status = findItem(current)?.tracks?.length ? 'ready' : 'failed';
    } catch (error) {
      console.error('Error fetching tracks:', error);
      if (session !== current) return;
      current.status = 'failed';
    }
    const loaded = findItem(current);
    // Before the tracks arrived a `#N` pick could not resolve to a title.
    const titles = (loaded?.tracks || []).map(trackTitle);
    if (loaded && !titles.includes(current.focusedTitle)) {
      current.focusedTitle = initialFocusTitle(loaded);
    }
    const { root } = current.shell;
    const active = root.ownerDocument.activeElement;
    // Focus was parked on the loading list (or never got in): move it to
    // where a freshly opened picker would put it.
    const refocus =
      current.variant === 'popover' &&
      (!root.contains(active) || active.matches('.tp-rows[aria-busy]'));
    render();
    current.shell.place();
    scrollToPick();
    if (refocus) focusInitial(root);
  }

  function initialFocusTitle(item) {
    const picks = resolvePickTitles(
      {
        primaryTrack: item.primary_track,
        secondaryTrack: item.secondary_track,
      },
      item.tracks || []
    );
    return (
      picks.primary || picks.secondary || trackTitle(item.tracks?.[0]) || ''
    );
  }

  /** Focus the filter, else the track list (or the loading placeholder). */
  function focusInitial(root) {
    const target =
      root.querySelector('[data-tp-filter]') ||
      root.querySelector('.tp-rows') ||
      root.querySelector('[data-tp-retry]') ||
      root.querySelector('[data-tp-close]');
    target?.focus({ preventScroll: true });
  }

  function scrollToPick() {
    revealRow(session?.shell.root.querySelector('.tp-row.is-picked'));
  }

  function handleClick(event) {
    const target = event.target.closest(
      '[data-tp-local], [data-tp-pick], [data-tp-clear], [data-tp-swap], [data-tp-play], [data-tp-close], [data-tp-retry]'
    );
    if (!target || target.disabled) return;
    event.stopPropagation();
    const { dataset } = target;
    if (dataset.tpLocal) {
      playAudio(findItem()?.album_id, dataset.tpLocal);
      return;
    }
    if (dataset.tpPick) {
      pick(target.closest('[data-tp-row]').dataset.tpRow, dataset.tpPick);
    } else if (dataset.tpClear) {
      const item = findItem();
      const titles = resolvePickTitles(
        {
          primaryTrack: item?.primary_track,
          secondaryTrack: item?.secondary_track,
        },
        item?.tracks || []
      );
      pick(titles[dataset.tpClear], dataset.tpClear);
    } else if (target.hasAttribute('data-tp-swap')) swap();
    else if (dataset.tpPlay) play(dataset.tpPlay);
    else if (target.hasAttribute('data-tp-close')) close(true);
    else if (target.hasAttribute('data-tp-retry')) loadTracks();
  }

  function handleInput(event) {
    if (!event.target.matches('[data-tp-filter]')) return;
    session.filter = event.target.value;
    const rows = visibleRows();
    if (!rows.some((row) => row.title === session.focusedTitle))
      session.focusedTitle = rows[0]?.title || '';
    render();
  }

  function handleChange(event) {
    const slot = event.target.dataset?.tpManual;
    if (slot) setManualPick(slot, event.target.value);
  }

  const keys = createTrackPickerKeys({
    getRows: visibleRows,
    getFocused: () => session?.focusedTitle,
    setFocused: (title) => {
      session.focusedTitle = title;
      render();
      revealRow(session.shell.root.querySelector('.tp-row.is-focused'));
    },
    pick: (title, slot) => pick(title, slot),
    clear: (title) => {
      const item = findItem();
      const titles = resolvePickTitles(
        {
          primaryTrack: item?.primary_track,
          secondaryTrack: item?.secondary_track,
        },
        item?.tracks || []
      );
      const slot = Object.keys(titles).find((key) => titles[key] === title);
      if (slot) pick(title, slot);
    },
    swap,
    play,
    close: () => close(true),
  });

  /**
   * @param {Object} options
   * @param {string} options.listId
   * @param {string} options.itemId - List item _id
   * @param {Element|DOMRect} [options.anchor] - Desktop popover anchor
   */
  function open({ listId, itemId, anchor = null }) {
    const toggled =
      !!anchor &&
      session?.itemId === itemId &&
      session?.shell?.anchorElement === anchor;
    close();
    if (toggled) return;
    const variant = isMobile() || !anchor ? 'sheet' : 'popover';
    const current = {
      listId,
      itemId,
      variant,
      status: 'ready',
      filter: '',
      focusedTitle: '',
    };
    session = current;
    const item = findItem(current);
    if (!item) {
      session = null;
      return;
    }
    const trigger =
      variant === 'popover' && anchor?.setAttribute ? anchor : null;
    trigger?.setAttribute('aria-expanded', 'true');
    const onClose = () => {
      trigger?.setAttribute('aria-expanded', 'false');
      teardown(current);
    };
    current.shell =
      variant === 'popover'
        ? createPopoverShell({ anchor, onClose })
        : createSheetShell({ createActionSheet, onClose });
    const { root } = current.shell;
    root.addEventListener('click', handleClick);
    root.addEventListener('input', handleInput);
    root.addEventListener('change', handleChange);
    if (variant === 'popover') root.addEventListener('keydown', keys.handle);

    current.focusedTitle = item.tracks?.length ? initialFocusTitle(item) : '';
    current.unsubscribe = stateEvents.subscribe(
      [`item:${itemId}`, `list:${listId}`, 'view'],
      render
    );
    win?.addEventListener(PLAYBACK_CHANGE_EVENT, render);

    if (item.tracks?.length) render();
    else loadTracks();
    current.shell.place();
    scrollToPick();
    if (variant === 'popover') focusInitial(root);
  }

  function teardown(current) {
    current.unsubscribe?.();
    win?.removeEventListener(PLAYBACK_CHANGE_EVENT, render);
    if (session === current) session = null;
  }

  function close(restoreFocus = false) {
    session?.shell?.close(restoreFocus);
  }

  return {
    open,
    close,
    isOpen: () => !!session,
  };
}
