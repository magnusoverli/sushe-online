/**
 * Reveal phases for the first-view "burning" reveal, based on POSITIONS
 * (ranks), not indices:
 * - Ranks > 40: reveal in groups of 20 (bottom-to-top)
 * - Ranks 6-40: reveal in groups of 5 (bottom-to-top)
 * - Ranks 1-5: individual reveal (all albums sharing that rank together)
 * - Tied albums are NEVER split across bulk groups
 */

const TOP_RANKS = [5, 4, 3, 2, 1];
const FAR_BULK_MIN_RANK = 40;
const FAR_BULK_SIZE = 20;
const NEAR_BULK_SIZE = 5;

/** Batch items bottom-up, extending a full batch to keep ties together. */
function createBatches(items, batchSize) {
  const batches = [];
  let currentBatch = [];

  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    currentBatch.push(item.idx);

    if (currentBatch.length >= batchSize) {
      while (i > 0 && items[i - 1].rank === item.rank) {
        i--;
        currentBatch.push(items[i].idx);
      }
      batches.push([...currentBatch]);
      currentBatch = [];
    }
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }
  return batches;
}

/**
 * @param {Array<{rank: number}>} albums - in list order
 * @returns {Array<{indices: number[], label: string, isBulk: boolean, rank?: number}>}
 */
export function calculateRevealPhases(albums) {
  const phases = [];
  if (albums.length === 0) return phases;

  const indexed = albums.map((album, idx) => ({ idx, rank: album.rank }));
  const farBulkItems = indexed.filter((item) => item.rank > FAR_BULK_MIN_RANK);
  const nearBulkItems = indexed.filter(
    (item) => item.rank > 5 && item.rank <= FAR_BULK_MIN_RANK
  );

  const bulkBatches = [
    ...createBatches(farBulkItems, FAR_BULK_SIZE),
    ...createBatches(nearBulkItems, NEAR_BULK_SIZE),
  ];
  bulkBatches.forEach((indices, idx) => {
    const label = idx === 0 ? 'Begin Reveal' : 'Continue...';
    phases.push({ indices, label, isBulk: true });
  });

  for (const rank of TOP_RANKS) {
    const indices = indexed
      .filter((item) => item.rank === rank)
      .map((item) => item.idx);
    if (indices.length > 0) {
      phases.push({
        indices,
        label: 'Reveal #' + rank + (rank === 1 ? '!' : ''),
        isBulk: false,
        rank,
      });
    }
  }

  return phases;
}
