# Security model

A configuration is never executable. All shape, count, nesting, character and
byte limits are enforced in the runtime parser; unknown fields are rejected.
Only actual verified current-owner repository names become visible cards.
User-facing strings are assigned to textContent. No remotely specified links,
styles, selectors, event handlers, code, or additional requests.

Configuration fetch: fixed GitHub Contents endpoint, omitted credentials,
no redirects, fixed path, explicit timeout, streamed size cap and strict UTF-8.
Pagination fetch: same-origin GitHub only, exact current target and existing
filters, only next links sourced from GitHub HTML, no redirects. The parsed
HTML is not inserted verbatim; safe native markup is reconstructed using an
allowlist. Public export drops all references not explicitly verified public
in the currently loaded page data. Folder labels and descriptions are free
text; inspect them before publishing. No privileged API writing.

The browser requests storage, github.com content access and api.github.com
host access only. No remote executable assets or telemetry. Report vulnerabilities
privately through GitHub's security reporting if enabled.

## Publishing and private overlay

Publication is a user-initiated read-and-navigate workflow, never a GitHub
write API. Public inventory and configuration use credentialless HTTPS with
redirect rejection and bounded responses. The private probe accepts only the
fixed GitHub same-origin configuration repository, current session identity,
positive private visibility and a recognized default-branch file payload.
No private remote cache is persisted. Publication tasks expire after 30
minutes and are scoped by identity, target and configuration kind. Clipboard
copy rechecks the exact editor URL, repository visibility and remote version;
the user confirms the commit. The private probe and editor page integration
remain experimental pending authenticated production testing.
