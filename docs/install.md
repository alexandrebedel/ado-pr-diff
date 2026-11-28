# Install

Each [release](https://github.com/alexandrebedel/ado-pr-diff/releases) has a zip for Chrome, a zip for Firefox, and a `SHA256SUMS` file. You can also [build from source](#building-from-source).

## Chrome

1. Download `ado-pr-diff-<version>-chrome.zip` from the [latest release](https://github.com/alexandrebedel/ado-pr-diff/releases/latest).
2. Unzip it somewhere you'll keep it: Chrome loads the extension from that folder.
3. Open `chrome://extensions` and turn on **Developer mode**.
4. Click **Load unpacked** and pick the unzipped folder.
5. Open a pull request and go to the **Files** tab.

To update, unzip the new version over the old folder, then click the reload button on the extension's card in `chrome://extensions`.

## Firefox (127 or later)

1. Download `ado-pr-diff-<version>-firefox.zip` from the [latest release](https://github.com/alexandrebedel/ado-pr-diff/releases/latest).
2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick the zip.

Firefox removes temporary add-ons when it closes. To keep it installed:

- Regular Firefox only accepts add-ons signed by Mozilla. Upload the zip to [addons.mozilla.org](https://addons.mozilla.org/developers/) as an unlisted add-on to get it signed.
- Firefox Developer Edition, Nightly and ESR accept unsigned add-ons once `xpinstall.signatures.required` is set to `false` in `about:config`.

If the view doesn't show up, open `about:addons`, then **ADO PR Diff** → **Permissions**, and allow access to `dev.azure.com`.

## Checking a download

Put `SHA256SUMS` next to the zips and run:

```bash
shasum -a 256 -c SHA256SUMS --ignore-missing
```

On Windows, compare the output of `Get-FileHash ado-pr-diff-<version>-chrome.zip` with the line in `SHA256SUMS`.

## Building from source

You need [Node.js](https://nodejs.org).

```bash
npm install
npm run build
```

The extension is built in `dist` (`npm run build:firefox` builds the Firefox version in `dist-firefox`). Load that folder as above. `npm run build:dev` gives a development build instead (unminified, with source maps, see [Development](development.md)).

To update, pull the latest code, build again, then reload the extension.

## Sharing it with your team

- Prefer a signed release: the Chrome Web Store (as an unlisted item) or addons.mozilla.org. Your team gets signing and automatic updates.
- Otherwise, point people to the [release page](https://github.com/alexandrebedel/ado-pr-diff/releases) so they get the zips with their hashes.
