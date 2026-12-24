# Install

The simplest is the [Chrome Web Store](https://chromewebstore.google.com/detail/ado-pr-diff/knhkcfogdjmbjjahkhdmkkglpedfmkcc) or [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/ado-pr-diff/) (Firefox 140 or later): updates then install on their own.

Each [release](https://github.com/alexandrebedel/ado-pr-diff/releases) also has a zip for Chrome, a zip for Firefox, and a `SHA256SUMS` file, installed as below. You can also [build from source](#building-from-source).

## Chrome, from the zip

1. Download `ado-pr-diff-<version>-chrome.zip` from the [latest release](https://github.com/alexandrebedel/ado-pr-diff/releases/latest).
2. Unzip it somewhere you'll keep it: Chrome loads the extension from that folder.
3. Open `chrome://extensions` and turn on **Developer mode**.
4. Click **Load unpacked** and pick the unzipped folder.
5. Open a pull request and go to the **Files** tab.

To update, unzip the new version over the old folder, then click the reload button on the extension's card in `chrome://extensions`.

## Firefox, from the zip (140 or later)

1. Download `ado-pr-diff-<version>-firefox.zip` from the [latest release](https://github.com/alexandrebedel/ado-pr-diff/releases/latest).
2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick the zip.

Firefox removes temporary add-ons when it closes. To keep it installed:

- Regular Firefox only accepts add-ons signed by Mozilla: install it from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/ado-pr-diff/) instead.
- Firefox Developer Edition, Nightly and ESR accept unsigned add-ons once `xpinstall.signatures.required` is set to `false` in `about:config`.

If the view doesn't show up, open `about:addons`, then **Better PR Diffs for Azure DevOps** → **Permissions**, and allow access to `dev.azure.com` and `*.visualstudio.com`.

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

- Point people to the [Chrome Web Store](https://chromewebstore.google.com/detail/ado-pr-diff/knhkcfogdjmbjjahkhdmkkglpedfmkcc) or [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/ado-pr-diff/): they get the signed version and its updates.
- If your organization only allows extensions it has reviewed, point it to the [release page](https://github.com/alexandrebedel/ado-pr-diff/releases): each zip comes with its hash.
