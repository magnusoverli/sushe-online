/**
 * Server-side access to the Gothic Precision ornaments (logo, thorn,
 * thorned rule, Add album seal). The builders live in utils/gothic-ornaments.mjs so the
 * browser bundle renders the same markup.
 */
const {
  gothicAddSeal,
  gothicLogo,
  gothicRule,
  gothicThorn,
} = require('../utils/gothic-ornaments.mjs');

module.exports = { gothicAddSeal, gothicLogo, gothicRule, gothicThorn };
