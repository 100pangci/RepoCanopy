# Validation

The unit suite covers wire examples, nesting, ordering, multi-membership,
unresolved names, malformed documents, XSS literals, prototype keys, size/depth/
count limits, private export, account partitions, fixed discovery paths,
pagination policy, merge and bounded streams. DOM integration exercises editing,
original list restoration, account navigation, asynchronous races and page-two
entry; cache tests cover credentialless requests, ETag, TTL, negative cache and
cross-target message rejection.

## Verified initial development build

The [GitHub Actions run](https://github.com/100pangci/RepoCanopy/actions/runs/49141221560)
passed all three jobs:

- Build: Prettier, TypeScript, the Node test suite, Chromium and Firefox builds,
  ZIP packaging, manifest/static security checks and locale consistency.
- Chromium: actual installed MV3 extension against intercepted personal and
  organization GitHub HTML fixtures; pagination, editing, export and original
  list recovery.
- Firefox: actual temporary MV3 add-on via GeckoDriver and a local HTTPS fixture
  proxy; personal and organization pages, pagination and original list recovery.

These browser tests use synthetic GitHub page fixtures, not the live production
GitHub website. Production DOM variations, advanced GitHub-specific interactive
actions and the full cross-browser drag-and-drop/keyboard matrix are not yet
independently verified. The initial local execution environment lacked a working
Chromium executable and blocked browser downloads; the browser runs above were
executed on GitHub Actions Ubuntu 24.04.

To repeat, run `npm ci`, `npm run package`, `npm test`,
`npx playwright install chromium`, `node tests/browser-smoke.mjs`, and
`node tests/firefox-smoke.mjs` with Firefox, GeckoDriver and OpenSSL installed.

## Real GitHub browser acceptance (December 2026)

A persistent Playwright Chromium profile with the built MV3 extension was used
against live github.com after the user signed in through the native page. The
helpers read only `meta[name="user-login"]` to detect the viewer; no cookie,
token or password was read, exported or recorded.

Verified on the real DOM:

- Personal repositories page: 45 repositories loaded across two native pages,
  grouped tree, search filter synchronization, native sort navigation, forward
  and back navigation, and complete Original List restoration.
- Organization React repository list: 9 rows recognized, header mounted and
  the native page untouched when no configuration was available.
- Anonymous viewing of personal and organization pages, narrow layout, dark
  theme and first-paint stability.
- Local editing: folder creation, nested folders, drag into a folder,
  multi-selection, undo/redo, public visibility confirmation and both publish
  previews; no page errors were recorded.
- With two user-authorized test repositories, the public and private
  configurations were prepared by the extension and committed by the user
  through GitHub's own editor. The extension never clicked Commit.
- Public target: the published file was read back anonymously, and the live
  personal page rendered the published folder and membership.
- Private target: same-origin React code-view discovery loaded the privately
  committed envelope, merged it over the public layout, and displayed the
  private folder and membership. A later private rename was published through
  the native private editor (user commit) and verified by re-reading the remote
  file and reloading the merged page. Only `meta[name="user-login"]` was read;
  no cookie, token or password was read, exported or recorded.
- Regression/performance checks: expand-all and collapse-all now update the
  existing `<details>` nodes instead of replacing the tree; native filter input
  is coalesced; completed page collection is not fetched again on mode or
  editing switches; opening not-yet-built folders marks the resulting live-row
  moves as extension mutations. Measured on the 47-repository live page, typing
  six filter characters dropped from six tree rebuilds plus a 65 ms long task
  to one rebuild and no long task, and entering edit mode dropped from three
  rebuilds (110/139 ms long tasks) to one rebuild (about 70 ms).

Remaining real-environment gaps: conflict resolution was exercised with unit
fixtures but not yet with divergent public/private live edits; the reverse
publishing order (private before public) was not repeated end-to-end; the
Firefox add-on and Tampermonkey manager still need live installation checks.
Native editor handoff never clicks Commit and no undocumented GitHub write
endpoint is used.

## Userscript and private/publishing features

Public inventory, projection, private envelope, three-way merge and native
publishing path checks have unit coverage. The private probe accepts only the
fixed same-origin configuration repository and temporary in-memory state; a
failed identity, visibility or file-page check blocks the operation rather
than falling back to an authenticated API or cross-origin redirect.
Violentmonkey 2.50.0 MV3 was installed unpacked in a fresh Chromium profile,
`RepoCanopy.user.js` was installed through Violentmonkey's own confirmation
page, and the script injected on a live anonymous GitHub profile page without
altering an unconfigured native list. That profile was isolated from the signed-
in GitHub profile. Tampermonkey installation still requires manual acceptance.
