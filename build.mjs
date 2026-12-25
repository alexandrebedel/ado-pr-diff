import { build, context } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const dev = process.argv.includes('--dev');
const watch = process.argv.includes('--watch');
const firefox = process.argv.includes('--firefox');
const out = process.argv.find((arg) => arg.startsWith('--outdir='))?.slice('--outdir='.length) ?? (firefox ? 'dist-firefox' : 'dist');
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const ICON_SIZES = [16, 32, 48, 128];

const manifest = {
  manifest_version: 3,
  name: dev ? 'Better PR Diffs for Azure DevOps (dev)' : 'Better PR Diffs for Azure DevOps',
  version: pkg.version,
  description: 'GitHub-style code review for pull requests: every file on one page, with syntax highlighting, a file tree and inline comments.',
  icons: Object.fromEntries(ICON_SIZES.map((size) => [size, `icons/icon-${size}.png`])),
  homepage_url: 'https://github.com/alexandrebedel/ado-pr-diff',
  permissions: ['storage', 'scripting'],
  host_permissions: ['https://dev.azure.com/*', 'https://*.visualstudio.com/*'],
  content_scripts: [{ matches: ['https://dev.azure.com/*', 'https://*.visualstudio.com/*'], js: ['loader.js'], run_at: 'document_start' }],
  background: firefox ? { scripts: ['background.js'] } : { service_worker: 'background.js' },
  ...(firefox && {
    author: 'alexandrebedel',
    browser_specific_settings: {
      gecko: { id: 'ado-pr-diff@alexandrebedel', strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
    },
  }),
};

await mkdir(`${out}/icons`, { recursive: true });
await writeFile(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));
await Promise.all(ICON_SIZES.map((size) => copyFile(`icons/icon-${size}.png`, `${out}/icons/icon-${size}.png`)));

const common = {
  bundle: true,
  target: firefox ? 'firefox140' : 'chrome120',
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  define: { __DEV__: String(dev) },
  loader: { '.css': 'text' },
  jsx: 'automatic',
  jsxImportSource: 'preact',
  legalComments: dev ? 'none' : 'eof',
  logLevel: 'info',
};

const workerSource = {
  name: 'worker-source',
  setup(builder) {
    builder.onResolve({ filter: /^virtual:worker-source$/ }, (args) => ({ path: args.path, namespace: 'worker-source' }));
    builder.onLoad({ filter: /.*/, namespace: 'worker-source' }, async () => {
      const result = await build({
        ...common,
        entryPoints: ['src/worker/index.ts'],
        format: 'iife',
        sourcemap: false,
        write: false,
        metafile: true,
        logLevel: 'silent',
      });
      return {
        contents: `export default ${JSON.stringify(result.outputFiles[0].text)};`,
        loader: 'js',
        watchFiles: Object.keys(result.metafile.inputs).map((file) => path.resolve(file)),
      };
    });
  },
};

const entries = [
  { entryPoints: ['src/loader.ts'], outfile: `${out}/loader.js`, format: 'iife' },
  { entryPoints: ['src/content/index.tsx'], outfile: `${out}/content.js`, format: 'iife', plugins: [workerSource] },
  { entryPoints: ['src/background.ts'], outfile: `${out}/background.js`, format: 'esm' },
];

if (watch) {
  for (const entry of entries) {
    const ctx = await context({ ...common, ...entry });
    await ctx.watch();
  }
} else {
  await Promise.all(entries.map((entry) => build({ ...common, ...entry })));
}
