import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { compile, compileModule } from 'svelte/compiler';
import { mkdir, rm, writeFile, readFile } from 'node:fs/promises';
const imageUrls = new Map();
await rm('app/assets/images', { recursive: true, force: true });
await mkdir('app/assets/images', { recursive: true });
for (const filename of ['icons.svg', 'icon192-v2.png']) {
  const content = await readFile(`app/assets/${filename}`);
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 16);
  const dot = filename.lastIndexOf('.');
  const name = `${filename.slice(0, dot)}-${hash}${filename.slice(dot)}`;
  await writeFile(`app/assets/images/${name}`, content);
  imageUrls.set(`/assets/${filename}`, `/assets/images/${name}`);
}

const outdir = 'app/assets/bundles';
const publicPath = '/assets/bundles';
const entries = {
  site: 'app/frontend/main.js',
  'account-auth': 'app/frontend/auth.js',
};
await rm(outdir, { recursive: true, force: true });
const { metafile } = await build({
  entryPoints: entries,
  outdir,
  // Only the entry URLs need the release prefix. esbuild hashes all imported
  // modules, including their dependencies, so unchanged chunks survive deploys.
  publicPath,
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  conditions: ['browser', 'production'],
  // Named constants let esbuild fold Svelte's development branches before splitting.
  alias: { 'esm-env': './app/frontend/browser-env.js' },
  minify: true,
  legalComments: 'eof',
  metafile: true,
  plugins: [
    {
      name: 'svelte',
      setup(build) {
        build.onLoad(
          { filter: /\/app\/(frontend|assets)\/.*\.(svelte|m?js)$/ },
          async ({ path }) => {
            let contents = await readFile(path, 'utf8');
            for (const [source, url] of imageUrls)
              contents = contents.replaceAll(source, url);
            const options = { filename: path, generate: 'client' };
            if (path.endsWith('.svelte')) {
              const result = compile(contents, { ...options, runes: true });
              if (result.css?.code)
                throw Error('Import styles in source.css for CSP compatibility: ' + path);
              contents = result.js.code;
            } else if (path.endsWith('.svelte.js')) {
              contents = compileModule(contents, options).js.code;
            }
            return { contents, loader: 'js' };
          },
        );
      },
    },
  ],
});
await writeFile(
  outdir + '/entries.txt',
  Object.keys(entries)
    .map((name) => name + '.js')
    .join(','),
);
// Keep independent URLs for fonts and styles so a JS-only update costs no CSS
// or font transfer. Keep app.css intact for direct Cargo builds and tooling.
async function fingerprint(file, bytes) {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const name = basename(file).replace(/\.[^.]+$/, '-' + hash + '$&');
  await writeFile(outdir + '/' + name, bytes);
  return publicPath + '/' + name;
}
const fonts = new Map();
let style = await readFile('app/assets/app.css', 'utf8');
for (const [, file] of style.matchAll(/url\(\.\/([\w/-]+\.woff2)\)/g)) {
  if (fonts.has(file)) continue;
  const url = await fingerprint(file, await readFile('app/assets/' + file));
  fonts.set(file, url);
  style = style.replaceAll('url(./' + file + ')', 'url(' + url + ')');
}
const styleUrl = await fingerprint('app.css', style);
const sizes = new Map();
for (const path of [
  ...Object.keys(metafile.outputs),
  outdir + '/' + basename(styleUrl),
  'app' + imageUrls.get('/assets/icons.svg'),
]) {
  const bytes = await readFile(path);
  const gzip = gzipSync(bytes, { level: 9 });
  sizes.set(path, gzip.length);
  if (gzip.length >= bytes.length) continue;
  await writeFile(path + '.gz', gzip);
  await writeFile(
    path + '.br',
    brotliCompressSync(bytes, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
    }),
  );
}

// Budget the real cold dependency graph of each primary screen. Count shared
// imports only once, leaving interaction-only dialogs out of the initial load.
function graph(path, seen = new Set()) {
  if (seen.has(path)) return seen;
  seen.add(path);
  for (const item of metafile.outputs[path].imports)
    if (item.kind === 'import-statement') graph(item.path, seen);
  return seen;
}
const entry = outdir + '/site.js';
const shell = graph(entry);
function budget(label, files, limit) {
  const total = [...files].reduce((sum, file) => sum + sizes.get(file), 0);
  console.log(label + ': ' + total + ' bytes gzip across ' + files.size + ' files');
  if (total > limit) throw Error(label + ' exceeds ' + limit + ' byte gzip budget');
}
budget('SPA shell', shell, 55000);
budget('Stylesheet', new Set([outdir + '/' + basename(styleUrl)]), 55000);
const screens = {};
for (const [screen, limit] of Object.entries({
  Planning: 75000,
  Recurring: 65000,
  Checklists: 65000,
  Notifications: 63000,
  Trash: 63000,
  Calendar: 72000,
  ListPage: 85000,
  Task: 90000,
  Search: 63000,
})) {
  const path = Object.keys(metafile.outputs).find((file) =>
    metafile.outputs[file].entryPoint?.endsWith('/' + screen + '.svelte'),
  );
  if (!path) throw Error('Missing lazy screen ' + screen);
  const initial = graph(path, new Set(shell));
  budget('Shell + ' + screen, initial, limit);
  screens[screen.toUpperCase()] = [...initial]
    .filter((file) => !shell.has(file))
    .map((file) => publicPath + '/' + basename(file))
    .join(',');
}

// The server emits only the shell and the requested screen’s static imports.
const assets = {
  ...screens,
  STYLE: styleUrl,
  NUMERIC: fonts.get('numeric-mono.woff2'),
  GEIST: fonts.get('fonts/geist-latin-wght-normal.woff2'),
  INTER: fonts.get('fonts/inter-latin-wght-normal.woff2'),
  PRELOAD: [...shell]
    .filter((file) => file !== entry)
    .sort((a, b) => sizes.get(b) - sizes.get(a))
    .map((file) => publicPath + '/' + basename(file))
    .join(','),
};
if (Object.values(assets).some((value) => !value)) throw Error('Incomplete asset index');
await writeFile(
  outdir + '/assets.txt',
  Object.entries(assets)
    .map(([key, url]) => key + '=' + url)
    .join('\n'),
);
