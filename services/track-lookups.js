const { createItunesFetch } = require('../utils/itunes-fetch');
const { createBoundedFetch } = require('../utils/bounded-fetch');

// The queue scores album matches, while interactive fallbacks take the first
// hit. Each caller also owns its return shape and provider error policy.
function createTrackLookups(
  deps,
  { selectItunesId, selectDeezerId, formatResult, onItunesError, onDeezerError }
) {
  const itunesFetch =
    deps.itunesFetch || createItunesFetch({ fetch: deps.fetch });
  const deezerFetch = createBoundedFetch({ fetch: deps.fetch });

  async function fetchItunesTracks(artist, album) {
    try {
      const term = encodeURIComponent(`${artist} ${album}`);
      const search = await itunesFetch(
        `https://itunes.apple.com/search?term=${term}&entity=album&limit=5`
      );
      if (!search.ok) return null;
      const data = await search.json();
      if (!data.results || !data.results.length) return null;
      const id = selectItunesId(data.results, artist, album);
      if (!id) return null;
      const lookup = await itunesFetch(
        `https://itunes.apple.com/lookup?id=${id}&entity=song`
      );
      if (!lookup.ok) return null;
      const lookupData = await lookup.json();
      const tracks = (lookupData.results || [])
        .filter((r) => r.wrapperType === 'track')
        .map((r) => ({
          name: r.trackName,
          length: r.trackTimeMillis || null,
        }));
      return tracks.length ? formatResult(tracks, 'itunes', id) : null;
    } catch (err) {
      onItunesError(err);
      return null;
    }
  }

  async function fetchDeezerTracks(artist, album) {
    try {
      const term = encodeURIComponent(`${artist} ${album}`);
      const search = await deezerFetch(
        `https://api.deezer.com/search/album?q=${term}&limit=5`
      );
      if (!search.ok) return null;
      const data = await search.json();
      const id = selectDeezerId(data.data, artist, album);
      if (!id) return null;
      const lookup = await deezerFetch(`https://api.deezer.com/album/${id}`);
      if (!lookup.ok) return null;
      const albumData = await lookup.json();
      const tracks = (albumData.tracks?.data || []).map((t) => ({
        name: t.title,
        length: t.duration ? t.duration * 1000 : null,
      }));
      return tracks.length ? formatResult(tracks, 'deezer', id) : null;
    } catch (err) {
      onDeezerError(err);
      return null;
    }
  }

  return { fetchItunesTracks, fetchDeezerTracks };
}

module.exports = { createTrackLookups };
