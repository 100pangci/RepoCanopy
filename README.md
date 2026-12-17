# RepoCanopy

<a name="project-top"></a>

<p align="center"><img src=".github/readme-banner.svg" width="100%" alt="Browser extensions / GitHub — Organize your repositories"></p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center"><a href="#guide-1">Install</a> &nbsp; · &nbsp; <a href="#guide-2">Publish your layout</a> &nbsp; · &nbsp; <a href="#guide-3">Personalize</a></p>

**[Install Userscript](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy.user.js)** ·
[Chromium ZIP](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-chromium.zip) ·
[Firefox ZIP](https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy-firefox.zip) ·
[All releases](https://github.com/100pangci/RepoCanopy/releases)

Open, decentralized repository folders for GitHub. Publish a JSON directory
structure in your own public repository; compatible visitors see that structure
directly on your GitHub repositories tab. No server, OAuth, API token, telemetry,
or change to actual repository ownership.

[Protocol v1](spec/README.md) ·
[Security](docs/security.md) · [Privacy](docs/privacy.md)

<a name="guide-1"></a>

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

<a name="guide-2"></a>

## Publish your layout

The folders menu offers **Create configuration repository on GitHub** and the
publish dialog provides initialization links. For a personal account use a
public profile repository named after your username and
`.github/repository-folders.json` on its default branch. Organizations use
`repository-folders.json` in their public `.github` repository. For private
sync create `repocanopy-private` with private visibility, initialize its default
branch (for example with a README), then return to the repositories page.
RepoCanopy can prepare the missing configuration file in GitHub's native editor.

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

The publish dialog shows public and full previews, both targets, privacy notes,
a diff summary and pending-task status. Publishing prepares the verified JSON,
navigates to the matching native GitHub editor and tries to fill it in; review
the content there and click Commit yourself. A clipboard copy remains available
when safe autofill is not possible. RepoCanopy never clicks Commit and never
calls undocumented GitHub write APIs.

<a name="guide-3"></a>

## Personalize

Switch to Personal Layout for an independent layout or Customized Layout to
start with the developer's structure. Add folders, drag repositories between
folders (Ctrl/Command to add a membership), drag folders, or use their action
menus and Move buttons. Select multiple repositories for batch moves. Up/Down
buttons support keyboard reordering. Original List restores GitHub's display.
Copy or download independently verified public JSON and import it on another
browser to transfer public classifications. For full layouts, use the separate
sensitive local backup download. Restore it by pasting its JSON into Advanced
settings and choosing **Restore backup from JSON editor** on the same account
and target. It restores visibility policies as well as folder data; neither wire
parser accepts it for publication. Keep the backup private.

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
Violentmonkey MV3 installation, script confirmation and injection into a live
anonymous GitHub page were verified. The 0.1.1 candidate also passed live
public grouping under Violentmonkey 2.50.0 and Tampermonkey 5.5.1 on Firefox.

## Editing, private sync and publishing

Use Public layout editing or Full layout editing on your repositories page.
Folder visibility is available in each folder's Actions menu. New or changed
folder metadata requires explicit public approval. In a local layout you can
create nested folders, drag to reorder, batch-move repositories, and undo or
redo changes.

Private configuration is discovered only from GitHub same-origin pages and
embedded page data that the signed-in user can already read. It is merged in
page memory, never persisted as a private remote cache, and never obtained by
reading cookies or tokens. Short leases are renewed in the background and on
focus/visibility changes. Confirmed access loss suspends the private view;
transient errors retain the sensitive local draft. The editing baseline is
captured before the first edit and retained across reopening. Independent
remote and local changes merge automatically; conflicting edits require an
explicit local/remote choice before reviewing the merged publication.

Saving a draft does not publish. Publishing rechecks the anonymous public
inventory and fails closed when filters are active, pagination is incomplete,
the target changed or conflicts are unresolved. If the remote changes after
preview, review the new preview before trying again. GitHub owns the final
commit, so the interval between the last check and the native commit remains
a concurrency boundary. Review sensitive folder labels and the exact native
editor destination. See [security](docs/security.md), [privacy](docs/privacy.md)
and [testing](docs/testing.md).

### Real-environment acceptance

Before the 0.1.1 hardening changes, in December 2026 a real signed-in GitHub session was used to verify personal
and organization lists, anonymous viewing, native filtering, sorting,
pagination, back/forward navigation, complete Original List restoration, local
editing, drag-and-drop, and both publish previews. With user-authorized public
and private test repositories, the extension prepared each configuration in
GitHub's native editor and the user reviewed and clicked Commit; the extension
never commits. The published public file was read back anonymously, and the
private configuration was discovered only from the signed-in same-origin React
page, merged in memory and displayed without reading credentials. A later
private rename was published and verified the same way. Remaining real-environment
gaps are the live conflict-resolution flow, the reverse publish order, and
Firefox/Tampermonkey live installations; Violentmonkey MV3 injection was
verified separately.

### 0.1.1 public-browser acceptance

The unpacked 0.1.1 candidate was installed temporarily in Firefox ESR against the
real anonymous GitHub site. The profile's 45 repositories were collected
across two pages, grouped with the existing public configuration, restored
to the native list, and visited alongside a real organization page. Chromium
live CI and actual Violentmonkey/Tampermonkey installation and public grouping
also passed.

![Firefox ESR, real anonymous GitHub public grouping](docs/screenshots/firefox-live-public.webp)

Authenticated publication and two-profile conflict acceptance remain pending;
see [testing](docs/testing.md).

---

<p align="center"><a href="https://github.com/100pangci">100pangci</a> &nbsp; · &nbsp; <a href="#project-top">↑ RepoCanopy</a></p>
