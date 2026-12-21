import { escapeHtml } from '../../../utils/html-utils.js';
import {
  action,
  group,
  retry,
  row,
  switchButtons,
  timestamp,
} from './settings-elements.js';

const LIST_LIMIT = 8;
const AFFINITY_LIMIT = 10;
const PERIODS = [
  ['short_term', '4 weeks'],
  ['medium_term', '6 months'],
  ['long_term', 'Long term'],
];
const SOURCES = { internal: 'Lists', spotify: 'Spotify' };

function rank(item, maximum) {
  const label = escapeHtml(item.name ?? item);
  const hint =
    item.artist ||
    item.country ||
    item.sources?.map((source) => SOURCES[source] || source).join(' · ');
  const count = Number(item.count);
  const measure =
    maximum > 0 && Number.isFinite(count)
      ? `<span class="settings-measure"><span style="width:${Math.max(0, (count / maximum) * 100)}%"></span></span>
       <span class="settings-datum">${count}</span>`
      : '';
  return `<li><div>${label}${hint ? `<div class="settings-description">${escapeHtml(hint)}</div>` : ''}</div>${measure}</li>`;
}

function ranking(items, limit = LIST_LIMIT) {
  const visible = items.slice(0, limit);
  const maximum = Math.max(
    0,
    ...visible.map((item) => Number(item.count) || 0)
  );
  return `<ol class="settings-ranks">${visible.map((item) => rank(item, maximum)).join('')}</ol>`;
}

function breakdown(data) {
  const sources = [
    ['genres', 'Genres', 'Top genres', data.topGenres],
    ['artists', 'Artists', 'Top artists', data.topArtists],
    ['countries', 'Countries', 'Top countries', data.topCountries],
    [
      'affinity',
      'Affinity',
      'Affinity',
      [...(data.genreAffinity || []), ...(data.artistAffinity || [])],
    ],
  ].filter(([, , , items]) => items?.length);
  if (!sources.length) return '';
  const selected = sources.some(([id]) => data.breakdown === id)
    ? data.breakdown
    : sources[0][0];
  return group(
    'From your lists',
    switchButtons('Rankings', sources, selected, 'breakdown') +
      sources
        .map(
          ([
            id,
            ,
            title,
            items,
          ]) => `<section data-ranking="${id}" ${id === selected ? '' : 'hidden'}>
      <h4 class="sr-only">${title}</h4>
      ${id === 'affinity' ? affinity(data) : ranking(items)}</section>`
        )
        .join('')
  );
}

function affinity(data) {
  const list = (name, items) =>
    items?.length
      ? `<h4 class="settings-label">${name}</h4>${ranking(items, AFFINITY_LIMIT)}`
      : '';
  return (
    `<p class="settings-description">Affinity combines your lists with available Spotify data.</p>` +
    list('Genres', data.genreAffinity) +
    list('Artists', data.artistAffinity)
  );
}

function spotifyListening(spotify, selected) {
  if (!spotify?.syncedAt) return '';
  const { topArtistsByRange: artists = {}, topTracksByRange: tracks = {} } =
    spotify;
  const periods = PERIODS.filter(
    ([key]) => artists[key]?.length || tracks[key]?.length
  );
  const active =
    [selected, 'medium_term'].find((key) =>
      periods.some(([id]) => id === key)
    ) || periods[0]?.[0];
  const choices = periods
    .map(
      ([key, label]) =>
        `<button type="button" data-service="spotify" data-range="${key}" aria-pressed="${active === key}">${label}</button>`
    )
    .join('');
  const panels = periods
    .map(
      ([
        key,
      ]) => `<div data-service="spotify" data-content data-range="${key}" class="${active === key ? '' : 'hidden'}">
    ${artists[key]?.length ? `<h4 class="settings-label">Top artists</h4>${ranking(artists[key])}` : ''}
    ${tracks[key]?.length ? `<h4 class="settings-label">Top tracks</h4>${ranking(tracks[key])}` : ''}
    </div>`
    )
    .join('');
  return group(
    'Spotify',
    `<p class="settings-description">Synced ${timestamp(spotify.syncedAt)}</p>` +
      (spotify.partial
        ? retry('Some Spotify rankings could not be loaded.')
        : '') +
      (choices
        ? `<div id="spotifyRangeButtons" class="settings-switch" role="group" aria-label="Spotify period">${choices}</div>${panels}`
        : spotify.partial
          ? ''
          : '<p class="settings-description">No Spotify rankings yet.</p>')
  );
}

export function createSettingsPreferencesRenderer() {
  function renderPreferencesCategory(data) {
    if (data.failed && !data.hasData)
      return retry('Could not load your listening profile.');
    const updated = timestamp(data.updatedAt);
    const summary = data.hasData
      ? `${Number(data.totalAlbums || 0)} albums in your lists`
      : 'No preference data yet';
    const detail = updated
      ? `Updated ${updated}`
      : 'Sync to build a profile from your lists and connected Spotify account.';
    const sync = action(
      'syncPreferencesBtn',
      '<span id="syncText">Sync now</span>',
      true
    );
    return (
      row(summary, detail, sync) +
      `<div role="status" id="profileSyncStatus" class="settings-error">${escapeHtml(data.syncError)}</div>` +
      (data.failed
        ? retry('Showing the previous profile. Refresh failed.')
        : '') +
      breakdown(data) +
      spotifyListening(data.spotify, data.period)
    );
  }
  return { renderPreferencesCategory };
}
