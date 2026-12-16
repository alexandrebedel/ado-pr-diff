<p align="center">
  <img src="icons/icon.svg" width="96" height="96" alt="">
</p>

<h1 align="center">ADO PR Diff</h1>

<p align="center">A browser extension that replaces the <b>Files</b> tab of Azure DevOps pull requests with a GitHub-style "Files changed" view.</p>

<p align="center">
  <a href="https://github.com/alexandrebedel/ado-pr-diff/releases/latest"><img src="https://img.shields.io/github/v/release/alexandrebedel/ado-pr-diff" alt="Latest release"></a>
  <a href="https://github.com/alexandrebedel/ado-pr-diff/actions/workflows/ci.yml"><img src="https://github.com/alexandrebedel/ado-pr-diff/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

![ADO PR Diff showing a pull request: file tree, syntax-highlighted diff, a build warning and a comment thread](docs/images/files-view.png)

<sub>Demo pull request with sample data.</sub>

## Highlights

- **The whole PR on one page.** Every file is stacked and syntax-highlighted, added files included, with changed words marked inside the line. Unified or split view.
- **A file tree that keeps up.** Filter by name or extension, hide viewed files, color icons. The "Viewed" checkbox stays in sync with Azure DevOps.
- **Compare any updates.** Pick one update, a range, or all changes. A banner tells you when the author pushes something new.
- **Comment like on GitHub.** Inline threads, a Markdown editor with preview, code suggestions, `@` mentions, and drafts that survive a reload.
- **Batch your review.** "Start a review", then submit every comment with your vote in one go.
- **Build results on the lines.** Errors and warnings from the PR build show up where they happen.
- **Search the whole PR.** <kbd>Ctrl</kbd>+<kbd>F</kbd> also finds matches in collapsed context and in files not rendered yet.
- **Keyboard friendly.** <kbd>n</kbd> / <kbd>p</kbd> next or previous file, <kbd>j</kbd> / <kbd>k</kbd> next or previous change, <kbd>v</kbd> mark as viewed.
- **Links to lines.** Click a line number to copy a link you can paste in Slack.
- **Built for big PRs.** Diffing and highlighting run in web workers, so 100+ files don't freeze the tab.

See [all features](docs/features.md).

## Install

1. Download `ado-pr-diff-<version>-chrome.zip` from the [latest release](https://github.com/alexandrebedel/ado-pr-diff/releases/latest) and unzip it somewhere you'll keep it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the unzipped folder.
3. Open a pull request and go to the **Files** tab.

Firefox, building from source and sharing with a team are covered in the [install guide](docs/install.md).

## Privacy

Everything runs in your browser with your Azure DevOps session: no token, no server, no external resources. Network calls only go to `dev.azure.com`, the page's own origin.

The extension asks for `storage` (display preferences), plus `scripting` and access to `dev.azure.com` to inject the view only when a pull request is open. Details in the [privacy policy](docs/privacy.md).

## Documentation

| Page | What's in it |
|---|---|
| [Features](docs/features.md) | Everything the view does, keyboard shortcuts |
| [Install](docs/install.md) | Chrome, Firefox, sharing with a team |
| [File cache](docs/cache.md) | The optional on-disk cache, what it stores and when it's cleaned |
| [Known limits](docs/limits.md) | What depends on Azure DevOps internals, guardrails for very large PRs |
| [Privacy policy](docs/privacy.md) | What the extension reads, sends and stores |
| [Development](docs/development.md) | Scripts, dev reload, architecture |

## License

[MIT](LICENSE).

## Credits

Built with [Preact](https://preactjs.com) (MIT), [jsdiff](https://github.com/kpdecker/jsdiff) (BSD-3-Clause), [highlight.js](https://highlightjs.org) (BSD-3-Clause) and [markdown-it](https://github.com/markdown-it/markdown-it) (MIT). Icons from GitHub's [Octicons](https://github.com/primer/octicons) (MIT) and Philipp Kief's [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT).
