# Validation

The unit suite covers wire examples, nesting, ordering, multi-membership,
unresolved names, malformed documents, XSS literals, prototype keys, size/depth/
count limits, private export, account partitions, fixed discovery paths,
pagination policy, merge and bounded streams. DOM integration exercises editing,
original list restoration, account navigation, asynchronous races and page-two
entry; cache tests cover credentialless requests, ETag, TTL, negative cache and
cross-target message rejection.

## Verified initial release

The [GitHub Actions run](https://github.com/100pangci/RepoCanopy/actions/runs/49141221560)
passed all three jobs:

- Build: Prettier, TypeScript, 16 Node tests, Chromium and Firefox builds,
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

## Userscript and private/publishing development branch

Public inventory, projection, private envelope and native publishing path
checks have unit coverage. Private same-origin probes and native editor
clipboard fallback are experimental: no authenticated production GitHub
browser session is available in this development environment. A failed
identity, private visibility or file-page check must block the operation,
rather than falling back to an authenticated API or cross-origin redirect.
The private probe is explicit and its result is temporary, not a persisted
private remote cache. Userscript manager installation tests and production
native-editor behavior require manual acceptance.
