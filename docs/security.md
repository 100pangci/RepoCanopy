# Security model

## Trust boundaries

- Remote public and private configuration is declarative, not executable.
  Both v1 parsers reject unknown fields/versions, invalid names, control
  characters, prototype-related fields, duplicate IDs and invalid nested
  structures. UTF-8 bytes, references, folder count and depth are bounded.
  Folder strings are rendered as text; configurations cannot specify URLs,
  HTML, CSS, selectors, scripts, requests or permissions.
- Public configuration and inventory requests are credentialless, limited to
  fixed GitHub API paths, reject redirects and have timeout/stream bounds.
  A failed or truncated inventory cannot authorize an export. Duplicate
  inventory entries across pages abort rather than accepting a moving snapshot.
- Private discovery is same-origin only, scoped to the current viewer and
  fixed private repository/file. Repository visibility, identity, default
  branch and recognized GitHub code-page data are verified; a missing file
  is checked against the still-accessible private repository. No token, cookie
  extraction, authenticated API, OAuth app or custom server is used.
- Pagination is same-origin, owner/filter/identity constrained and bounded to
  100 pages and 10,000 rows. Fetched cards are reconstructed with safe HTML/SVG
  tags and attributes rather than imported verbatim. Custom elements, executable
  markup, external resource URLs and event attributes are excluded.
- Permissions remain storage, GitHub content-script access and the GitHub API
  host only. Userscript grants remain isolated local storage only.

## Public projection

Every application-owned public preview, clipboard copy, JSON download and
publication uses the same projection, backed by a fresh anonymous public
repository inventory. The current DOM list is never the allowlist. Unknown,
internal, private, renamed, transferred or deleted names are not eligible.
Private policy excludes the entire subtree. Unapproved labels/descriptions and
private-only branches are excluded even when the folder was once approved.
Mixed folders require explicit public metadata approval (or unchanged existing
public metadata under the automatic policy). Excluded repository names found
as literal tokens in folder ID, name or description also exclude that folder.
Only relative ordering of surviving public items is emitted; there are no
private slots, counts or visibility policy records.

Folder labels/descriptions are arbitrary user-written text. No algorithm can
prove that an arbitrary string contains no sensitive information; review
explicitly approved public metadata and the final public preview. The full
editor and sensitive backup are intentionally private. The backup has a distinct
format marker, account/target binding and filename; both wire parsers reject it.

## Sessions and publication

Navigation, account changes, Turbo cache/render, pagehide and extension
invalidation abort page operations, close dialogs/menus and remove the old
grouped DOM. Async results are checked against the originating page and viewer.
Local drafts persist under viewer + target keys; the write queue cannot let
an earlier session's pending save overtake a new session's save.

Private access and editor permission use short leases, refreshed proactively
and on visible/focused tabs. Successful unchanged checks do not rebuild the
layout. Transient errors retain the saved draft; expired/unverified private
state is hidden until renewed. Transient errors retain a scheduled background
retry even after the lease expires, so recovery does not require user focus or
a manual refresh. Definitive access loss closes sensitive UI.
Private read permission is not organization edit permission: a matching native
editor must be verified for organization publication.

Public and private edits retain the base observed at the beginning of editing.
The latest remote layout and policies are three-way merged before preview.
Divergent metadata, parent/membership, deletion, ordering and visibility changes
require explicit choices; cyclic/oversized results are not silently accepted.
Choices are scoped to the exact merge inputs and are invalidated by new remote
revisions. After a successful merge the reviewed result becomes the next local
baseline. Publication rechecks preview fingerprint, actual current public and
private states, branch, identity and visibility. A public task originating from
a private overlay retains only a SHA-256 guard for that private revision, not the
private JSON. A private task's public base must still match the public file.

The native handoff expires after 30 minutes. Before filling, it rechecks the
current task, exact URL, same-origin editor identity/repository, branch,
related configurations, editor instance, filename and public inventory.
It never selects or clicks a Commit control. An ambiguous editor fails closed
to user-controlled copy; the copy still requires verification. A user must
review GitHub's native editor and commit dialog.

## Remaining boundaries

GitHub's native commit operation is not an atomic compare-and-swap controlled
by RepoCanopy. Configuration, access or repository visibility can change after
the last check and before a user confirms the commit. The user must reread the
preview if an editor is left open, and GitHub's normal conflict controls remain
authoritative. The extension cannot erase data manually copied to the clipboard,
saved to local backup, or deliberately entered into GitHub's editor. Local
drafts and pending private publications may contain sensitive data on the
device; they are not browser-sync data or analytics. The private overlay is
not a durable remote cache. A renamed or transferred repository is not inferred
from its old name: unresolved references need explicit user correction.

Real authenticated cross-device and permission-revocation acceptance remains
required before a formal 0.1.1 release. Report vulnerabilities privately through
GitHub security reporting if enabled.
