# ADO PR Diff

A browser extension that replaces the **Files** tab of Azure DevOps pull requests with a GitHub-style "Files changed" view.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/screenshot-dark.png">
  <img alt="ADO PR Diff showing a pull request: file tree, syntax-highlighted diff, a build warning and a comment thread" src="docs/images/screenshot-light.png">
</picture>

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

```bash
npm install
npm run build
```

Then in Chrome: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `dist` folder. Open a pull request and go to the **Files** tab.

Firefox and sharing with a team are covered in the [install guide](docs/install.md).

## Privacy

Everything runs in your browser with your Azure DevOps session: no token, no server, no external resources. Network calls only go to `dev.azure.com`, the page's own origin.

The extension asks for `storage` (display preferences), plus `scripting` and access to `dev.azure.com` to inject the view only when a pull request is open.

## Documentation

| Page | What's in it |
|---|---|
| [Features](docs/features.md) | Everything the view does, keyboard shortcuts |
| [Install](docs/install.md) | Chrome, Firefox, sharing with a team |
| [File cache](docs/cache.md) | The optional on-disk cache, what it stores and when it's cleaned |
| [Known limits](docs/limits.md) | What depends on Azure DevOps internals, guardrails for very large PRs |
| [Development](docs/development.md) | Scripts, dev reload, architecture |

## Credits

Built with [Preact](https://preactjs.com) (MIT), [jsdiff](https://github.com/kpdecker/jsdiff) (BSD-3-Clause) and [highlight.js](https://highlightjs.org) (BSD-3-Clause). Icons from GitHub's [Octicons](https://github.com/primer/octicons) (MIT) and Philipp Kief's [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT).
