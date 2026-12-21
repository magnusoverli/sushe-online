import { escapeHtml, getPlaceholderSvg } from '../utils/html-utils.js';

function coverImage(album, id) {
  const placeholder = getPlaceholderSvg(120).replaceAll("'", '%27');
  const url = album.hasCover
    ? `/api/albums/${encodeURIComponent(id)}/cover`
    : placeholder;
  return `<img src="${url}" alt="" class="review-cover object-cover bg-gray-900"
    onerror="this.onerror=null;this.src='${placeholder}'" />`;
}

function albumName(album) {
  return `<span class="block text-white font-medium">${escapeHtml(album.album)}</span>
    <span class="block text-gray-400 text-sm">${escapeHtml(album.artist)}</span>`;
}

export function comparisonAlbum(album, isManual) {
  const id = isManual ? album.manualId : album.albumId;
  const title = isManual
    ? 'Manual entry'
    : `Canonical (${Number(album.confidence)}% match)`;
  return `<div class="review-comparison min-w-0">
    <div class="settings-group-title mb-2">${title}</div>
    ${coverImage(album, id)}
    ${albumName(album)}
    <span class="block text-xs text-faint mt-2">ID: ${escapeHtml(id)}</span>
  </div>`;
}

function variantDetails(member) {
  const genres = [member.genre_1, member.genre_2]
    .filter((genre) => genre && String(genre).trim())
    .join(', ');
  return [
    member.trackCount ? `${member.trackCount} tracks` : 'Tracks unknown',
    member.release_date || 'Date unknown',
    genres,
    `${member.listRefs} list ${member.listRefs === 1 ? 'entry' : 'entries'}`,
  ]
    .filter(Boolean)
    .map((value) => escapeHtml(value))
    .join(' · ');
}

function mergeControl(member, cluster) {
  if (member.album_id === cluster.selectedCanonicalId)
    return '<span class="settings-group-title">Keep</span>';

  return `<label class="merge-target-control inline-flex items-center gap-2 text-sm cursor-pointer">
    <input type="checkbox" class="merge-target-checkbox" data-album-id="${escapeHtml(member.album_id)}"
      aria-label="Merge ${escapeHtml(member.artist)} – ${escapeHtml(member.album)} into the kept album"
      ${cluster.mergeTargets.has(member.album_id) ? 'checked' : ''} />
    Merge
  </label>`;
}

export function duplicateVariant(member, cluster) {
  const kept = member.album_id === cluster.selectedCanonicalId;
  const id = escapeHtml(member.album_id);
  const name = `${escapeHtml(member.artist)} – ${escapeHtml(member.album)}`;
  return `<div class="duplicate-variant-row">
    <button type="button" class="duplicate-variant-choice flex gap-3 items-center text-left"
      data-variant-id="${id}" aria-label="Keep ${name}" aria-pressed="${kept}">
      ${coverImage(member, member.album_id)}
      <span class="min-w-0">
        ${albumName(member)}
        <span class="block text-xs text-faint mt-1">${variantDetails(member)}</span>
      </span>
    </button>
    ${mergeControl(member, cluster)}
    <button class="settings-button mark-distinct-btn" type="button" data-album-id="${id}"
      aria-label="Mark ${name} as distinct" ${kept ? 'disabled' : ''}>Distinct</button>
  </div>`;
}
