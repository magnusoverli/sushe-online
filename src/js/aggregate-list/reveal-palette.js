/**
 * Colours for the aggregate reveal effects (embers, pulses, bursts,
 * confetti, the #1 celebration). They reference the design tokens, so the
 * effects follow the palette: gold, silver and bronze from the medal
 * tokens, slate where the lower ranks used to be purple.
 */
const token = (name) => `var(--${name})`;
const tint = (name, percent) =>
  `color-mix(in srgb, var(--${name}) ${percent}%, transparent)`;

export const GOLD_COLORS = [
  token('palette-amber-500'),
  token('medal-gold'),
  token('palette-porcelain'),
];
export const SILVER_COLORS = [
  token('palette-silver'),
  token('medal-silver'),
  token('palette-porcelain'),
];
export const BRONZE_COLORS = [
  token('palette-orange-600'),
  token('medal-bronze'),
  token('palette-orange-400'),
];

// Ember colours get more golden for top positions (intensity 1 = #1).
export const EMBER_COLORS = {
  5: [token('palette-slate-600'), token('palette-slate-500')],
  4: [token('palette-slate-500'), token('palette-slate-400')],
  3: BRONZE_COLORS,
  2: SILVER_COLORS,
  1: GOLD_COLORS,
};
export const DEFAULT_EMBER_COLORS = [token('palette-orange-500')];

// Screen pulse tint per rank, building in intensity from 5 to 2.
export const PULSE_COLORS = {
  5: tint('palette-slate-500', 15),
  4: tint('palette-slate-400', 25),
  3: tint('medal-bronze', 35),
  2: tint('medal-silver', 40),
};

// The #1 celebration: festive, but within the cold spectrum.
export const CELEBRATION_COLORS = [
  token('medal-gold'),
  token('palette-amber-500'),
  token('palette-glacial'),
  token('palette-silver'),
  token('palette-porcelain'),
  token('palette-blue-400'),
  token('palette-slate-400'),
  token('palette-green-400'),
];
