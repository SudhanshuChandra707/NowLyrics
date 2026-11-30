// Builds the NowLyrics browser extension into browser-extension/dist:
//   - the lyrics screen (web/index.html + assets), built by Vite with relative paths
//   - background.js, content.js, page-hook.js as self-contained IIFE bundles
//   - manifest.json and icons
// Then load browser-extension/dist with "Load unpacked" in chrome://extensions or brave://extensions.
import { build } from 'vite';
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const dist = path.join(here, 'dist');

rmSync(dist, { recursive: true, force: true });

// 1) Lyrics screen.
await build({
  root: path.join(repo, 'web'),
  base: './',
  logLevel: 'warn',
  build: { outDir: dist, emptyOutDir: true, target: 'es2022' },
});

// 2) Extension scripts (no shared chunks: content scripts can't use ES imports).
for (const name of ['background', 'content', 'page-hook']) {
  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir: dist,
      emptyOutDir: false,
      target: 'es2022',
      minify: true,
      lib: {
        entry: path.join(here, 'src', `${name}.ts`),
        formats: ['iife'],
        name: name.replace(/-/g, '_'),
        fileName: () => `${name}.js`,
      },
    },
  });
}

// 3) Manifest and icons.
cpSync(path.join(here, 'manifest.json'), path.join(dist, 'manifest.json'));
mkdirSync(path.join(dist, 'icons'), { recursive: true });
if (existsSync(path.join(here, 'icons'))) cpSync(path.join(here, 'icons'), path.join(dist, 'icons'), { recursive: true });

console.log('Built NowLyrics extension →', dist);
