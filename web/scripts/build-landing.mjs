// Pre-renders the public product page. The source uses <i data-icon="name">
// placeholders; they become inline Lucide SVGs here, so the page ships with no
// icon font, no emoji and no client-side rendering for search engines to miss.
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'landing', 'home.html');
const out = join(root, 'public', 'home.html');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const cache = new Map();
async function iconNode(name) {
  if (!cache.has(name)) {
    const file = join(root, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons', `${name}.mjs`);
    const text = await readFile(file, 'utf8').catch(() => {
      throw new Error(`Unknown icon "${name}"`);
    });
    // Renamed icons are kept as one-line re-exports of their new name.
    const alias = !text.includes('__iconData') && text.match(/from '\.\/([a-z0-9-]+)\.mjs'/);
    if (alias) {
      cache.set(name, await iconNode(alias[1]));
      return cache.get(name);
    }
    const mod = await import(pathToFileURL(file).href);
    cache.set(name, mod.__iconData.node);
  }
  return cache.get(name);
}

async function svg(name, extraClass) {
  const children = (await iconNode(name))
    .map(([tag, attrs]) => {
      const a = Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
      return `<${tag} ${a}/>`;
    })
    .join('');
  const cls = ['ic', extraClass].filter(Boolean).join(' ');
  return `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children}</svg>`;
}

let html = await readFile(src, 'utf8');
const matches = [...html.matchAll(/<i data-icon="([a-z0-9-]+)"(?: class="([^"]*)")?><\/i>/g)];
for (const m of matches) {
  html = html.replace(m[0], await svg(m[1], m[2]));
}
html = html.replaceAll('__BUILD__', Date.now().toString(36));

await writeFile(out, html);

// The product page uses the same typeface as the app, self-hosted.
await mkdir(join(root, 'public', 'site'), { recursive: true });
await copyFile(
  join(root, 'node_modules', '@fontsource-variable', 'inter', 'files', 'inter-latin-wght-normal.woff2'),
  join(root, 'public', 'site', 'inter.woff2'),
);

console.log(`landing: ${matches.length} icons (${cache.size} distinct) -> public/home.html`);
