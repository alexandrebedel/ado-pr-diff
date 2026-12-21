# Known limits

## Things that depend on Azure DevOps

- The "viewed" state goes through an internal, undocumented contribution (`ms.vss-code-web.pr-detail-visit-data-provider`). Microsoft can change it without notice.
- Azure DevOps gives comment positions in the file version they were written on, and doesn't track them for **All changes**. The extension finds the line again by comparing that version with the displayed one. A line edited since is followed when the new line keeps at least half of its words; otherwise the comment is listed below the file.
- Line numbers of build errors come from the pull request's merge commit. If the target branch changed the same file since the branch was created, they can be off compared to the diff.
- Azure DevOps only has one reaction, "Like", so that's the only one available.
- In threads, only images attached to the pull request are displayed. External images stay as links, because the extension never loads external resources.
- Without the [file cache](cache.md), contents stay in memory for the last 4 pull requests opened in the tab, then get downloaded again: the Azure DevOps API answers with `no-cache`.

## Very large pull requests

These guardrails keep the tab responsive on huge pull requests.

| When | What happens |
|---|---|
| A file has more than 1,500 changed lines, or is deleted | It's shown on demand |
| A file is over 3 MB or 100,000 lines | It isn't displayed, except images, shown on demand |
| A file is over 1.5 MB | No syntax highlighting |
| Word-level highlighting takes more than 250 ms on a file | The rest of the file only gets line-level highlighting |
| Highlighting or diffing takes more than 10 s in a worker | The file is shown without highlighting |
| More than 2,000 files | Line totals are partial and marked "≥" |
| More than 3,000 files | Only the first 3,000 are shown, use the ADO view for the rest |
| More than 8,000 diff lines on screen | Files far from the viewport are unloaded (see below) |

Past 8,000 displayed diff lines, files more than 8,000 px away from the screen are unloaded, and rebuilt when they come within 4,000 px. The browser's own search then only sees nearby files, but the extension's search (<kbd>Ctrl</kbd>+<kbd>F</kbd>) still covers the whole pull request. A file with an open editor, the focus, or expanded context stays loaded.

Downloads are capped too: file contents come in ZIP batches of at most 50 MB, 3 at a time, and at most 192 MB of contents are kept in memory.
