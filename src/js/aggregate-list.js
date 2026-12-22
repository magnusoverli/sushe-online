/**
 * Entry for the aggregate list (AOTY) page — views/aggregate-list-page.ejs.
 *
 * Shows the locked placeholder view until the list is revealed, then the list.
 */
import { initializeAudio } from './modules/my-audio/player.js';
import { escapeHtml } from './utils/html-utils.js';
import { readPageData } from './modules/page-data.js';
import { createAggregateListApi } from './aggregate-list/api.js';
import { mountAggregateList } from './aggregate-list/contributor-filter.js';
import { renderPendingReveal } from './aggregate-list/pending.js';

async function renderRevealed(container, api) {
  const { data } = await api.getList();
  mountAggregateList(container, data);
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
      '<div class="text-center py-12"><i class="fas fa-exclamation-triangle text-4xl text-danger mb-4"></i><p class="text-gray-400">' +
      escapeHtml(err.message) +
      '</p></div>';
  }
}

const { year, csrfToken } = readPageData();
const container = document.getElementById('aggregateListContent');
if (container && year) {
  initializeAudio();
  loadAggregateList({
    container,
    api: createAggregateListApi({ year, csrfToken }),
  });
}
