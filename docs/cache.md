# File cache

The cache keeps file contents on disk so pull requests you open again load faster. It's **off by default**: turn it on in the gear menu → **Cache** → **Keep file contents on disk**.

> [!NOTE]
> With the cache on, the source code of the pull requests you open is written to disk, in your browser profile.

## What's stored

- Only file contents, keyed by their git object ID. An ID always points to the same content, so the cache can never serve an outdated version.
- Pull requests, updates, comments and the "viewed" state are always read live.
- Contents live in the extension's IndexedDB (in its service worker), apart from the `dev.azure.com` site storage.
- The cache is capped at 100 MB. The least recently used files go first.

## When it's cleaned

- Files you haven't used for 7, 14 or 30 days (you pick) are removed when you open a pull request and when the browser starts.
- Files from merged or abandoned pull requests are removed too. This is checked once a day, when you open a pull request.
- A closed pull request never writes to the cache.

## Who can use it

- Each Azure DevOps organization has its own cache. It's emptied when the signed-in account changes.
- A pull request only uses the cache once the signed-in account has been checked, and only while the pull request is active.
- The cache is never used in private browsing.

## The Cache menu

- It shows the cache size, the number of files, how much of it belongs to the open pull request, and how many files on the page came from the cache.
- **Clear cache** empties everything, including the recorded accounts and check dates. Turning the cache off does the same.
