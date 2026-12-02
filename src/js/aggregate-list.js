/**
 * Entry for the aggregate list (AOTY) page — views/aggregate-list-page.ejs.
 *
 * Shows the locked placeholder view until the list is revealed, then either
 * the dramatic first-view reveal or the plain list for returning viewers.
 */
import { escapeHtml } from './modules/html-utils.js';
import { readPageData } from './modules/page-data.js';
import { createAggregateListApi } from './aggregate-list/api.js';
import { renderAggregateList } from './aggregate-list/cards.js';
import { renderPendingReveal } from './aggregate-list/pending.js';
import { renderDramaticReveal } from './aggregate-list/reveal.js';

async function markRevealAsSeen(api) {
  try {
    await api.markSeen();
    console.log('Reveal marked as seen');
  } catch (err) {
    console.error('Failed to mark reveal as seen:', err);
  }
}

async function renderRevealed(container, api) {
  const data = await api.getList();
  try {
    const seenStatus = await api.hasSeen();
    if (seenStatus.hasSeen) {
      renderAggregateList(container, data.data);
    } else {
      renderDramaticReveal(container, data.data, {
        onComplete: () => markRevealAsSeen(api),
      });
    }
  } catch (seenErr) {
    console.warn(
      'Could not check reveal status, using normal render:',
      seenErr
    );
    renderAggregateList(container, data.data);
  }
}

export async function loadAggregateList({ container, api }) {
  try {
    const status = await api.getStatus();
    if (status.revealed) {
      await renderRevealed(container, api);
    } else {
      renderPendingReveal(container, status);
    }
  } catch (err) {
    container.innerHTML =
      '<div class="text-center py-12"><i class="fas fa-exclamation-triangle text-4xl text-red-500 mb-4"></i><p class="text-gray-400">' +
      escapeHtml(err.message) +
      '</p></div>';
  }
}

const { year, csrfToken } = readPageData();
const container = document.getElementById('aggregateListContent');
if (container && year) {
  loadAggregateList({
    container,
    api: createAggregateListApi({ year, csrfToken }),
  });
}
