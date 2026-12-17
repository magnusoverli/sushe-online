import { getCurrentUser } from '../app-state.js';
import { DEFAULT_ACCENT } from '../../utils/color-utils.js';
/**
 * Settings drawer data loaders.
 *
 * Keeps API and normalization logic separate from rendering/DOM concerns.
 */

export function createSettingsDataLoaders(deps = {}) {
  const apiCall =
    deps.apiCall || (() => Promise.reject(new Error('apiCall not provided')));

  async function loadAccountData() {
    try {
      const user = getCurrentUser() || {};
      return {
        email: user.email || '',
        username: user.username || '',
        role: user.role || 'user',
        createdAt: user.createdAt || user._createdAt || null,
      };
    } catch (error) {
      console.error('Error loading account data:', error);
      return { email: '', username: '', role: 'user', createdAt: null };
    }
  }

  async function loadIntegrationsData() {
    try {
      const user = getCurrentUser() || {};
      return {
        spotify: {
          connected: !!user.spotifyAuth,
        },
        tidal: {
          connected: !!user.tidalAuth,
        },
        musicService: user.musicService || '',
        spotifyAuth: !!user.spotifyAuth,
        tidalAuth: !!user.tidalAuth,
      };
    } catch (error) {
      console.error('Error loading integrations data:', error);
      return {
        spotify: { connected: false },
        tidal: { connected: false },
        musicService: '',
        spotifyAuth: false,
        tidalAuth: false,
      };
    }
  }

  async function loadVisualData() {
    try {
      const user = getCurrentUser() || {};
      return {
        accentColor: user.accentColor || DEFAULT_ACCENT,
        timeFormat: user.timeFormat || '24h',
        dateFormat: user.dateFormat || 'MM/DD/YYYY',
        columnVisibility: user.columnVisibility || null,
        uiVariant: user.uiVariant === 'classic' ? 'classic' : 'gothic',
      };
    } catch (error) {
      console.error('Error loading visual data:', error);
      return {
        accentColor: DEFAULT_ACCENT,
        timeFormat: '24h',
        dateFormat: 'MM/DD/YYYY',
        columnVisibility: null,
        uiVariant: 'gothic',
      };
    }
  }

  async function loadPreferencesData() {
    try {
      const prefs = await apiCall('/api/preferences');
      if (!prefs || !prefs.data) {
        return { hasData: false };
      }

      const data = prefs.data;
      let spotifyArtistsByRange = {};
      let spotifyTracksByRange = {};

      if (data.spotify?.syncedAt) {
        try {
          const [spotifyArtistsRes, spotifyTracksRes] = await Promise.all([
            apiCall('/api/preferences/spotify/artists'),
            apiCall('/api/preferences/spotify/tracks'),
          ]);

          if (
            spotifyArtistsRes?.data &&
            typeof spotifyArtistsRes.data === 'object' &&
            !Array.isArray(spotifyArtistsRes.data)
          ) {
            spotifyArtistsByRange = spotifyArtistsRes.data;
          }

          if (
            spotifyTracksRes?.data &&
            typeof spotifyTracksRes.data === 'object' &&
            !Array.isArray(spotifyTracksRes.data)
          ) {
            spotifyTracksByRange = spotifyTracksRes.data;
          }
        } catch (error) {
          console.warn('Error loading Spotify time range data:', error);
        }
      }

      return {
        hasData: true,
        totalAlbums: data.totalAlbums || 0,
        topGenres: data.topGenres || [],
        topArtists: data.topArtists || [],
        topCountries: data.topCountries || [],
        genreAffinity: data.affinity?.genres || [],
        artistAffinity: data.affinity?.artists || [],
        spotify: {
          ...data.spotify,
          topArtistsByRange: spotifyArtistsByRange,
          topTracksByRange: spotifyTracksByRange,
        },
        updatedAt: data.updatedAt,
      };
    } catch (error) {
      console.error('Error loading preferences data:', error);
      return { hasData: false };
    }
  }

  async function optionalStats(path, description) {
    try {
      return await apiCall(path);
    } catch (error) {
      console.warn(`Could not load ${description}:`, error);
      return null;
    }
  }

  async function loadStatsData() {
    const [prefs, summary, systemStats] = await Promise.all([
      optionalStats('/api/preferences/summary', 'preference summary'),
      optionalStats('/api/user/lists-summary', 'list count'),
      optionalStats('/api/stats', 'system stats'),
    ]);
    return {
      totalAlbums: prefs?.data?.totalAlbums || 0,
      hasSpotify: prefs?.data?.hasSpotify || false,
      listCount: Array.isArray(summary?.lists) ? summary.lists.length : 0,
      systemStats,
    };
  }

  async function loadAdminData() {
    try {
      const response = await apiCall('/api/admin/bootstrap');
      return response || { hasData: false };
    } catch (error) {
      console.error('Error loading admin data:', error);
      return { hasData: false };
    }
  }

  return {
    loadAccountData,
    loadIntegrationsData,
    loadVisualData,
    loadPreferencesData,
    loadStatsData,
    loadAdminData,
  };
}
