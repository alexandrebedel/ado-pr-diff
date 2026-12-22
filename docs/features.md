# Features

[Reading the diff](#reading-the-diff) · [File tree](#file-tree) · [Comparing updates](#comparing-updates) · [Links to lines](#links-to-lines) · [Search](#search) · [Comments](#comments) · [Overview tab](#overview-tab) · [Reviews](#reviews) · [Build results](#build-results) · [Keyboard shortcuts](#keyboard-shortcuts)

It works on pull requests at `dev.azure.com/<organization>/…` and at the older `<organization>.visualstudio.com/…` address, with the same features. Links it copies keep the address of the page.

## Reading the diff

- The whole pull request on one page: files stacked, sticky file headers, changed-line counts, and a **Viewed** checkbox synced with Azure DevOps that takes you to the next unviewed file.
- Syntax highlighting on every file, added files included (C#, TypeScript, HTML, SCSS, SQL, JSON, YAML, PowerShell…).
- Changed words highlighted inside the line.
- Collapsed context with expand buttons. The unfold button in a file's header shows the whole file, unchanged lines included; click it again to go back to the changes.
- Unified or split view, hide whitespace, wrap long lines, tab size of 2, 4 or 8 columns.
- Generated and lock files (`package-lock.json`, `*.Designer.cs`, `*.g.cs`, `*.min.js`, `generated/` folders…) are collapsed by default with a **Generated** badge. You can change this in the gear menu.
- Invisible and bidirectional characters, including lone line endings and filler characters, are flagged in the diff and in paths, with a warning at the top of the file.
- A file where only line endings or non-UTF-8 bytes changed says so, instead of "No changes".
- Changed images (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO) are shown on demand, before and after side by side, with their dimensions and size.
- Colors follow the Azure DevOps theme (background, text, borders, accent color, dark mode).
- No flash on load: the native view is hidden from the page's very first render.
- **GitHub | ADO**, in the toolbar, switches back to the native view. **GitHub view**, at the same spot in the native toolbar, brings the extension back.
- On a narrow window the toolbar folds its labels into icons instead of pushing buttons off screen.
- If Azure DevOps refuses or fails a request, the view says why in plain words, with **Retry** and a way back to the native view.

## File tree

- Filter files by name.
- Filter by extension, with a count for each one.
- Hide the files you've already viewed.
- Show only the files with unresolved comments, drafts included. A file whose threads are all resolved is left out. A file you resolve while the filter is on stays listed until you tick the filter again or change the comparison.
- Each file shows how it changed (added, modified, renamed, deleted), a check once it's viewed, and the number of its unresolved conversations.
- Resize it by dragging the divider. Double-click the divider to go back to the default width.
- Icons in color ([Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)) or minimal (GitHub style).
- Clicking a file expands it, even if it's marked as viewed, and outlines it in blue.
- The file you're reading is highlighted, and the tree scrolls with the diff, up or down, to keep it in the middle.

## Comparing updates

- Pick the pull request updates to compare with checkboxes: click for one update, <kbd>Shift</kbd>+click for a range, or **All changes**.
- **Since your last review** shows only the updates pushed after the last review you submitted from this browser. Those updates are marked **New** in the list, and a line shows where that review stopped.
- An Azure DevOps URL that names updates (`iteration`, `base`) opens the same comparison.
- When the updates you compare changed no file, the view says so instead of blaming the filters.
- When the author pushes new updates while you review, a banner offers **View new changes** (only what's new) or **View all changes** (the full, updated diff). It checks every minute while the tab is visible, on active pull requests, and replaces the Azure DevOps "New changes were pushed" banner.

## Links to lines

- Click a line number to copy a link to it, <kbd>Shift</kbd>+click for a range. The line gets highlighted: click the line number again or press <kbd>Esc</kbd> to clear it.
- The link pins the compared updates. Opening it expands and highlights the lines, even in a file hidden by your filters.
- Without the extension, the same link opens the file in the native Azure DevOps view, on the same updates.

## Search

- <kbd>Ctrl</kbd>+<kbd>F</kbd> in the view, or the magnifier button. Press <kbd>Ctrl</kbd>+<kbd>F</kbd> a second time to get the browser's own search.
- It searches the whole pull request, including collapsed context and files that aren't loaded yet.
- Viewed files are searched too, even when **Hide viewed files** is on. Going to one of their matches shows that file, until you go to a match in another hidden file or change the filters.
- <kbd>Enter</kbd> and <kbd>Shift</kbd>+<kbd>Enter</kbd> go to the next or previous match, expanding context when needed.

## Comments

- Threads sit on their lines, aligned with the code. Read, reply, resolve and reactivate them in place. **Reply and resolve** does both at once.
- Threads refresh when you come back to the tab, at most once a minute: replies and status changes made by others show without a reload.
- The status menu at the top of a thread sets any status: active, pending, resolved, won't fix, closed or by design.
- Copy a link to a thread, or start a work item from it: the new work item form opens with the pull request, the file and the comments in its description.
- A file link from the Overview tab opens the file and scrolls to its thread.
- **Conversations**, in the toolbar, counts the unresolved conversations on the files of the diff and lists them, resolved ones below. Click one to go to it. The same menu hides or shows comments in the diff.
- The comment counter in a file's header hides the comments of that file. It then reads **hidden** until you click it again, and <kbd>u</kbd> stops on that file instead of on its threads.
- The arrow at the top of a thread folds it to one line: its status, the first words of the first comment and the number of comments. Resolved threads start folded, and a thread folds when you resolve it.
- A comment written on an older update follows its line into the version you're looking at, even onto a deleted line or onto the line that replaced it, as Azure DevOps does. If that line no longer exists, the comment is listed below the file, under **Comments on lines outside this diff**. **View original diff** in the thread shows the code it was written on.
- Start a new thread with the **+** button that shows up when you hover a line.
- Comment on a whole file with the **Comment** button in its header. The thread shows at the top of the file.
- Edit and delete your own comments. Like a comment, with a counter.
- The lines of an open thread are tinted, with a bar along the code. A thread written on part of a line highlights that part. Resolved threads leave their lines as they are.
- Comments render the Markdown Azure DevOps does: tables, nested lists, task lists, foldable `<details>` sections and simple HTML. Tags it doesn't know, such as `List<string>` outside code, stay readable as text.
- Suggestions show with syntax highlighting, as a small diff. They are marked **Applied** once the code contains them. The indentation shared by all their lines is left out of the display.
- **Apply change** commits a suggestion to the source branch of an active pull request. It asks for a commit message first, and changes only the suggested lines: line endings and the rest of the file stay as they are. If the code around those lines has changed on the branch, or if the same block appears more than once in a file that changed, the suggestion is marked **Outdated** and nothing is committed. You need the right to push to the branch, and it isn't offered when the branch is in a fork.
- Drafts of comments and replies are kept for 7 days. After a reload, the editor reopens where it was, with your text.

### Markdown editor

- **Write** and **Preview** tabs.
- Toolbar for headings, bold, italic, quotes, code, links, lists and task lists.
- <kbd>Ctrl</kbd>+<kbd>B</kbd> bold, <kbd>Ctrl</kbd>+<kbd>I</kbd> italic, <kbd>Ctrl</kbd>+<kbd>K</kbd> link, <kbd>Ctrl</kbd>+<kbd>E</kbd> code, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> submit. Lists continue on their own.
- Suggest a code change for the commented line.
- Attach files by pasting, dragging and dropping, or clicking. They're stored as pull request attachments.
- `@` mentions with suggestions for people and groups in your organization. Mentions show as names while you write and in threads, and Azure DevOps notifies the people mentioned.

## Overview tab

- The comment threads of the Overview tab use the same blocks as the diff: status menu, replies, **Reply and resolve**, suggestions, likes, link and work item. Everything else on the page stays native.
- A thread on a file shows its lines in the latest update, tinted, as Azure DevOps does: you see the fix pushed after the comment. **View original diff** shows the code it was written on, **View latest diff** goes back. The arrows above the excerpt show more lines.
- The file name opens the thread in the Files tab. Comments without a file are marked **General comment**.
- Resolved threads start folded to one line. Closed messages posted by a service account, such as a build, start open: they inform more than they discuss.
- **ADO view**, next to the activity filter, brings the native comments back, and **GitHub view** shows the blocks again. The choice is remembered, separately from the one for the Files tab.
- A thread the extension can't read keeps its native block.

## Reviews

- **Start a review** keeps your comments pending, in a dashed **Draft** block that only you can see. They're stored in your browser until you submit, and shared between tabs open on the same pull request. Edit or delete one from its block.
- While a review is in progress, a reply or a comment on a whole file joins it with **Add review comment**. A pending reply shows in its thread as a **Draft reply**. **Reply and resolve** gives way to **Add single comment**, and **Resolve** stays under the thread. In the Overview tab, replies are always published right away.
- **Review changes** lists them: go to one, edit it or delete it from there. A comment written on other updates than the ones shown says so, and going to it switches to those updates.
- It publishes them all at once, with an overall comment and a vote: Approve, Approve with suggestions, Wait for author, or Reject. **Comment** publishes without voting, and the menu shows the vote you already cast.
- The overall comment and the vote you picked are kept if the menu closes.
- **Add single comment** publishes right away.
- Deleting a pending comment, or all of them, offers **Undo**, in a banner of its own and in the **Review changes** menu.
- On a completed or abandoned pull request, Azure DevOps refuses votes, so only comments are offered.
- If publishing fails partway, the panel shows what was already published and which step failed.

## Build results

- Errors and warnings from the pull request build show on the lines they point to, from the latest build of each pipeline. They refresh when you come back to the tab.
- Each file gets a badge, and the toolbar shows the build status with a link to its results.
- They're shown on the latest update of the pull request, and only if the build ran on it. Otherwise the badge says "other update".
- Issues that fall outside the diff are listed at the bottom of the file.

## Keyboard shortcuts

They work outside text fields, except <kbd>Ctrl</kbd>+<kbd>Enter</kbd>. The gear menu lists them too.

| Key | Action |
|---|---|
| <kbd>n</kbd> / <kbd>p</kbd> | Next / previous file |
| <kbd>j</kbd> / <kbd>k</kbd> | Next / previous change; <kbd>Enter</kbd> then comments on that line |
| <kbd>u</kbd> | Next unresolved thread; unfolds its file and shows the comments again if they were hidden |
| <kbd>v</kbd> | Toggle viewed on the file; marking it goes to the next unviewed one |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> | In a comment editor: submit (<kbd>⌘</kbd>+<kbd>Enter</kbd> on a Mac). The submit button shows it on hover |
| <kbd>Ctrl</kbd>+<kbd>F</kbd> | Search the pull request (twice for the browser's search) |
| <kbd>Esc</kbd> | Close, or clear the line highlight |

<kbd>?</kbd> is left to Azure DevOps, which uses it for its own shortcuts.
