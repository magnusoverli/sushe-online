/**
 * Affinity Calculator
 *
 * Pure functions for calculating music affinity scores from multiple data
 * sources (internal lists, Spotify). No database calls or side effects.
 *
 * These functions are used by user-preferences.js to compute genre, artist,
 * and country affinity scores from normalized data.
 */

const { normalizeArtistName, normalizeGenre } = require('./normalization');

/**
 * Normalize weights based on available data sources
 * @param {Object} weights - Original weights { internal, spotify }
 * @param {Object} internalData - Internal data object
 * @param {Object} spotifyData - Spotify data object
 * @returns {Object} - Normalized active weights
 */
function normalizeActiveWeights(weights, internalData, spotifyData) {
  const activeWeights = { ...weights };
  let totalWeight = 0;

  // Check for any internal data (artists, genres, or countries)
  const hasInternalData =
    internalData?.topArtists?.length > 0 ||
    internalData?.topGenres?.length > 0 ||
    internalData?.topCountries?.length > 0;
  if (hasInternalData) totalWeight += weights.internal;
  else activeWeights.internal = 0;

  if (
    spotifyData?.short_term?.length > 0 ||
    spotifyData?.medium_term?.length > 0 ||
    spotifyData?.long_term?.length > 0
  ) {
    totalWeight += weights.spotify;
  } else {
    activeWeights.spotify = 0;
  }

  // Normalize
  if (totalWeight > 0) {
    activeWeights.internal /= totalWeight;
    activeWeights.spotify /= totalWeight;
  }

  return activeWeights;
}

/**
 * Add internal artists to artist scores map
 * @param {Map} artistScores - Map to populate
 * @param {Array} topArtists - Internal top artists
 * @param {number} weight - Weight for internal source
 */
function addInternalArtists(artistScores, topArtists, weight) {
  if (!topArtists?.length) return;

  const maxPoints = topArtists[0]?.points || 1;
  for (const artist of topArtists) {
    const normalized = artist.points / maxPoints;
    const key = normalizeArtistName(artist.name);
    const existing = artistScores.get(key) || {
      name: artist.name,
      score: 0,
      sources: [],
    };
    existing.score += normalized * weight;
    if (!existing.sources.includes('internal'))
      existing.sources.push('internal');
    artistScores.set(key, existing);
  }
}

/**
 * Add Spotify artists to artist scores map
 * @param {Map} artistScores - Map to populate
 * @param {Object} spotifyData - Spotify data with time ranges
 * @param {number} weight - Weight for Spotify source
 */
function addSpotifyArtists(artistScores, spotifyData, weight) {
  if (!spotifyData) return;

  const spotifyArtists = new Map();
  const timeRangeWeights = {
    short_term: 0.3,
    medium_term: 0.4,
    long_term: 0.3,
  };

  for (const [range, rangeWeight] of Object.entries(timeRangeWeights)) {
    const artists = spotifyData[range] || [];
    for (let i = 0; i < artists.length; i++) {
      const artist = artists[i];
      const positionScore = 1 - i / artists.length;
      const key = normalizeArtistName(artist.name);
      const existing = spotifyArtists.get(key) || {
        name: artist.name,
        score: 0,
        genres: artist.genres || [],
      };
      existing.score += positionScore * rangeWeight;
      if (artist.genres) {
        for (const g of artist.genres) {
          if (!existing.genres.includes(g)) existing.genres.push(g);
        }
      }
      spotifyArtists.set(key, existing);
    }
  }

  const maxSpotifyScore = Math.max(
    ...Array.from(spotifyArtists.values()).map((a) => a.score),
    1
  );

  for (const [key, artist] of spotifyArtists) {
    const normalized = artist.score / maxSpotifyScore;
    const existing = artistScores.get(key) || {
      name: artist.name,
      score: 0,
      sources: [],
    };
    existing.score += normalized * weight;
    if (!existing.sources.includes('spotify')) existing.sources.push('spotify');
    existing.spotifyGenres = artist.genres;
    artistScores.set(key, existing);
  }
}

/**
 * Add internal genres to genre scores map
 * @param {Map} genreScores - Map to populate
 * @param {Array} topGenres - Internal top genres
 * @param {number} weight - Weight for internal source
 */
function addInternalGenres(genreScores, topGenres, weight) {
  if (!topGenres?.length) return;

  const maxPoints = topGenres[0]?.points || 1;
  for (const genre of topGenres) {
    const normalized = genre.points / maxPoints;
    const key = normalizeGenre(genre.name);
    const existing = genreScores.get(key) || {
      name: genre.name,
      score: 0,
      sources: [],
    };
    existing.score += normalized * weight;
    if (!existing.sources.includes('internal'))
      existing.sources.push('internal');
    genreScores.set(key, existing);
  }
}

/**
 * Add Spotify genres to genre scores map
 * @param {Map} genreScores - Map to populate
 * @param {Object} spotifyData - Spotify data with time ranges
 * @param {number} weight - Weight for Spotify source
 */
