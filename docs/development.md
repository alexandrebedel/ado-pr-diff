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

The extension's own icon lives in `icons/`, drawn twice so it stays sharp: `icon-small.svg` is the source of `icon-16.png` and `icon-32.png` (toolbar), and `icon.svg` the source of `icon-48.png` and `icon-128.png` (extensions page, stores). Render each at its exact size, with a transparent background: the shapes sit on whole pixels at 16, 32 and 48. The build copies the PNGs into the extension.

## Continuous integration

Every push to `master` and every pull request runs the typecheck, the tests and `npm run package` on GitHub Actions ([`ci.yml`](../.github/workflows/ci.yml)).

## Releasing

1. Bump `version` in `package.json`, commit and push.
2. Tag the commit and push the tag:

   ```bash
   git tag v<version>
   git push origin v<version>
   ```

   The [`release.yml`](../.github/workflows/release.yml) workflow checks that the tag matches `package.json` and is on `master`, runs the typecheck and the tests, and builds the zips. Then, separately:

   - it publishes the GitHub release, with the zips and `SHA256SUMS`;
   - it uploads the Chrome zip to the Chrome Web Store and submits it for review;
   - it uploads the Firefox zip to addons.mozilla.org, submits it for review and adds the source code, as the package is minified.

A store is skipped until its [setup](#setting-up-the-stores) is done. One failing doesn't stop the others, and running the workflow again only does what's missing: **Actions** → **Release** → **Run workflow**, with the tag picked under **Use workflow from**. With **Dry run** ticked (on `master` or a tag), it builds, reads the stores, says what a real run would do, and sends nothing.

- While a version is in review on the Chrome Web Store, the next one waits: the job stops and says so. Run the workflow again after the review.
- Mozilla takes a version number once: after a rejection, release a new version.
- On addons.mozilla.org, the release notes are a link to the GitHub release. Edit them on the version's page to write your own.
- The listings (texts, screenshots, privacy) are still edited in the stores' dashboards, from [`store/`](../store/README.md).

The zips are reproducible: the same code always gives the same hashes, so anyone can rebuild them with `npm run package` and compare. To publish by hand instead, run `npm run package`, then `gh release create v<version> release/*.zip release/SHA256SUMS`.

### Setting up the stores

Both need the extension to be on the store already, submitted once by hand: the workflow adds versions to it.

#### Chrome Web Store

The workflow signs in to Google as a service account, through Workload Identity Federation: GitHub gives the run a token that Google trades for a 15-minute one, so there's no key to store. A publisher takes one service account, so this reuses the one of [free-download-finder-for-bandcamp](https://github.com/alexandrebedel/free-download-finder-for-bandcamp#one-time-setup-chrome), and lets this repository use it too. If that one isn't set up, start with its README.

1. In Cloud Shell (the `>_` button of the [Google Cloud console](https://console.cloud.google.com/)), set the project ID on the first line and paste:

   ```bash
   PROJECT_ID=your-project-id
   gcloud config set project "$PROJECT_ID"
   gcloud iam workload-identity-pools providers create-oidc ado-pr-diff \
     --location=global --workload-identity-pool=github \
     --issuer-uri="https://token.actions.githubusercontent.com" \
     --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
     --attribute-condition="assertion.repository_id == '1475507728' && (assertion.ref.startsWith('refs/tags/v') || assertion.ref == 'refs/heads/master')"

   POOL=$(gcloud iam workload-identity-pools describe github --location=global --format="value(name)")
   gcloud iam service-accounts add-iam-policy-binding "cws-publisher@$PROJECT_ID.iam.gserviceaccount.com" \
     --role=roles/iam.workloadIdentityUser \
     --member="principalSet://iam.googleapis.com/$POOL/attribute.repository_id/1475507728"

   gcloud iam workload-identity-pools providers describe ado-pr-diff \
     --location=global --workload-identity-pool=github --format="value(name)"
   echo "cws-publisher@$PROJECT_ID.iam.gserviceaccount.com"
   ```

   `1475507728` is this repository's GitHub ID. Only this repository, from a `v` tag or from `master`, can use this provider. The last two lines print the provider's name and the service account's email.

2. In the repository's **Settings** → **Secrets and variables** → **Actions** → **Variables**, add:

   | Variable | Value |
   |---|---|
   | `GCP_WORKLOAD_IDENTITY_PROVIDER` | The provider's name (`projects/…/providers/ado-pr-diff`) |
   | `GCP_SERVICE_ACCOUNT` | The service account's email |
   | `CWS_PUBLISHER_ID` | The publisher ID, in the **Settings** of the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) |
   | `CWS_EXTENSION_ID` | The extension ID, at the end of its store address. Add it last: it turns the job on |

#### addons.mozilla.org

Mozilla's API key lasts, and gives access to your whole account. So its secret goes in a GitHub environment that only `v` tags and `master` can use.

1. In the repository's **Settings** → **Environments**, create `firefox`. Under **Deployment branches and tags**, pick **Selected branches and tags**, then add the branch `master` and the tag `v*`.
2. Get the key on [addons.mozilla.org](https://addons.mozilla.org/en-US/developers/addon/api/key/). It's the account's, so reuse it if another extension already does.
3. Add the **JWT secret**, which the command asks for:

   ```bash
   gh secret set AMO_API_SECRET --env firefox
   ```

4. Add the **JWT issuer**, which turns the job on:

   ```bash
   gh variable set AMO_API_KEY --body "user:…"
   ```

Then do a dry run on `master`: the last step of each store's job says "the credentials work".

## Reloading during development

A development build can reload itself. After each build, run this in the console of an Azure DevOps page, then reload the page:

```js
window.postMessage({ type: 'ado-pr-diff:reload' }, '*')
```

## Architecture

| Path | Role |
|---|---|
| `src/loader.ts` | The only script on every Azure DevOps page, `dev.azure.com` or `*.visualstudio.com` (2.1 KB). It watches the URL and, on a pull request, hides the native view and asks for the view to be injected. |
| `src/background.ts` | Service worker (background script on Firefox). Injects `content.js` into the tab when the loader asks, and serves the file cache. |
| `src/cache/` | File cache: cleanup rules (tested) and IndexedDB storage. |
| `src/content/index.tsx` | Detects the tab (single-page navigation). On Files, mounts the view in a shadow DOM, in place of the native tree and diff. On Overview, adds one shadow DOM per native comment card and hides the card's own content once its thread is rendered. |
| `src/content/ado/` | Azure DevOps REST API: pull request, updates, changes, file contents (blobs, in ZIP batches), comment threads, "viewed" state. `feed.ts` finds the comment cards of the native Overview tab. A session per pull request starts loading as soon as the URL points to one. |
| `src/content/scheduler.ts` | Priority queue for work: what's on screen first, then nearby files, then the background (statistics), in 8 ms slices. |
| `src/worker/`, `src/content/offload.ts` | Highlighting, diffing and statistics in two web workers, created from a blob (allowed by the Azure DevOps CSP), with the same priorities. Code blocks in comments are highlighted there too. Falls back to the main thread if a worker can't start or stops answering. |
| `src/content/model/` | Line and word diffs (jsdiff), hunks, highlighting (highlight.js), file tree, safe Markdown for comments (parsed by markdown-it into a tree, never into HTML). |
| `src/content/ui/` | Preact components and styles. |
