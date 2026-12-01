// Historical migration 039 imports this name when replaying old databases.
const { normalizeForExternalApi } = require('./normalization');

module.exports = { normalizeForLastfm: normalizeForExternalApi };
