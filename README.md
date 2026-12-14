# RepoCanopy

**[Install Userscript](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy.user.js)** ·
[Chromium ZIP](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-chromium.zip) ·
[Firefox ZIP](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-firefox.zip) ·
[All releases](https://github.com/100pangci/RepoCanopy/releases)

Open, decentralized repository folders for GitHub. Publish a JSON directory
structure in your own public repository; compatible visitors see that structure
directly on your GitHub repositories tab. No server, OAuth, API token, telemetry,
or change to actual repository ownership.

[简体中文](README.zh-CN.md) · [Protocol v1](spec/README.md) ·
[Security](docs/security.md) · [Privacy](docs/privacy.md)

## Install

**Recommended:** Install Tampermonkey or Violentmonkey, then click
[Install Userscript](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy.user.js) and confirm installation in your manager.
The script checks for updates through the latest GitHub Release.

For standalone extensions, download and extract the
[Chromium ZIP](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-chromium.zip) or
[Firefox ZIP](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-firefox.zip).
Chromium: open `chrome://extensions`, enable Developer mode, select Load
unpacked and choose the extracted directory. Firefox: open
`about:debugging#/runtime/this-firefox`, choose Load Temporary Add-on and
select the ZIP or extracted manifest.json. Permanent Firefox installation
requires Mozilla signing; these ZIPs are unsigned. Reload GitHub after installation.

## Publish your layout

Create a public profile repository named after your username, then create
`.github/repository-folders.json` in its default branch. Organizations instead
use the root file `repository-folders.json` in their public `.github` repository.

```json
{
  "version": 1,
  "folders": [
    {
      "id": "android",
      "name": "Android",
      "repositories": ["Chromorph", "Lunavane"],
      "children": [
        { "id": "sync", "name": "Sync", "repositories": ["Noxfold-Sync"] }
      ]
    }
  ]
}
```

Use the JSON / Publish editor to validate, preview, copy or download the public
configuration and open the publishing repository. Commit it manually through
GitHub; RepoCanopy never writes to GitHub. Visit a profile's Repositories tab or
`/orgs/OWNER/repositories` to see published folders.

## Personalize

Switch to Personal Layout for an independent layout or Customized Layout to
start with the developer's structure. Add folders, drag repositories between
folders (Ctrl/Command to add a membership), drag folders, or use their action
menus and Move buttons. Select multiple repositories for batch moves. Up/Down
buttons support keyboard reordering. Original List restores GitHub's display.
Clear local layout resets the selected local layer. Copy/download public JSON
and import it on another browser to transfer public classifications. An explicitly
confirmed private local backup is also available in editable modes; do not publish it.

## Build and test

Node 24 and npm are required.

```sh
npm ci
npm run check
npm test
npm run package
npm run verify
npx playwright install chromium
node tests/browser-smoke.mjs
```

Installable unpacked builds: `dist/chromium`, `dist/firefox`.
ZIP archives: `artifacts/`. Runtime dependencies: none. See
[architecture](docs/architecture.md) and [testing](docs/testing.md).
Third-party clients need only the independent [v1 specification](spec/README.md)
and [JSON Schema](spec/v1.schema.json).

License: MPL-2.0.

## Userscript

Install the self-contained `RepoCanopy.user.js` from release assets using a
compatible userscript manager. It shares the extension core, uses isolated
GM storage and credentialless native Fetch for public configuration. No
`@connect`, remote `@require`, or third-party service is required. Actual
Tampermonkey and Violentmonkey installation tests are pending.

## Editing and publishing (experimental private features)

Use Public layout editing or Full layout editing on your repositories page.
Folder visibility is available in each folder's Actions menu. New or changed
folder metadata requires explicit public approval. Use Publish layout to check
the anonymous public inventory and review both trees. Prepare a public or
private publication independently, follow the native GitHub editor link, copy
the verified configuration, paste and confirm the commit yourself. Back on
the repositories page, verify the corresponding publication. Local draft
saving does not publish. If the repository is missing, use GitHub's native
creation page first. Private file discovery is experimental, explicit and
fails closed; native editor autofill and automatic private sync are not
claimed. The user must verify a private repository and may need to create the
initial configuration via GitHub before the probe can read it.
