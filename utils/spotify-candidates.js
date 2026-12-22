/**
 * Keep the first match across query variants before scoring.
 * @template {{id?: unknown}} T
 * @param {T[]} candidates
 * @returns {T[]}
 */
function dedupeCandidatesById(candidates) {
  const seen = new Set();
  const deduped = [];
  for (const candidate of candidates) {
    if (!candidate?.id || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    deduped.push(candidate);
  }
  return deduped;
}

module.exports = { dedupeCandidatesById };
