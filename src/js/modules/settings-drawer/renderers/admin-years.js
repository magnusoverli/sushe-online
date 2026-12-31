import { gothicIcon } from '../../../../../templates/gothic-icons.js';
import { escapeHtml } from '../../../utils/html-utils.js';
import { getCurrentUser } from '../../app-state.js';
import { renderLockSchedule } from '../year-lock-schedule.js';
import { renderYearStats } from './admin-metrics.js';
import { group } from './settings-elements.js';

const DEFAULT_CONFIRMATIONS = 2;

export function isFinalVote(status = {}) {
  return (
    (status.confirmationCount || 0) + 1 >=
    (status.requiredConfirmations || DEFAULT_CONFIRMATIONS)
  );
}

function revealStatus(status) {
  if (status.revealed)
    return '<span class="settings-connection connected">Revealed</span>';
  const needed = status.requiredConfirmations || DEFAULT_CONFIRMATIONS;
  return `<span class="settings-datum">${Number(status.confirmationCount || 0)}/${Number(needed)} Confirmations</span>`;
}

function yearButton(year, className, label, attrs = '') {
  return `<button class="settings-button ${className}" data-year="${year}" ${attrs}>${label}</button>`;
}

function lockActions(year, status, recStatus) {
  const locked = Boolean(status.locked);
  const recommendationsLocked = Boolean(recStatus?.locked);
  return `<p class="settings-description">Locking the year makes main lists read-only and pauses contributor changes. Unlock recommendations to manage recommenders.</p>
    <div class="flex flex-wrap gap-2">
      ${yearButton(year, 'aggregate-toggle-lock', locked ? 'Unlock year' : 'Lock year', `data-locked="${locked}"`)}
      ${renderLockSchedule(year, status)}
      ${yearButton(year, 'aggregate-manage-contributors', 'Manage contributors', locked ? 'disabled' : '')}
    </div>
    <div class="flex flex-wrap gap-2">
      ${yearButton(year, 'recommendation-toggle-lock', recommendationsLocked ? 'Unlock recommendations' : 'Lock recommendations', `data-locked="${recommendationsLocked}"`)}
      ${yearButton(year, 'recommendation-manage-access', 'Manage recommenders', recommendationsLocked ? 'disabled' : '')}
    </div>`;
}

function revealActions(year, status) {
  if (status.revealed) return '';
  const votes = status.confirmations || [];
  const confirmed = votes.some(
    (vote) => vote.username === getCurrentUser()?.username
  );
  const names = votes
    .map((vote) => escapeHtml(vote.username || 'Unknown'))
    .join(', ');
  const finalVote = !confirmed && isFinalVote(status);
  return `${names ? `<p class="settings-description">Confirmed by ${names}</p>` : ''}
    ${finalVote ? '<p class="settings-description">Your confirmation will publish this list.</p>' : ''}
    ${confirmed ? yearButton(year, 'aggregate-revoke-confirm', 'Revoke confirmation') : yearButton(year, 'aggregate-confirm-reveal g-btn-outline', 'Confirm reveal')}`;
}

function renderYear({ year: rawYear, status = {}, recStatus, stats }) {
  const year = Number(rawYear);
  const panel = `aggregate-year-content-${year}`;
  const lock = '<i class="fas fa-lock" aria-label="Year locked"></i>';
  return `<div class="aggregate-year-item" data-year="${year}">
    <button class="aggregate-year-toggle" data-year="${year}" aria-expanded="false" aria-controls="${panel}">
      ${gothicIcon('right', { className: 'aggregate-year-chevron' })}
      <span class="settings-label">${year}</span>
      ${status.locked ? lock : ''}
      ${revealStatus(status)}
    </button>
    <div id="${panel}" class="aggregate-year-content hidden">
      <div class="space-y-3 pb-4">
        ${!status.revealed && stats ? `<div id="aggregate-year-stats-${year}">${renderYearStats(stats)}</div>` : ''}
        ${lockActions(year, status, recStatus)}
        <div class="settings-reveal">
          ${revealActions(year, status)}
          <a href="/aggregate-list/${year}" class="settings-button" target="_blank" rel="noopener">${status.revealed ? 'View list' : 'Open page'}</a>
          ${yearButton(year, 'aggregate-recompute', 'Recompute')}
          ${yearButton(year, 'aggregate-audit', 'Audit data')}
        </div>
      </div>
    </div>
  </div>`;
}

export function renderYears(years) {
  const empty =
    '<p class="settings-description">No main lists found. Members can mark a list as their main list for a year.</p>';
  return group(
    'Aggregate lists',
    years.length ? years.map(renderYear).join('') : empty
  );
}
