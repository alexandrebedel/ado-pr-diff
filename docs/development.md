# Development

## Scripts

| Command | What it does |
|---|---|
| `npm run build` | Production build for Chrome, in `dist` |
| `npm run build:dev` | Unminified build with source maps and extension reload (see below) |
| `npm run build:firefox` | Production build for Firefox, in `dist-firefox` |
| `npm run package` | Chrome and Firefox zips plus `SHA256SUMS`, in `release` |
| `npm run watch` | Development build, rebuilt on every change |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | TypeScript type check |
| `npm run icons` | Regenerates `src/content/ui/generated/icons.ts` |

Run `npm run icons` after updating `@primer/octicons` or `material-icon-theme`, or after changing the icon lists in `scripts/generate-icons.mjs`.

The extension's own icon lives in `icons/`: `icon.svg` is the source, and `icon-16.png` to `icon-128.png` are rendered from it at those exact sizes (with a transparent background). The build copies the PNGs into the extension.

## Releasing

1. Bump `version` in `package.json` and commit.
2. Run `npm run package`. The zips are reproducible: the same code always gives the same hashes.
3. Create the release with the files from `release`:

   ```bash
   gh release create v<version> release/*.zip release/SHA256SUMS --title "v<version>"
   ```

## Reloading during development

A development build can reload itself. After each build, run this in the console of a `dev.azure.com` page, then reload the page:

```js
window.postMessage({ type: 'ado-pr-diff:reload' }, '*')
```

## Architecture

| Path | Role |
|---|---|
| `src/loader.ts` | The only script on every `dev.azure.com` page (2.1 KB). It watches the URL and, on a pull request, hides the native view and asks for the view to be injected. |
| `src/background.ts` | Service worker (background script on Firefox). Injects `content.js` into the tab when the loader asks, and serves the file cache. |
| `src/cache/` | File cache: cleanup rules (tested) and IndexedDB storage. |
| `src/content/index.tsx` | Detects the Files tab (single-page navigation) and mounts the view in a shadow DOM, in place of the native tree and diff. |
| `src/content/ado/` | Azure DevOps REST API: pull request, updates, changes, file contents (blobs, in ZIP batches), comment threads, "viewed" state. A session per pull request starts loading as soon as the URL points to one. |
| `src/content/scheduler.ts` | Priority queue for work: what's on screen first, then nearby files, then the background (statistics), in 8 ms slices. |
| `src/worker/`, `src/content/offload.ts` | Highlighting, diffing and statistics in two web workers, created from a blob (allowed by the Azure DevOps CSP), with the same priorities. Code blocks in comments are highlighted there too. Falls back to the main thread if a worker can't start or stops answering. |
| `src/content/model/` | Line and word diffs (jsdiff), hunks, highlighting (highlight.js), file tree, safe Markdown for comments. |
| `src/content/ui/` | Preact components and styles. |
