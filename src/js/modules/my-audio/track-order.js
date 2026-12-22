// Present one sequence, retaining the original storage slots for replacements.
export function trackOrder(tracks) {
  const lengths = new Map();
  for (const track of tracks) {
    const disc = Number(track?.disc) || 1;
    const position = Number(track?.number ?? track?.position) || 0;
    lengths.set(disc, Math.max(lengths.get(disc) || 0, position));
  }
  let offset = 0;
  const offsets = new Map();
  for (const disc of [...lengths.keys()].sort((a, b) => a - b)) {
    offsets.set(disc, offset);
    offset += lengths.get(disc);
  }
  const starts = [...offsets].reverse();
  return {
    number: (track) => (offsets.get(track.disc) || 0) + track.position,
    slot(number) {
      const [disc, start] = starts.find(([, base]) => number > base) || [1, 0];
      return { disc, position: number - start };
    },
  };
}