function addSpotifyGenres(genreScores, spotifyData, weight) {
  if (!spotifyData || weight <= 0) return;

  const spotifyGenres = new Map();
  for (const range of ['short_term', 'medium_term', 'long_term']) {
    const artists = spotifyData[range] || [];
    for (const artist of artists) {
      for (const genre of artist.genres || []) {
        const key = normalizeGenre(genre);
        const existing = spotifyGenres.get(key) || { name: genre, count: 0 };
        existing.count += 1;
        spotifyGenres.set(key, existing);
      }
    }
  }

  const maxGenreCount = Math.max(
    ...Array.from(spotifyGenres.values()).map((g) => g.count),
    1
  );

  for (const [key, genre] of spotifyGenres) {
    const normalized = genre.count / maxGenreCount;
    const existing = genreScores.get(key) || {
      name: genre.name,
      score: 0,
      sources: [],
    };
    existing.score += normalized * weight;
    if (!existing.sources.includes('spotify')) existing.sources.push('spotify');
    genreScores.set(key, existing);
  }
}

/**
 * Build country affinity from internal data
 * @param {Object} internalData - Internal data with topCountries
 * @returns {Map} - Map of country scores
 */
function buildCountryScores(internalData) {
  const countryScores = new Map();

  if (!internalData?.topCountries) return countryScores;

  const maxPoints = internalData.topCountries[0]?.points || 1;
  for (const country of internalData.topCountries) {
    const key = country.name.toLowerCase();
    const normalizedScore = (country.points || 0) / maxPoints;
    countryScores.set(key, {
      name: country.name,
      score: normalizedScore,
      count: country.count || 0,
    });
  }

  return countryScores;
}

/**
 * Convert score maps to sorted affinity arrays
 * @param {Map} artistScores - Artist scores map
 * @param {Map} genreScores - Genre scores map
 * @param {Map} countryScores - Country scores map
 * @returns {Object} - { artistAffinity, genreAffinity, countryAffinity }
 */
function convertScoresToArrays(artistScores, genreScores, countryScores) {
  const artistAffinity = Array.from(artistScores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 100)
    .map(({ name, score, sources }) => ({
      name,
      score: Math.round(score * 1000) / 1000,
      sources,
    }));

  const genreAffinity = Array.from(genreScores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 100)
    .map(({ name, score, sources }) => ({
      name,
      score: Math.round(score * 1000) / 1000,
      sources,
    }));

  const countryAffinity = Array.from(countryScores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 50)
    .map(({ name, score, count }) => ({
      name,
      score: Math.round(score * 1000) / 1000,
      count,
    }));

  return { artistAffinity, genreAffinity, countryAffinity };
}

/**
 * Convert a value to JSON string or null if falsy
 * @param {*} value - Value to stringify
 * @returns {string|null} - JSON string or null
 */
function jsonOrNull(value) {
  return value ? JSON.stringify(value) : null;
}

/**
 * Build query parameters array for savePreferences
 * @param {string} userId - User ID
 * @param {Object} data - Preference data
 * @returns {Array} - Array of query parameters
 */
function buildSavePreferencesParams(userId, data) {
  return [
    userId,
    jsonOrNull(data.topGenres),
    jsonOrNull(data.topArtists),
    jsonOrNull(data.topCountries),
    data.totalAlbums ?? null,
    jsonOrNull(data.spotifyTopArtists),
    jsonOrNull(data.spotifyTopTracks),
    jsonOrNull(data.spotifySavedAlbums),
    data.spotifySyncedAt ?? null,
    jsonOrNull(data.genreAffinity),
    jsonOrNull(data.artistAffinity),
    jsonOrNull(data.countryAffinity),
    jsonOrNull(data.artistCountries),
  ];
}

/**
 * Calculate affinity scores by combining internal data with external sources.
 * Pure orchestration function — delegates to helper functions above.
 *
 * @param {Object} internalData - Data from aggregateFromLists
 * @param {Object} spotifyData - Data from Spotify API (optional)
 * @param {Object} weights - Source weights (default: proportional to 40:35)
 * @returns {Object} - { genreAffinity, artistAffinity, countryAffinity }
 */
function calculateAffinity(
  internalData,
  spotifyData = null,
  weights = { internal: 8 / 15, spotify: 7 / 15 }
) {
  // Normalize weights based on available data
  const activeWeights = normalizeActiveWeights(
    weights,
    internalData,
    spotifyData
  );

  // Build artist affinity
  const artistScores = new Map();
  addInternalArtists(
    artistScores,
    internalData?.topArtists,
    activeWeights.internal
  );
  addSpotifyArtists(artistScores, spotifyData, activeWeights.spotify);
  // Build genre affinity
  const genreScores = new Map();
  addInternalGenres(
    genreScores,
    internalData?.topGenres,
    activeWeights.internal
  );
  addSpotifyGenres(genreScores, spotifyData, activeWeights.spotify);

  // Build country affinity
  const countryScores = buildCountryScores(internalData);

  // Convert to sorted arrays
  return convertScoresToArrays(artistScores, genreScores, countryScores);
}

module.exports = {
  buildSavePreferencesParams,
  calculateAffinity,
};
