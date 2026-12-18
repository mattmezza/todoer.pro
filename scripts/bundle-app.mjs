import { createHash } from 'node:crypto';
import { build } from 'esbuild';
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
import { compile, compileModule } from 'svelte/compiler';
import { gzipSync } from 'node:zlib';

const outdir = 'app/assets/bundles';
const entries = {
  site: 'app/frontend/main.js',
  'account-auth': 'app/frontend/auth.js',
};
await rm(outdir, { recursive: true, force: true });
const { metafile } = await build({
  entryPoints: entries,
  outdir,
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  conditions: ['browser', 'production'],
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
              const result = compile(contents, options);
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
// Count the entry and its transitive static imports once. Lazy screens have separate chunks.
const seen = new Set();
async function compressed(path) {
  if (seen.has(path)) return 0;
  seen.add(path);
  let size = gzipSync(await readFile(path)).length;
  for (const item of metafile.outputs[path].imports)
    if (item.kind === 'import-statement') size += await compressed(item.path);
  return size;
}
const initial = await compressed(outdir + '/site.js');
console.log(`SPA shell: ${initial} bytes gzip across ${seen.size} modules`);
if (initial > 55000) throw Error('SPA shell exceeds 55 kB gzip budget');
