/**
 * Year Lock Utilities
 *
 * Frontend helpers for checking year lock status and handling locked year UI
 */

import { setFieldLocked, setYearLockDisabled } from './list-lock-controls.js';
import { apiCall } from './api-client.js';
import { stateEvents } from './state-events.js';

async function fetchLockState() {
  try {
    return await apiCall('/api/locked-years');
  } catch (err) {
    console.error('Error fetching locked years:', err);
    return null;
  }
}

/**
 * Cache for locked years to reduce API calls
 */
let lockedYearsCache = null;
let pendingYears = null;
let cacheTimestamp = 0;
const CACHE_DURATION = 30000; // 30 seconds
const MAX_TIMER_DELAY = 2 ** 31 - 1;
let deadlineTimer;
const listeners = new Set();

function recheckLocks() {
  cacheTimestamp = 0;
  pendingYears = null;
  return getLockedYears();
}

stateEvents.subscribe('year-locks', recheckLocks);

export function onYearLocksLoaded(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function scheduleRefresh(delay) {
  clearTimeout(deadlineTimer);
  if (!Number.isFinite(delay)) return;
  // Recheck with the server: another admin may have changed the deadline.
  deadlineTimer = setTimeout(
    recheckLocks,
    Math.min(MAX_TIMER_DELAY, Math.max(1, delay))
  );
}

/**
 * Get locked years from cache or fetch if expired
 * @returns {Promise<number[]>} Array of locked year numbers
 */
export async function getLockedYears() {
  const now = Date.now();
  if (lockedYearsCache && now - cacheTimestamp < CACHE_DURATION) {
    return lockedYearsCache;
  }

  // The sidebar and the current list need the same answer on startup.
  const request = (pendingYears ??= fetchLockState());
  const state = await request;
  if (pendingYears !== request) return getLockedYears();
  pendingYears = null;
  const previous = lockedYearsCache;
  cacheTimestamp = now;
  if (!state) {
    scheduleRefresh(CACHE_DURATION);
    return (lockedYearsCache ??= []);
  }
  lockedYearsCache = (state.years || []).map(Number);
  scheduleRefresh(state.nextLockInMs);
  for (const listener of listeners)
    listener(lockedYearsCache, previous, state.schedules, state.nextLockInMs);
  return lockedYearsCache;
}

/**
 * Invalidate the locked years cache
 * Call this after locking/unlocking a year
 */
export function invalidateLockedYearsCache() {
  lockedYearsCache = null;
  pendingYears = null;
  cacheTimestamp = 0;
}

/**
 * Check if a year is locked (using cache)
 * @param {number|null} year - Year to check
 * @returns {Promise<boolean>} True if year is locked
 */
export async function isYearLocked(year) {
  if (!year) return false;

  const lockedYears = await getLockedYears();
  return lockedYears.includes(Number(year));
}

/**
 * Check if a specific list is locked
 * A list is locked only if the year is locked AND the list is the main list
 * @param {number|null} year - Year to check
 * @param {boolean} isMain - Whether the list is the main list
 * @returns {Promise<boolean>} True if list is locked
 */
export async function isListLocked(year, isMain) {
  if (!year || !isMain) return false;
  return await isYearLocked(year);
}

/**
 * Synchronous lock check against the populated cache.
 * Returns false if the cache has not yet been populated — callers must treat
 * this as advisory (the server remains authoritative via YEAR_LOCKED 403).
 * @param {number|null} year - Year to check
 * @returns {boolean}
 */
export function isYearLockedSync(year) {
  if (!year) return false;
  if (!lockedYearsCache) return false;
  return lockedYearsCache.includes(Number(year));
}

/**
 * Synchronous list-lock check. Same caveats as isYearLockedSync.
 * @param {number|null} year
 * @param {boolean} isMain
 * @returns {boolean}
 */
export function isListLockedSync(year, isMain) {
  if (!year || !isMain) return false;
  return isYearLockedSync(year);
}

// ============ YEAR LOCK UI HELPERS ============

function setListLockUI(container, locked) {
  container?.toggleAttribute('data-list-locked', locked);
  container?.querySelectorAll?.('[data-field-trigger]').forEach((cell) => {
    setFieldLocked(cell, locked);
  });
  setYearLockDisabled(document.getElementById('addAlbumFAB'), locked);
  setYearLockDisabled(container?.querySelector('[data-g-add-album]'), locked);
}

export function showYearLockUI(container) {
  setListLockUI(container, true);
}

export function clearYearLockUI(
  container = document.getElementById('albumContainer')
) {
  setListLockUI(container, false);
}
