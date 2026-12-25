# Chrome Web Store listing

Everything the Chrome Web Store dashboard asks for, ready to paste. The images in this folder are taken on the demo pull request (sample data).

## Package

The release workflow uploads each new version, once its [setup](../docs/development.md#setting-up-the-stores) is done. By hand: upload `ado-pr-diff-<version>-chrome.zip` from the [latest release](https://github.com/alexandrebedel/ado-pr-diff/releases/latest), or the one `npm run package` writes in `release/`.

## Store listing

The name and the summary come from the manifest (`build.mjs`), so they change with the next version:

| Field | Value | Limit |
|---|---|---|
| Name | `Better PR Diffs for Azure DevOps` | 75 characters, 45 on Firefox |
| Summary | `GitHub-style code review for pull requests: every file on one page, with syntax highlighting, a file tree and inline comments.` | 132 characters |

The repository, the zips and the store addresses keep the original name, `ado-pr-diff`.

**Description**, to paste in the dashboard. Keep each search term ("Azure DevOps", "pull request"…) under five uses: the store treats more as [keyword spam](https://developer.chrome.com/docs/webstore/spam-faq/).

```text
Better PR Diffs makes code review on Azure DevOps easier to read. The Files tab of a pull request becomes a GitHub-style "Files changed" view, with syntax highlighting. Open a pull request on dev.azure.com (or your-organization.visualstudio.com), go to the Files tab, and review.

• The whole PR on one page: every file stacked, added files included, with changed words marked inside the line. Unified or split view, and any file expands to its full content.
• A file tree that keeps up: filter by name or extension, hide viewed files. The "Viewed" checkbox stays in sync with Azure DevOps.
• Compare any updates: one update, a range, or all changes. A banner tells you when the author pushes something new.
• Comment like on GitHub: inline threads, a Markdown editor with preview, code suggestions, @ mentions, and drafts that survive a reload.
• Apply a code suggestion in one commit, straight from the conversation.
• The same comment threads in the Overview tab, with the latest code of their lines and the original diff a click away.
• Batch your review: "Start a review", then submit every comment with your vote in one go.
• Build results on the lines: errors and warnings from the PR build show up where they happen.
• Search the whole PR: Ctrl+F also finds matches in collapsed context and in files not rendered yet.
• Keyboard friendly: n / p for the next or previous file, j / k for the next or previous change, v to mark a file as viewed.
• Built for big PRs: diffing and highlighting run in web workers, so 100+ files don't freeze the tab.
• Light and dark, following the theme of the site.

The "ADO view" button brings the native view back at any time.

Privacy: everything runs in your browser with your existing session. No token, no server, no analytics. Network calls only go to Azure DevOps (dev.azure.com or your-organization.visualstudio.com).

Open source: https://github.com/alexandrebedel/ado-pr-diff

Previously named ADO PR Diff. Not affiliated with Microsoft or GitHub.
```

| Field | Value |
|---|---|
| Category | Developer Tools |
| Language | English |
| Store icon (128 × 128) | [`../icons/icon-128.png`](../icons/icon-128.png) |
| Screenshots (1280 × 800), in this order | [`screenshots/`](screenshots) `1-files-changed`, `2-suggestion`, `3-review`, `4-overview`, `5-split-dark` |
| Small promo tile (440 × 280) | [`small-promo-tile.png`](small-promo-tile.png) |
| Marquee promo tile (1400 × 560) | Optional, none |
| Homepage URL | `https://github.com/alexandrebedel/ado-pr-diff` |
| Support URL | `https://github.com/alexandrebedel/ado-pr-diff/issues` |
| Mature content | No |

## Privacy

**Single purpose**

```text
Shows Azure DevOps pull request changes in a GitHub-style "Files changed" view, in place of the native Files tab, shows the comment threads of the Overview tab the same way, and lets the user review them there.
```

**Permission justifications**

| Permission | Justification |
|---|---|
| `storage` | `Saves the user's display preferences (layout, filters, file tree), comment drafts and the comments of a review in progress, on the device.` |
| `scripting` | `When the user opens a pull request on dev.azure.com or <organization>.visualstudio.com, the background script injects the view into that tab. On other Azure DevOps pages, only the small loader declared in the manifest runs, to detect pull requests.` |
| Host permission | `The extension runs on Azure DevOps pages, dev.azure.com and the older <organization>.visualstudio.com addresses, to detect pull requests, and reads and writes pull request data (files, comments, votes, suggested changes the user commits) through the Azure DevOps REST API with the user's existing session. No other host is contacted.` |

**Remote code**: No, I am not using remote code. (The web workers run code from the package itself.)

**Data usage**: the store asks to declare data the extension handles even when it never leaves the device. Tick:

- **Website content**: the pull request's code and comments, displayed and, with the optional file cache, stored on the device.
- **Personal communications**: comments the user writes, kept as drafts on the device and sent to the user's own Azure DevOps organization.

Then tick the three certifications: data isn't sold to third parties, isn't used for purposes unrelated to the item's single purpose, and isn't used to determine creditworthiness or for lending.

**Privacy policy URL**: `https://github.com/alexandrebedel/ado-pr-diff/blob/master/docs/privacy.md`

## Test instructions

```text
No account or setup in the extension itself. It needs an Azure DevOps account: open any pull request on dev.azure.com and go to the Files tab. The "ADO view" button in the toolbar brings back the native view. The comment threads of the Overview tab are replaced too, with their own "ADO view" button next to the activity filter.
```

## Distribution

Public, all regions, free.
