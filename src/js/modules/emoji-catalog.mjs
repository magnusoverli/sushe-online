import compact from 'emojibase-data/en/compact.json' with { type: 'json' };
import aliases from 'emojibase-data/en/shortcodes/github.json' with { type: 'json' };

// Native imports retain every alias. Vite joins and compacts these rows at build time.
function withAliases(row) {
  const entry = { ...row, shortcode: aliases[row.hexcode] };
  if (row.skins) entry.skins = row.skins.map(withAliases);
  return entry;
}

export const rows = compact.map(withAliases);
