import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { normalizePath } from 'vite';
import { slugifyShortName } from '../src/js/utils/emoji-names.js';

export function projectChangelog(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map(({ date, category, description, commitMessage }) => {
    const entry = { date, category, description };
    const body = commitMessage?.indexOf('\n\n') ?? -1;
    // About tests for the separator before rendering the detail toggle.
    if (body >= 0) entry.commitMessage = commitMessage.slice(body);
    return entry;
  });
}

export function projectEmoji(rows, aliases) {
  const byHexcode = new Map(Object.entries(aliases));
  function project({ hexcode, skins, ...entry }) {
    delete entry.emoticon;
    if (!entry.unicode) entry.hexcode = hexcode;
    const names = byHexcode.get(hexcode);
    // A single matching alias already comes from the label. Keep array order.
    if (names && names !== slugifyShortName(entry.label)) {
      entry.shortcode = names;
    }
    if (Array.isArray(skins)) entry.skins = skins.map(project);
    return entry;
  }
  return rows.map(project);
}

export function browserData(root) {
  const changelog = normalizePath(root) + '/src/data/changelog.json';
  const catalog = normalizePath(root) + '/src/js/modules/emoji-catalog.mjs';
  const inputs = [
    import.meta.resolve('emojibase-data/en/compact.json'),
    import.meta.resolve('emojibase-data/en/shortcodes/github.json'),
  ].map((url) => fileURLToPath(url));

  return {
    name: 'browser-data',
    enforce: 'pre',
    transform(code, id) {
      if (id === changelog)
        return JSON.stringify(projectChangelog(JSON.parse(code)));
    },
    async load(id) {
      if (id !== catalog) return;
      const data = await Promise.all(
        inputs.map(async (file) => {
          this.addWatchFile(file);
          // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only the two resolved emojibase package files above.
          return JSON.parse(await readFile(file, 'utf8'));
        })
      );
      const json = JSON.stringify(projectEmoji(...data));
      return 'export const rows = JSON.parse(' + JSON.stringify(json) + ');';
    },
  };
}
