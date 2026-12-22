import octicons from '@primer/octicons';
import { generateManifest } from 'material-icon-theme';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const OCTICONS = {
  chevronDown: 'chevron-down',
  chevronRight: 'chevron-right',
  search: 'search',
  copy: 'copy',
  check: 'check',
  checkCircleFill: 'check-circle-fill',
  skip: 'skip',
  issueDraft: 'issue-draft',
  unfold: 'unfold',
  fold: 'fold',
  foldUp: 'fold-up',
  foldDown: 'fold-down',
  comment: 'comment',
  sidebar: 'sidebar-collapse',
  gear: 'gear',
  linkExternal: 'link-external',
  plus: 'plus',
  heading: 'heading',
  bold: 'bold',
  italic: 'italic',
  quote: 'quote',
  code: 'code',
  link: 'link',
  listOrdered: 'list-ordered',
  listUnordered: 'list-unordered',
  tasklist: 'tasklist',
  fileDiff: 'file-diff',
  image: 'image',
  markdown: 'markdown',
  filter: 'filter',
  x: 'x',
  file: 'file',
  fileDirectoryFill: 'file-directory-fill',
  fileDirectoryOpenFill: 'file-directory-open-fill',
  thumbsup: 'thumbsup',
  pencil: 'pencil',
  trash: 'trash',
  chevronUp: 'chevron-up',
  diffAdded: 'diff-added',
  diffModified: 'diff-modified',
  diffRenamed: 'diff-renamed',
  diffRemoved: 'diff-removed',
  commentDiscussion: 'comment-discussion',
  alert: 'alert',
  alertFill: 'alert-fill',
  xCircleFill: 'x-circle-fill',
  info: 'info',
  eyeClosed: 'eye-closed',
};

const EXTENSIONS = `cs csx csproj sln slnx props targets config resx xml xaml xsd xsl json jsonc json5 ts tsx mts cts d.ts js jsx mjs cjs
html htm cshtml razor css scss sass less sql md mdx yml yaml ps1 psm1 psd1 sh bash bat cmd txt log svg png jpg jpeg gif webp ico bmp
pdf zip bicep env ini toml lock map http graphql gql proto py java go rs php rb kt swift vue astro svelte ttf otf woff woff2 eot mp4
mp3 wav xlsx xls csv docx doc pptx sqlproj dacpac nuspec ruleset editorconfig gitignore gitattributes dockerignore npmrc nvmrc dll exe
pfx pem key crt cer snk trx nupkg sqlite db resw settings tf spec.ts test.ts spec.js test.js component.ts component.html component.scss
component.css component.spec.ts service.ts service.spec.ts module.ts pipe.ts directive.ts guard.ts resolver.ts interceptor.ts
routing.ts model.ts interface.ts enum.ts store.ts effects.ts reducer.ts actions.ts selectors.ts entity.ts`.split(/\s+/);

const FILE_NAMES = `package.json package-lock.json tsconfig.json angular.json .gitignore .gitattributes .editorconfig dockerfile
docker-compose.yml readme.md license nuget.config directory.build.props directory.packages.props global.json .npmrc karma.conf.js
jest.config.js cypress.config.ts .eslintrc.json .prettierrc azure-pipelines.yml web.config appsettings.json launchsettings.json
claude.md changelog.md .browserslistrc proxy.conf.json vite.config.ts webpack.config.js stylecop.json .dockerignore makefile codeowners
favicon.ico robots.txt manifest.json capacitor.config.ts`.split(/\s+/);

const FOLDERS = `src app apps components services models enums helpers utils shared core api assets images icons styles i18n
translations test tests e2e scripts config docs database migrations server client admin pipes directives guards interceptors store
environments public lib tools jobs domain data entities controllers views pages layouts hooks interfaces types constants mocks
resources github vscode azuredevops claude properties infrastructure templates fonts providers handlers events security validators
filters commands queries notifications messages reports plugins modules features containers docker pipelines`.split(/\s+/);

const EXTENSION_LANGUAGES = {
  js: 'javascript',
  jsx: 'javascriptreact',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescriptreact',
  json: 'json',
  jsonc: 'jsonc',
  md: 'markdown',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  htm: 'html',
  xml: 'xml',
  yml: 'yaml',
  yaml: 'yaml',
  ps1: 'powershell',
  sh: 'shellscript',
  sql: 'sql',
  cs: 'csharp',
  cshtml: 'razor',
  bat: 'bat',
  py: 'python',
  java: 'java',
  go: 'go',
  rs: 'rust',
  php: 'php',
  rb: 'ruby',
  ini: 'ini',
};

