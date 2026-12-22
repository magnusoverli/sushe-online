const REQUIRED_CONFIRMATIONS = 2;

function createDefaultAggregateStatus() {
  return {
    exists: false,
    revealed: false,
    locked: false,
    confirmations: [],
    confirmationCount: 0,
    requiredConfirmations: REQUIRED_CONFIRMATIONS,
  };
}

function createAggregateStatus(row, confirmations, locked) {
  return {
    exists: true,
    revealed: row.revealed,
    revealedAt: row.revealed_at,
    computedAt: row.computed_at,
    locked,
    lockAt: row.lock_at ?? null,
    totalAlbums: row.stats?.totalAlbums || 0,
    rankDistribution: row.stats?.rankDistribution || {},
    confirmations,
    confirmationCount: confirmations.length,
    requiredConfirmations: REQUIRED_CONFIRMATIONS,
  };
}

module.exports = {
  REQUIRED_CONFIRMATIONS,
  createDefaultAggregateStatus,
  createAggregateStatus,
};
