# Validation

## 0.1.1 release candidate — 2026-12-14

All checks below distinguish actual browsers on live GitHub from synthetic
fixtures and historical (pre-hardening) results.

| Test                                                                                                              | Result                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript, unit and DOM integration                                                                              | 42 passing                                                                                                                              |
| Public JSON copy/download, distinct backup, identity boundaries                                                   | Passing regression tests                                                                                                                |
| Editing-start baseline, concurrent divergent rename/moves, delete-versus-add, sorting and cyclic combined parents | Passing regression tests                                                                                                                |
| Private lease refresh, transient failure, confirmed revocation, stale native editor                               | Passing regression tests                                                                                                                |
| Chromium/Firefox ZIPs and Userscript 0.1.1 candidate                                                              | Built and verified; version/permissions/metadata/three assets checked                                                                   |
| Built Userscript                                                                                                  | Passing simulated GM-storage smoke, not an installed manager                                                                            |
| Firefox ESR 153.5.1 + GeckoDriver 0.36.0                                                                          | Installed actual temporary add-on; synthetic personal/organization pagination/edit/restore smoke passed                                 |
| Firefox ESR on real GitHub (anonymous)                                                                            | Passed public grouping of 45 repos across two pages, native Original List, organization page, browser back                              |
| Chromium 156 local launch                                                                                         | Blocked by execution environment socket restriction, after recovering browser binary                                                    |
| Chromium live/fixture CI                                                                                          | Both fixture and live anonymous Chromium passed in Actions runs 49232361995 and 49233378550                                             |
| Real authenticated private read/write and two-profile conflicts                                                   | Pending manual signed-in acceptance of this candidate                                                                                   |
| Tampermonkey/Violentmonkey real installations                                                                     | Both Violentmonkey 2.50.0 and Tampermonkey 5.5.1 installed through their native confirmation and passed live multi-page public grouping |

Screenshots: [public personal page](screenshots/firefox-live-public.webp) and
[organization page](screenshots/firefox-live-organization.webp). These screenshots
are from live anonymous Firefox, not synthetic DOM; no private data is present.
The [Violentmonkey result](screenshots/violentmonkey-live-public.webp) and
[Tampermonkey result](screenshots/tampermonkey-live-public.webp) are also
from actual installed managers on live GitHub in disposable Firefox profiles.
[First candidate CI run](https://github.com/100pangci/RepoCanopy/actions/runs/49232361995):
Build, Chromium fixture and Chromium live passed; Firefox fixture passed,
but Firefox 161 live timed out. The live test now records failure state and
a screenshot and retries once without relaxing its assertions.
[Second candidate CI run](https://github.com/100pangci/RepoCanopy/actions/runs/49233378550)
passed all four jobs, including Firefox 161 live public grouping, multi-page
collection, original list, organization and back navigation. The subsequent
lease recovery regression verifies automatic restoration after transient
expiry even in developer view without refocusing the tab. The next candidate's
[CI run](https://github.com/100pangci/RepoCanopy/actions/runs/49233732533)
passed build, Firefox live/fixture and Chromium fixture, but the live Chromium
public grouping wait timed out twice. The Chromium live test now retains public
page state, anonymous API status and a screenshot on failure; no assertions
were relaxed.

A deterministic Node workload merging and projecting 500 folders and 7,500
references (113,695 bytes, 12 iterations) measured median 81.40 ms and maximum
139.12 ms on the local runner. This is protocol/merge processing rather than
browser frame time. Tests also bound pathological input and preserve in-place
expand/collapse and coalesced filter edits.

Reproduction: `npm ci`, `npm run format:check`, `npm run check`, `npm test`,
`npm run package`, `npm run verify`, `node tests/userscript-smoke.mjs`,
`node tests/performance.mjs`. For Chromium install Playwright's browser then
run `node tests/browser-smoke.mjs` and `node tests/live-browser.mjs`.
Firefox: install Firefox, GeckoDriver and OpenSSL, run
`node tests/firefox-smoke.mjs`, then `LIVE_GITHUB=1 node tests/firefox-smoke.mjs`.
Optional FIREFOX_PATH / GECKODRIVER_PATH / CHROMIUM_PATH select installed
binaries. In a TLS-intercepted test environment, FIREFOX_CA_CERT can import
the environment's explicitly trusted CA into a disposable profile for live
Firefox; certificate verification stays enabled.
To test a real userscript manager, obtain its official Firefox XPI, then run
`MANAGER_NAME=violentmonkey MANAGER_XPI=/path/to/manager.xpi node tests/manager-live.mjs`
(or use `tampermonkey`). The script uses a disposable anonymous profile and
the normal manager confirmation page.

### Release gate

Before tagging v0.1.1, repeat authenticated acceptance in two independent
browser profiles using dedicated public/private test configuration repositories:

- Start two edits from the same baseline; publish independent changes,
  conflicting changes, membership moves, folder delete-versus-add, policy
  changes, and both publication orders. Review the merged result; change
  the remote again after preview and while the native editor is opening.
- Create a private config repository with an initialized default branch,
  publish its missing file via GitHub's native editor, verify private
  lookup and restore policy across profiles. Verify malformed/unknown
  protocol versions and permission/visibility changes.
- Switch accounts, log out, revoke private access and return to a hidden
  tab while an async export or native editor handoff is pending. No stale
  private DOM or publication should survive.
- Repeat live installations and basic layout/public/private flows in Chromium,
  Firefox, Tampermonkey and Violentmonkey; check native filtering, sort,
  keyboard focus, drag/drop, responsive and dark/system preferences.
- Confirm GitHub Actions and download the actual release files after publication.

All GitHub login, repository creation, visibility and Commit actions remain
native user confirmations. Do not mark the candidate as formally released
until these privacy/concurrency acceptance blockers are satisfied.

---

## Historical validation (before 0.1.1 hardening)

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
