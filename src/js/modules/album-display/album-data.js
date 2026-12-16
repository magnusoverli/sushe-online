import {
  formatReleaseDate,
  isYearMismatch,
  extractYearFromDate,
} from '../../utils/date-utils.js';
import { findTrackIndex } from '../../utils/track-reference.js';
import { EMPTY_FIELD_CLASS } from './empty-field.js';

function formatTrackPickDuration(duration) {
  if (typeof duration !== 'string') return '';
  const match = duration.match(/^(\d+):(\d{2})$/);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : duration;
}

/**
 * A picked track as "#n - Name" (display) and as the bare name, which the
 * Gothic phone card shows without the number.
 */
function formatTrackPick(trackName, trackNumber) {
  const match = trackName.match(/^(\d+)(?:\.\s+|\s+-\s+)(.+)$/);
  const name = match?.[2] || trackName;
  const number = trackNumber || match?.[1] || null;
  return { display: number ? `#${number} - ${name}` : name, name };
}

/**
 * Build the selected-track display shared by initial rendering and in-place updates.
 */
export function processTrackPick(trackIdentifier, tracks, deps = {}) {
  const { getTrackName, getTrackLength, formatTrackTime } = deps;

  if (!trackIdentifier) {
    return { display: '', name: '', class: EMPTY_FIELD_CLASS, duration: '' };
  }

  if (Array.isArray(tracks)) {
    const trackIndex = findTrackIndex(trackIdentifier, tracks);
    if (trackIndex >= 0) {
      const trackMatch = tracks[trackIndex];
      const trackName = getTrackName(trackMatch);
      const trackNumber =
        trackMatch?.position || trackMatch?.number || trackIndex + 1;
      const duration = formatTrackPickDuration(
        formatTrackTime(getTrackLength(trackMatch))
      );
      return {
        ...formatTrackPick(trackName, trackNumber),
        class: 'text-gray-300',
        duration,
      };
    }
  }

  if (trackIdentifier.match(/^#?\d+$/)) {
    const number = trackIdentifier.replace(/^#/, '');
    return {
      display: `#${number} - Track ${number}`,
      name: `Track ${number}`,
      class: 'text-gray-300',
      duration: '',
    };
  }

  return {
    ...formatTrackPick(trackIdentifier),
    class: 'text-gray-300',
    duration: '',
  };
}

export function createAlbumDataProcessor(deps = {}) {
  const {
    getCurrentList,
    getListMetadata,
    getTrackName,
    getTrackLength,
    formatTrackTime,
  } = deps;

  function processAlbumData(album, index) {
    const currentList = getCurrentList();
    const albumId = album.album_id || '';
    const albumName = album.album || 'Unknown Album';
    const artist = album.artist || 'Unknown Artist';
    const rawReleaseDate = album.release_date || '';
    const releaseDate = formatReleaseDate(rawReleaseDate);

    const listMeta = getListMetadata(currentList);
    const listYear = listMeta?.year || null;

    const isMain = listMeta?.isMain || false;
    const position = isMain ? index + 1 : null;
    const yearMismatch = isYearMismatch(rawReleaseDate, listYear);
    const releaseYear = extractYearFromDate(rawReleaseDate);
    const yearMismatchTooltip = yearMismatch
      ? `Release year (${releaseYear}) doesn't match list year (${listYear})`
      : '';

    const country = album.country || '';
    const countryDisplay = country || 'Country';
    const countryClass = country ? 'text-gray-300' : EMPTY_FIELD_CLASS;

    const genre1 = album.genre_1 || '';
    const genre1Display = genre1 || 'Genre 1';
    const genre1Class = genre1 ? 'text-gray-300' : EMPTY_FIELD_CLASS;

    let genre2 = album.genre_2 || '';
    if (genre2 === 'Genre 2' || genre2 === '-') genre2 = '';
    const genre2Display = genre2 || 'Genre 2';
    const genre2Class = genre2 ? 'text-gray-300' : EMPTY_FIELD_CLASS;

    let comment = album.comments || '';
    if (comment === 'Comment') comment = '';

    let comment2 = album.comments_2 || '';
    if (comment2 === 'Comment 2') comment2 = '';

    const coverImageUrl = album.cover_image_url || '';
    const coverThumbUrl = album.cover_thumb_url || coverImageUrl;
    const coverImage = album.cover_image || '';
    const imageFormat = album.cover_image_format || 'PNG';

    const primaryTrack = album.primary_track || '';
    const primaryData = processTrackPick(primaryTrack, album.tracks, {
      getTrackName,
      getTrackLength,
      formatTrackTime,
    });

    const secondaryTrack = album.secondary_track || '';
    const secondaryData = processTrackPick(secondaryTrack, album.tracks, {
      getTrackName,
      getTrackLength,
      formatTrackTime,
    });

    const summary = album.summary || '';
    const summarySource = album.summary_source || album.summarySource || '';

    const recommendedBy = album.recommended_by || null;
    const recommendedAt = album.recommended_at || null;
    const isDisqualified = album.is_disqualified === true;
    const disqualificationReason = album.disqualification_reason || '';

    const availability = Array.isArray(album.availability)
      ? album.availability
      : [];

    return {
      position,
      albumId,
      albumName,
      artist,
      releaseDate,
      yearMismatch,
      yearMismatchTooltip,
      country,
      countryDisplay,
      countryClass,
      genre1,
      genre1Display,
      genre1Class,
      genre2,
      genre2Display,
      genre2Class,
      comment,
      comment2,
      coverImageUrl,
      coverThumbUrl,
      coverImage,
      imageFormat,
      primaryTrack,
      primaryTrackDisplay: primaryData.display,
      primaryTrackClass: primaryData.display
        ? primaryData.class
        : EMPTY_FIELD_CLASS,
      primaryTrackDuration: primaryData.duration,
      primaryTrackName: primaryData.name,
      secondaryTrack,
      secondaryTrackDisplay: secondaryData.display,
      secondaryTrackClass: secondaryData.display
        ? secondaryData.class
        : EMPTY_FIELD_CLASS,
      secondaryTrackDuration: secondaryData.duration,
      secondaryTrackName: secondaryData.name,
      hasSecondaryTrack: !!secondaryTrack,
      summary,
      summarySource,
      availability,
      recommendedBy,
      recommendedAt,
      isDisqualified,
      disqualificationReason,
    };
  }

  return { processAlbumData };
}
