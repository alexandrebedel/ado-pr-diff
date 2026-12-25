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
| Name | `Better PR Diffs for Azure DevOps` (from the manifest at the first submission, 45 characters at most) |
| Add-on URL | `ado-pr-diff` |
| Summary | `GitHub-style code review for pull requests: every file on one page, with syntax highlighting, a file tree and inline comments.` (from the manifest at the first submission) |
| Description | The Chrome listing's description |
| Category | Web Development |
| Support email | Optional, leave empty to keep the address private |
| Support website | `https://github.com/alexandrebedel/ado-pr-diff/issues` |
| License | MIT |
| Privacy policy | Tick it and paste [docs/privacy.md](../docs/privacy.md) |

After a change of name or summary, check both on the add-on's page and edit them there if they kept the old text.

**Notes to reviewer**: paste [firefox-reviewers.txt](firefox-reviewers.txt), with the version in place of `<version>`. The release workflow sends the same file with each version, so keep it up to date.

## Images

After the submission, in **Edit Product Page**:

| Field | Value |
|---|---|
| Icon | From the manifest, or [`../icons/icon-128.png`](../icons/icon-128.png) |
| Screenshots, in this order | [`screenshots/`](screenshots) `1-files-changed`, `2-suggestion`, `3-review`, `4-overview`, `5-split-dark` |

## New versions

The release workflow uploads each new version with its source code and the notes to reviewer, once its [setup](../docs/development.md#setting-up-the-stores) is done. By hand: upload the new Firefox zip and source archive from the add-on's page (**Upload New Version**). Listed users get the update automatically once it's approved.
