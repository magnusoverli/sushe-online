/** Only apply this to controls whose availability is owned by the year lock. */
export function setYearLockDisabled(button, disabled) {
  if (!button) return;
  button.disabled = disabled;
  button.classList.toggle('year-lock-disabled', disabled);
  if (disabled) {
    button.setAttribute('aria-disabled', 'true');
    button.title = 'Year locked';
  } else {
    button.removeAttribute('aria-disabled');
    button.removeAttribute('title');
  }
}

export function setFieldLocked(cell, locked) {
  cell.tabIndex = locked ? -1 : 0;
  if (locked) cell.setAttribute('aria-disabled', 'true');
  else cell.removeAttribute('aria-disabled');
}

// Playback, copying out and creating a recommendation don't edit this list.
export const ALBUM_WRITE_ACTIONS = {
  edit: 'editAlbumOption',
  'pick-tracks': 'pickTracksAlbumOption',
  move: 'moveAlbumOption',
  remove: 'removeAlbumOption',
  disqualification: 'disqualifyAlbumOption',
};

export function setAlbumMenuLock(locked, getButton) {
  for (const [action, id] of Object.entries(ALBUM_WRITE_ACTIONS)) {
    setYearLockDisabled(getButton(action, id), locked);
  }
}

export function isMainListLocked(meta, isYearLocked) {
  return Boolean(meta?.isMain && meta.year && isYearLocked(Number(meta.year)));
}
