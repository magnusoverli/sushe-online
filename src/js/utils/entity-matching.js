/**
 * Browser-side entry to the shared entity matching helpers
 * (utils/entity-matching.js, also used by the server).
 */
import * as matching from '../../../utils/entity-matching.js';

export const {
  artistImageNameKey,
  externalMatchKey,
  qualifiedArtistCandidates,
} = matching;
