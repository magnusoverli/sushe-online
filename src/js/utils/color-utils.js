/**
 * Browser-side entry to the shared colour helpers (utils/color-utils.js).
 * Used to recompute the --accent-* variables live when the user changes
 * their accent colour, with the same formulas the server uses, and for the
 * shared default accent.
 */
import * as colorUtils from '../../../utils/color-utils.js';

export const { adjustColor, colorWithOpacity, DEFAULT_ACCENT } = colorUtils;
