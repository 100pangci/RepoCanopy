# Validation

The unit suite covers wire examples, nesting, ordering, multi-membership,
unresolved names, malformed documents, XSS literals, prototype keys, size/depth/
count limits, private export, account partitions, fixed discovery paths,
pagination policy, merge and bounded streams.

The Chromium smoke suite runs a real installed MV3 extension against intercepted
personal/organization GitHub page fixtures (not the production website). It covers
pagination, folder creation, repository movement, export and native list recovery.
Run it after installing the Playwright browser. Production GitHub DOM and
Firefox installed-extension behavior require additional testing; Firefox uses
a distinct background manifest. The initial local environment lacked a working
Chromium executable and blocked Playwright browser downloads, so browser
execution is not claimed as passing. CI executes the Chromium smoke where
browser installation is available.

Initial local verification: TypeScript checking, 16 Node tests (including three
DOM integration tests and two cache/network tests), both builds, ZIP packaging,
manifest/static security checks and localization checks passed. No real-browser
pass is claimed.

GitHub Actions subsequently passed the installed Chromium MV3 smoke on Ubuntu
24.04, including mocked personal and organization pages. The Firefox-specific
suite uses GeckoDriver temporary add-on installation and a local HTTPS fixture
proxy. Production GitHub layout validation remains a separate manual check.
