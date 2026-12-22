import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'path';
import { browserData } from './scripts/browser-data.mjs';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [browserData(rootDir)],
  publicDir: false,
  base: '/js/',
  build: {
    rolldownOptions: {
      // One entry per page; views load them via viteAsset('<entry path>').
      input: {
        main: path.resolve(rootDir, 'src/js/main.js'),
        auth: path.resolve(rootDir, 'src/js/auth.js'),
        'aggregate-list': path.resolve(rootDir, 'src/js/aggregate-list.js'),
        'extension-auth': path.resolve(rootDir, 'src/js/extension-auth.js'),
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        codeSplitting: {
          groups: [
            // AOTY and extension auth only need the page data and CSRF helpers.
            // Claim them before the import/export group collects its dependencies.
            {
              name: 'page-data',
              test: /\/modules\/(page-data|csrf-headers)\.js$/,
              priority: 1,
            },
            { name: 'import-export', test: /\/modules\/import-export\.js$/ },
          ],
        },
      },
    },
    outDir: path.resolve(rootDir, 'public/js'),
    emptyOutDir: true,
    manifest: true,
    // The emoji-data chunk is a lazily imported data blob (~479 kB raw,
    // ~77 kB gzipped) that grows with each Emoji release, so it does not
    // affect initial page load. Headroom above it keeps the warning
    // meaningful for chunks that do.
    chunkSizeWarningLimit: 700,
    sourcemap: false,
    target: 'es2020', // Modern browsers, smaller output
    cssCodeSplit: true,
    assetsInlineLimit: 4096, // Inline small assets as base64
  },
});