const SVG_TAGS = new Set(['svg', 'path', 'g', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs', 'use', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'title', 'desc']);
const SVG_ATTRIBUTES =
  /^(?:xmlns|xmlns:xlink|xlink:href|href|viewbox|width|height|d|fill|fill-rule|fill-opacity|clip-rule|clip-path|mask|stroke|stroke-[a-z]+|opacity|transform|cx|cy|r|rx|ry|x|y|x1|y1|x2|y2|points|offset|stop-color|stop-opacity|gradientunits|gradienttransform|id|class|version|preserveaspectratio|aria-hidden|xml:space|paint-order|image-rendering|shape-rendering|text-rendering|data-[a-z0-9-]+)$/;

const SVG_TAG = /<\/?([a-zA-Z][\w:-]*)((?:\s+[^\s=/>"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;
const SVG_ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;

function assertSafeSvg(name, markup) {
  if (/<!\[CDATA\[|&#|<\?/.test(markup)) throw new Error(`${name}: unexpected markup`);
  const text = markup.replace(/<!--[\s\S]*?-->/g, '').replace(SVG_TAG, (whole, tag, attributes) => {
    if (!SVG_TAGS.has(tag.toLowerCase())) throw new Error(`${name}: <${tag}> is not an allowed SVG element`);
    const rest = attributes.replace(SVG_ATTRIBUTE, (all, attribute, value = '') => {
      if (!SVG_ATTRIBUTES.test(attribute.toLowerCase())) throw new Error(`${name}: attribute ${attribute} is not allowed`);
      if (/url\(\s*['"]?(?!#)|javascript:|data:/i.test(value)) throw new Error(`${name}: ${attribute} references an external resource`);
      if (/^(?:xlink:)?href$/i.test(attribute) && !/^["']?#/.test(value)) throw new Error(`${name}: ${attribute} must point inside the icon`);
      return '';
    });
    if (rest.trim()) throw new Error(`${name}: malformed attributes`);
    return '';
  });
  if (/[<>]/.test(text)) throw new Error(`${name}: malformed markup`);
}

const require = createRequire(import.meta.url);
let packageRoot = path.dirname(require.resolve('material-icon-theme'));
for (let i = 0; i < 4; i++) {
  try {
    await readFile(path.join(packageRoot, 'icons', 'file.svg'));
    break;
  } catch {
    packageRoot = path.dirname(packageRoot);
  }
}
const iconsDir = path.join(packageRoot, 'icons');
const manifest = generateManifest({ activeIconPacks: ['angular'] });

const pick = (table, keys, fallback = () => undefined) =>
  Object.fromEntries(keys.map((key) => [key, table?.[key] ?? fallback(key)]).filter(([, icon]) => icon));

const tables = {
  fileExtensions: pick(manifest.fileExtensions, EXTENSIONS, (key) => manifest.languageIds[EXTENSION_LANGUAGES[key]]),
  fileNames: pick(manifest.fileNames, FILE_NAMES),
  folderNames: pick(manifest.folderNames, FOLDERS),
  folderNamesExpanded: pick(manifest.folderNamesExpanded, FOLDERS),
};
const light = {
  fileExtensions: pick(manifest.light?.fileExtensions, EXTENSIONS),
  fileNames: pick(manifest.light?.fileNames, FILE_NAMES),
  folderNames: pick(manifest.light?.folderNames, FOLDERS),
  folderNamesExpanded: pick(manifest.light?.folderNamesExpanded, FOLDERS),
};

const wanted = new Set([manifest.file, manifest.folder, manifest.folderExpanded]);
for (const group of [tables, light]) for (const table of Object.values(group)) for (const icon of Object.values(table)) wanted.add(icon);

const svgs = {};
for (const icon of [...wanted].sort()) {
  const definition = manifest.iconDefinitions[icon];
  if (!definition) continue;
  const file = path.join(iconsDir, path.basename(definition.iconPath));
  const svg = (await readFile(file, 'utf8')).replace(/<\?xml[^>]*>/, '').replace(/\s+/g, ' ').trim().replace(' xmlns="http://www.w3.org/2000/svg"', '');
  assertSafeSvg(icon, svg);
  svgs[icon] = svg;
}

const octiconPaths = {};
for (const [key, name] of Object.entries(OCTICONS)) {
  const icon = octicons[name];
  if (!icon?.heights?.[16]) throw new Error(`Missing octicon ${name}`);
  assertSafeSvg(name, icon.heights[16].path);
  octiconPaths[key] = icon.heights[16].path;
}

const output = `export const OCTICONS = ${JSON.stringify(octiconPaths, null, 2)} as const;

export const FILE_ICON_SVGS: Record<string, string> = ${JSON.stringify(svgs)};

export const FILE_ICON_TABLES: Record<'fileExtensions' | 'fileNames' | 'folderNames' | 'folderNamesExpanded', Record<string, string>> = ${JSON.stringify(tables)};

export const FILE_ICON_LIGHT: Record<'fileExtensions' | 'fileNames' | 'folderNames' | 'folderNamesExpanded', Record<string, string>> = ${JSON.stringify(light)};

export const DEFAULT_ICONS = ${JSON.stringify({ file: manifest.file, folder: manifest.folder, folderOpen: manifest.folderExpanded })} as const;
`;

await mkdir('src/content/ui/generated', { recursive: true });
await writeFile('src/content/ui/generated/icons.ts', output);
console.log(`icons: ${Object.keys(svgs).length}, extensions: ${Object.keys(tables.fileExtensions).length}, names: ${Object.keys(tables.fileNames).length}, folders: ${Object.keys(tables.folderNames).length}, size: ${output.length} chars`);
