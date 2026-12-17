import {
  albumMutableFingerprint,
  fingerprintIdentity,
} from '../album-display-shared.js';

const MAX_FIELD_UPDATES = 15;

// A single insertion/removal can reuse all other rows only when their
// contents also match. A concurrent edit must not be marked as rendered.
function singleDifference(longer, shorter) {
  let index = 0;
  while (index < shorter.length && longer[index] === shorter[index]) index++;
  for (let i = index; i < shorter.length; i++) {
    if (longer[i + 1] !== shorter[i]) return -1;
  }
  return index;
}

export function detectUpdateType(
  previous,
  albums,
  { incrementalEnabled = true, allowBulkFieldUpdate = false, snapshot } = {}
) {
  if (!incrementalEnabled || !previous) return 'FULL_REBUILD';
  const delta = albums.length - previous.length;
  if (Math.abs(delta) > 1) return 'FULL_REBUILD';

  const next = snapshot ?? albums.map(albumMutableFingerprint);
  if (delta === 1) {
    const index = singleDifference(next, previous);
    return index < 0
      ? 'FULL_REBUILD'
      : { type: 'SINGLE_ADD', album: albums[index], index };
  }
  if (delta === -1) {
    const index = singleDifference(previous, next);
    return index < 0 ? 'FULL_REBUILD' : { type: 'SINGLE_REMOVE', index };
  }

  let fieldChanges = 0;
  let moved = false;
  for (let i = 0; i < next.length; i++) {
    if (previous[i] === next[i]) continue;
    if (fingerprintIdentity(previous[i]) !== fingerprintIdentity(next[i])) {
      moved = true;
    } else {
      fieldChanges++;
    }
    // In-place field edits cannot transfer row-specific event handlers.
    if (moved && fieldChanges) return 'FULL_REBUILD';
    if (!allowBulkFieldUpdate && fieldChanges > MAX_FIELD_UPDATES)
      return 'FULL_REBUILD';
  }
  if (moved) return 'POSITION_UPDATE';
  return fieldChanges ? 'FIELD_UPDATE' : 'NO_CHANGE';
}
