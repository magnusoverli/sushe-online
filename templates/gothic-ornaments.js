/**
 * Server-side access to the Gothic Precision ornaments (logo, thorn,
 * thorned rule). The builders live in utils/gothic-ornaments.mjs so the
 * browser bundle renders the same markup.
 */
const {
  gothicLogo,
  gothicRule,
  gothicThorn,
} = require('../utils/gothic-ornaments.mjs');

module.exports = { gothicLogo, gothicRule, gothicThorn };
