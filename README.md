<p align="center">
  <img src="icons/icon.svg" width="96" height="96" alt="">
</p>

<h1 align="center">Better PR Diffs for Azure DevOps</h1>

<p align="center">A browser extension that replaces the <b>Files</b> tab of Azure DevOps pull requests with a GitHub-style "Files changed" view, and shows the comment threads of the <b>Overview</b> tab the same way.</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/ado-pr-diff/knhkcfogdjmbjjahkhdmkkglpedfmkcc"><img src="https://img.shields.io/chrome-web-store/v/knhkcfogdjmbjjahkhdmkkglpedfmkcc?label=Chrome%20Web%20Store" alt="Chrome Web Store"></a>
  <a href="https://addons.mozilla.org/firefox/addon/ado-pr-diff/"><img src="https://img.shields.io/amo/v/ado-pr-diff?label=Firefox%20Add-ons" alt="Firefox Add-ons"></a>
  <a href="https://github.com/alexandrebedel/ado-pr-diff/releases/latest"><img src="https://img.shields.io/github/v/release/alexandrebedel/ado-pr-diff" alt="Latest release"></a>
  <a href="https://github.com/alexandrebedel/ado-pr-diff/actions/workflows/ci.yml"><img src="https://github.com/alexandrebedel/ado-pr-diff/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

![Better PR Diffs showing a pull request: file tree, syntax-highlighted diff, a build warning and a comment thread](docs/images/files-view.png)

<sub>Demo pull request with sample data.</sub>

## Highlights

- **The whole PR on one page.** Every file is stacked and syntax-highlighted, added files included, with changed words marked inside the line. Unified or split view, and any file expands to its full content from its header.
- **A file tree that keeps up.** Filter by name or extension, hide viewed files, color icons. The "Viewed" checkbox stays in sync with Azure DevOps.
- **Compare any updates.** Pick one update, a range, or all changes. A banner tells you when the author pushes something new.
- **Comment like on GitHub.** Inline threads, a Markdown editor with preview, code suggestions you can commit with **Apply change**, `@` mentions, and drafts that survive a reload.
- **The Overview tab too.** Its comment threads get the same blocks, each with the latest code of its lines and the original diff a click away. **ADO view** brings back the native ones.
- **Batch your review.** "Start a review", then submit every comment with your vote in one go.
- **Build results on the lines.** Errors and warnings from the PR build show up where they happen.
- **Search the whole PR.** <kbd>Ctrl</kbd>+<kbd>F</kbd> also finds matches in collapsed context and in files not rendered yet.
- **Keyboard friendly.** <kbd>n</kbd> / <kbd>p</kbd> next or previous file, <kbd>j</kbd> / <kbd>k</kbd> next or previous change, <kbd>v</kbd> mark as viewed.
- **Links to lines.** Click a line number to copy a link you can paste in Slack.
- **Built for big PRs.** Diffing and highlighting run in web workers, so 100+ files don't freeze the tab.

See [all features](docs/features.md).

## Install

- **Chrome**: [Chrome Web Store](https://chromewebstore.google.com/detail/ado-pr-diff/knhkcfogdjmbjjahkhdmkkglpedfmkcc)
- **Firefox** (140 or later): [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/ado-pr-diff/)

Then open a pull request and go to the **Files** tab. Updates install on their own.

The release zips, building from source and sharing with a team are covered in the [install guide](docs/install.md).

## Privacy

Everything runs in your browser with your Azure DevOps session: no token, no server, no external resources. Network calls only go to the page's own origin: `dev.azure.com`, or the older `<organization>.visualstudio.com` address.

The extension asks for `storage` (preferences, drafts and the review in progress), plus `scripting` and access to `dev.azure.com` and `*.visualstudio.com` to inject the view only when a pull request is open. Details in the [privacy policy](docs/privacy.md).

## Documentation

| Page | What's in it |
|---|---|
| [Features](docs/features.md) | Everything the view does, keyboard shortcuts |
| [Install](docs/install.md) | The stores, the release zips, building from source, sharing with a team |
| [File cache](docs/cache.md) | The optional on-disk cache, what it stores and when it's cleaned |
| [Known limits](docs/limits.md) | What depends on Azure DevOps internals, guardrails for very large PRs |
| [Privacy policy](docs/privacy.md) | What the extension reads, sends and stores |
| [Development](docs/development.md) | Scripts, releases and the stores, dev reload, architecture |

## License

[MIT](LICENSE).

## Credits

Built with [Preact](https://preactjs.com) (MIT), [jsdiff](https://github.com/kpdecker/jsdiff) (BSD-3-Clause), [highlight.js](https://highlightjs.org) (BSD-3-Clause) and [markdown-it](https://github.com/markdown-it/markdown-it) (MIT). Icons from GitHub's [Octicons](https://github.com/primer/octicons) (MIT) and Philipp Kief's [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT).
