import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.avif': 'image/avif',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};
const personal = process.argv.includes('--personal');
const assets = {};
for (const name of (await readdir('public', { recursive: true })).sort()) {
  const mime = types[extname(name)];
  if (mime)
    assets['/' + name.replaceAll('\\', '/')] = [
      mime,
      (await readFile(join('public', name))).toString('base64'),
    ];
}
if (personal) {
  // Independent installs have no feedback database or owner identity.
  for (const name of ['/insights.html', '/insights.js', '/insights.css', '/beta.js', '/feedback.css'])
    delete assets[name];
  const entry = assets['/index.html'];
  const html = Buffer.from(entry[1], 'base64')
    .toString('utf8')
    .replace(/^.*(?:src="beta\.js"|href="feedback\.css").*\r?\n/gm, '');
  entry[1] = Buffer.from(html).toString('base64');
}
const offline = Object.fromEntries(
  Object.entries(assets)
    .filter(([name]) => name !== '/sw.js' && !name.startsWith('/insights.') && !/\.(md|txt)$/.test(name))
    .map(([name, [mime]]) => [name === '/index.html' ? '/' : name, mime.split(';')[0]]),
);
const version = createHash('sha256')
  .update(JSON.stringify([assets, offline]))
  .digest('hex')
  .slice(0, 16);
const serviceWorker = Buffer.from(assets['/sw.js'][1], 'base64')
  .toString('utf8')
  .replace('__VERSION__', version)
  .replace('/* shell */ {}', () => JSON.stringify(offline));
if (!serviceWorker.includes('"/":')) throw Error('Missing offline files');
assets['/sw.js'][1] = Buffer.from(serviceWorker).toString('base64');
const recipe = (await readFile('worker/recipe.mjs', 'utf8')).replace(
  'export function extractRecipe',
  'function extractRecipe',
);
const insights = (await readFile('worker/insights.mjs', 'utf8')).replace(
  'export const insights',
  'const insights',
);
const worker = (await readFile('worker/index.mjs', 'utf8'))
  .replace('/* personal install */ false', () => String(personal))
  .replace("import { insights } from './insights.mjs';", () => insights)
  .replace("import { extractRecipe } from './recipe.mjs';", () => recipe)
  .replace('/* embed public */ {}', () => JSON.stringify(assets));
if (
  !assets['/index.html'] ||
  !worker.includes(assets['/index.html'][1]) ||
  worker.includes("from './recipe.mjs'") ||
  worker.includes("from './insights.mjs'")
)
  throw Error('Incomplete Worker bundle');
await mkdir('dist/server', { recursive: true });

await writeFile('dist/server/package.json', '{"type":"module"}\n');
await writeFile('dist/server/index.js', worker);
console.log('Bundled ' + Object.keys(assets).length + ' public files and recipe importer.');
