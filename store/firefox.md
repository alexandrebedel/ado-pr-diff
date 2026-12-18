# addons.mozilla.org listing

Everything the [Developer Hub](https://addons.mozilla.org/developers/) asks for when submitting a listed add-on, ready to paste. Texts shared with the Chrome Web Store (description, screenshots) are in the [Chrome listing](README.md).

## Upload

| Step | Value |
|---|---|
| Distribution | **On this site** (listed) |
| File | `ado-pr-diff-<version>-firefox.zip` from the [latest release](https://github.com/alexandrebedel/ado-pr-diff/releases/latest), or the one `npm run package` writes in `release/` |
| Compatible applications | Firefox for desktop only (untick Android) |
| Source code | Asked right after **Submit Version**: answer **Yes** (the package is bundled and minified by esbuild) and upload the release's *Source code (zip)*, or `git archive --format=zip --output=release/ado-pr-diff-<version>-source.zip HEAD` |

The add-on ID is `ado-pr-diff@alexandrebedel` (in `build.mjs`). Keep it: changing it makes a new add-on and stops updates for existing users.

## Describe add-on

| Field | Value |
|---|---|
| Name | `ADO PR Diff` (from the manifest) |
| Add-on URL | `ado-pr-diff` |
| Summary | `GitHub-style "Files changed" view for Azure DevOps pull requests.` (from the manifest) |
| Description | The Chrome listing's description |
| Category | Web Development |
| Support email | Optional, leave empty to keep the address private |
| Support website | `https://github.com/alexandrebedel/ado-pr-diff/issues` |
| License | MIT |
| Privacy policy | Tick it and paste [docs/privacy.md](../docs/privacy.md) |

**Notes to reviewer**

```text
Build from source with Node.js 22 (the CI version):
  npm ci
  npm run package
This writes release/ado-pr-diff-<version>-firefox.zip, built by esbuild from src/ (configuration in build.mjs). The zip has sorted entries and fixed timestamps, so it can be compared with the uploaded file. `npm run build:firefox` writes the same files, unzipped, to dist-firefox/.

Bundled third-party libraries, from npm (versions in package-lock.json): preact, diff (jsdiff), highlight.js, markdown-it. File icons come from @primer/octicons and material-icon-theme, generated into src/content/ui/generated/icons.ts by scripts/generate-icons.mjs.

The diff and highlighting worker is bundled into content.js as a string and started from a Blob URL (src/content/offload.ts). No remote code is loaded.

Network: the extension only calls dev.azure.com, the page's own origin, with the user's existing session. No analytics, no other host.

Testing: it needs an Azure DevOps account. Open any pull request on dev.azure.com and go to the Files tab. The "ADO view" button in the toolbar brings back the native view. The comment threads of the Overview tab are replaced too, with their own "ADO view" button next to the activity filter.
```

## Images

After the submission, in **Edit Product Page**:

| Field | Value |
|---|---|
| Icon | From the manifest, or [`../icons/icon-128.png`](../icons/icon-128.png) |
| Screenshots, in this order | [`screenshots/`](screenshots) `1-files-changed`, `2-suggestion`, `3-review`, `4-overview`, `5-split-dark` |

## New versions

Bump `version` in `package.json`, then upload the new Firefox zip and source archive from the add-on's page (**Upload New Version**). Listed users get the update automatically once it's approved.
