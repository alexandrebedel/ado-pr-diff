# Privacy policy

*Last updated: November 28, 2026*

Better PR Diffs has no server, no analytics and no tracking. The developer never receives any of your data, and nothing is sold or shared.

## What it reads

When you open a pull request on `dev.azure.com`, or on the older `<organization>.visualstudio.com` address, the extension reads it through the Azure DevOps REST API with the session you already have in the browser: files, changes, comments, updates, build results and the "viewed" state. It never sees your password and doesn't use a token.

On other Azure DevOps pages, a small script only watches the address to know when a pull request opens.

## What it sends

Only what you do in the view: comments, replies, likes, votes, review submissions, the "viewed" state, the suggested changes you commit, and images you paste in a comment (uploaded as pull request attachments). All of it goes to your Azure DevOps organization, on the address the page uses, exactly as if you had used the native page. The extension makes no other network request.

## What it stores on your device

| What | How long |
|---|---|
| Display preferences (layout, filters, file tree) | Until you uninstall |
| Comment drafts, including the overall comment and the vote of a review being written | 7 days, 100 drafts at most |
| Comments of a review in progress | Until you submit or discard the review |
| The update each pull request was on when you last submitted a review | Until you uninstall, 300 pull requests at most |
| File contents, only if you turn on the [file cache](cache.md) (off by default) | 7, 14 or 30 days without use, 100 MB at most |

This data stays in the extension's storage in your browser profile and is never sent anywhere. Uninstalling the extension deletes it.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Keeps the preferences, drafts and review in progress listed above |
| `scripting` | Injects the view into the tab when you open a pull request |
| Access to `dev.azure.com` and `*.visualstudio.com` | Runs on Azure DevOps pages and calls its API with your session |

## Contact

Questions or concerns: [open an issue](https://github.com/alexandrebedel/ado-pr-diff/issues).
