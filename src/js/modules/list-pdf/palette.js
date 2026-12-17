const graphite = {
  background: '#0c0d0f',
  rows: '#14171c',
  separator: '#3b414a',
  placeholder: '#1c2129',
  border: '#5b6a7d',
  ink: '#f7f6f3',
  body: '#dae0e8',
  muted: '#b0bac8',
  numbers: '#bed4e8',
  accent: '#c0d0e0',
  mismatch: '#e6bb79',
  disqualified: '#f3a8a6',
  divider: '#8e696c',
  reason: '#d0bdc0',
};

const print = {
  // Leave the paper unpainted, including the header and footer.
  background: null,
  rows: null,
  separator: '#bfc5cc',
  placeholder: '#f4f5f6',
  border: '#8995a0',
  ink: '#14171c',
  body: '#292f37',
  muted: '#505b67',
  numbers: '#29455c',
  accent: '#36556e',
  mismatch: '#895009',
  disqualified: '#982e32',
  divider: '#ae787a',
  reason: '#653e43',
};

export function paletteFor(theme) {
  return theme === 'light' ? print : graphite;
}
