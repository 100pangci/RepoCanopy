# Architecture

- protocol.ts: independent strict parser, deterministic grouping, export allowlist,
  account keys, three-way local merge, bounded UTF-8 stream reader.
- background.ts: public anonymous configuration discovery, storage cache, serialized
  requests, in-flight coalescing, negative cache, ETag and bounded backoff.
- github/page.ts: owner-constrained native HTML extraction for both the legacy
  user list and the React organization list, filter/sort-aware pagination, safe
  card copying and live-row restoration. github.ts used to duplicate these
  helpers; it was removed so one implementation serves runtime and tests.
- content.ts: page-scoped session, layout modes, editing, undo/redo, selection,
  conflict review, publishing and route handling.
- private-layout.ts: private envelope validation, projection and three-way merge
  of public, local and private folder/membership state.
- publishing.ts: task preparation, expiry, target revalidation, native editor
  handoff and autofill; it never submits the editor.
- ui/: shared Primer-styled header, menus, dialogs, tree, publish, conflict and
  configuration views. The same modules serve the extension and userscript.
- browser.ts: WebExtensions API boundary. Separate Chromium and Firefox MV3 manifests.

Remote and local records never share storage keys. A customized layout stores its
base and edited snapshot separately. On refresh unchanged names, descriptions and
repository lists take remote updates; explicitly edited fields and the visitor's
folder ordering/parent placement win, even if a remote folder was removed. New
remote folders append under visible parents; locally deleted IDs remain deleted.
If a merged result exceeds limits, keep the last validated local snapshot.
Every visible repository without a matching membership remains uncategorized.

Grouped rendering reuses live native row nodes and remembers each node's original
parent and sibling. Leaving grouped mode restores those nodes before revealing the
native list, so Original List remains complete and reversible; returning to a
grouped layout moves the same nodes into the tree again. Fetched later pages are
sanitized clones and never replace live nodes.

Publishing builds public and full projections in one preparation step. A task is
bound to identity, target, kind and preparation time, expires after 30 minutes and
is revalidated against the editor page before autofill. The handoff fills recognized
contenteditable or textarea editors but deliberately leaves submission to the user.

Page load is bounded to 100 pages and 10,000 distinct repositories, sequentially
following actual next links with a 350 ms delay; timeout is 15 seconds per page
and each HTML response is capped at 8 MiB. It follows existing filters and
sort options rather than bypassing them. On partial results, native pagination is
still available. Original card markup is copied with an allowlist of safe tags
and attributes, preserving ordinary links and metadata; GitHub-specific
JavaScript-only actions remain available in Original List. Unknown DOM shapes
fail open to the native page. Collapsed folders render on demand.

Public configuration cache: 15 minutes, negative 5 minutes, stale fallback on
failure, bounded streamed response. No credential forwarding. API limit backoff
is 1 minute to 1 hour. Local edits require known viewer identity (or confirmed
anonymous viewer). The remote cache contains only public declared configuration.

When entering a later page, the collector strips only pagination parameters from
the already validated list URL, loads the first page, then follows native next
links. The current visible page remains accessible even if an earlier request
fails. Large layouts default to collapsed folders with incremental 100-card
batches per group.
