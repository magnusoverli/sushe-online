import {
  formatReleaseDate,
  isYearMismatch,
  extractYearFromDate,
} from '../../utils/date-utils.js';
import { findTrackIndex } from '../../../../utils/track-reference.mjs';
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

function trackFields(album, prefix, deps) {
  const identifier = album[`${prefix}_track`] || '';
  const pick = processTrackPick(identifier, album.tracks, deps);
  return {
    [`${prefix}Track`]: identifier,
    [`${prefix}TrackDisplay`]: pick.display,
    [`${prefix}TrackClass`]: pick.class,
    [`${prefix}TrackDuration`]: pick.duration,
    [`${prefix}TrackName`]: pick.name,
  };
}

function releaseFields(date, listYear) {
  const yearMismatch = isYearMismatch(date, listYear);
  return {
    releaseDate: formatReleaseDate(date),
    yearMismatch,
    yearMismatchTooltip: yearMismatch
      ? `Release year (${extractYearFromDate(date)}) doesn't match list year (${listYear})`
      : '',
  };
}

function textFields(key, value, placeholder) {
  return {
    [key]: value || '',
    [`${key}Display`]: value || placeholder,
    [`${key}Class`]: value ? 'text-gray-300' : EMPTY_FIELD_CLASS,
  };
}

export function createAlbumDataProcessor(deps = {}) {
  const { getCurrentList, getListMetadata, getMainRank = () => null } = deps;

  function processAlbumData(album, index) {
    const list = getListMetadata(getCurrentList());
    const genre2 = ['Genre 2', '-'].includes(album.genre_2)
      ? ''
      : album.genre_2;
    const coverImageUrl = album.cover_image_url || '';

    return {
      position: list?.isMain ? index + 1 : getMainRank(album.album_id),
      albumId: album.album_id || '',
      albumName: album.album || 'Unknown Album',
      artist: album.artist || 'Unknown Artist',
      ...releaseFields(album.release_date || '', list?.year || null),
      ...textFields('country', album.country, 'Country'),
      ...textFields('genre1', album.genre_1, 'Genre 1'),
      ...textFields('genre2', genre2, 'Genre 2'),
      comment: album.comments === 'Comment' ? '' : album.comments || '',
      comment2: album.comments_2 === 'Comment 2' ? '' : album.comments_2 || '',
      coverImageUrl,
      coverThumbUrl: album.cover_thumb_url || coverImageUrl,
      coverImage: album.cover_image || '',
      imageFormat: album.cover_image_format || 'PNG',
      ...trackFields(album, 'primary', deps),
      ...trackFields(album, 'secondary', deps),
      hasSecondaryTrack: !!album.secondary_track,
      summary: album.summary || '',
      summarySource: album.summary_source || album.summarySource || '',
      availability: Array.isArray(album.availability) ? album.availability : [],
      availabilityLinks: Array.isArray(album.availability_links)
        ? album.availability_links
        : [],
      taxonomy: album.taxonomy || null,
      recommendedBy: album.recommended_by || null,
      recommendedAt: album.recommended_at || null,
      isDisqualified: album.is_disqualified === true,
      disqualificationReason: album.disqualification_reason || '',
    };
  }

  return { processAlbumData };
}
