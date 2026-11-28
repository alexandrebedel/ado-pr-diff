# Install

You need [Node.js](https://nodejs.org) to build the extension.

## Chrome

1. Build it:

   ```bash
   npm install
   npm run build
   ```

   `npm run build:dev` gives a development build instead (unminified, with source maps, see [Development](development.md)).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `dist` folder.
4. Open a pull request and go to the **Files** tab.

To update, pull the latest code, run `npm run build` again, then click the reload button on the extension's card in `chrome://extensions`.

## Firefox (127 or later)

1. Build the Firefox version, which goes to `dist-firefox`:

   ```bash
   npm run build:firefox
   ```

2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `dist-firefox/manifest.json`.

Firefox removes temporary add-ons when it closes. To keep it installed:

- Regular Firefox only accepts add-ons signed by Mozilla. Upload it to [addons.mozilla.org](https://addons.mozilla.org/developers/) as an unlisted add-on to get it signed.
- Firefox Developer Edition, Nightly and ESR accept unsigned add-ons once `xpinstall.signatures.required` is set to `false` in `about:config`.

If the view doesn't show up, open `about:addons`, then **ADO PR Diff** → **Permissions**, and allow access to `dev.azure.com`.

## Sharing it with your team

- Prefer a signed release: the Chrome Web Store (as an unlisted item) or addons.mozilla.org. Your team gets signing and automatic updates.
- If you share a zip by hand, also share its SHA-256 hash so people can check it before unzipping:

  ```bash
  shasum -a 256 ado-pr-diff-<version>.zip
  ```

  On Windows: `Get-FileHash ado-pr-diff-<version>.zip`.
