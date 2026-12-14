# Repository Folders Protocol v1

A public, declaration-only JSON document. Personal accounts publish
`OWNER/OWNER/.github/repository-folders.json`; organizations publish
`OWNER/.github/repository-folders.json` (the file is at the root of the
organization's .github repository). Retrieve through the GitHub Contents API:
`https://api.github.com/repos/OWNER/REPO/contents/PATH` without a ref, using
the raw media type, no credentials, HTTPS and no redirects. The account type is
determined from the visited page. No alternate sources are supported.

The root has integer version 1 and a folders array. Each folder has a globally
unique ASCII id (1–64 characters, letters/digits/underscore/hyphen), a nonempty
name (1–128 Unicode code points), optional description (up to 1024), optional
repositories and children arrays. Array order is display order. Missing arrays
mean empty arrays. Empty folders and multiple memberships are legal; duplicate
repository references within one folder are deduplicated case-insensitively.
Repository names are ASCII letters, digits, periods, underscores and hyphens,
1–100 characters, excluding . and ..; no owner, URL, or path. Only verified
visible repositories belonging to the current owner match (case-insensitively).
Unknown or renamed repositories become unresolved references until edited;
never follow redirects or synthesize links. Unreferenced visible repositories
appear in an implicit uncategorized group in native discovery order.

Limits: UTF-8 document 262144 bytes, 16 folder levels, 1000 folders, 10000
references. Reject invalid UTF-8, control characters, unpaired surrogates and
bidirectional formatting controls in labels. Unknown fields are rejected in v1
(including prototype-related keys). Invalid documents and unknown versions are
ignored atomically; display the native list or a validated local layout.
The JSON Schema handles shape and per-field constraints; implementations MUST
also enforce total limits, depth, global ID uniqueness and input byte limits.
Never interpret fields as markup, script, selectors, style or network addresses.

Local personalization is client-specific and not part of the wire protocol.

## Private overlay envelope (version 1, experimental)

The public v1 schema is unchanged. The separate private envelope has exactly
four fields: `version: 1`, `base` (the public layout the editor observed),
`layout` (the full v1 tree), and `visibility` (unique folder ID and
`auto`, `public` or `private` policy pairs). Its complete encoded size
must not exceed 256 KiB. See [private-v1.schema.json](private-v1.schema.json).
A private configuration belongs only at
`<owner>/repocanopy-private/repository-folders.json` in a verified private
repository. It must not be fetched with a public endpoint or cached across
permission changes.

When the public base matches, the full tree is authoritative; when the private
tree is unchanged from the base, use the new public tree. Otherwise apply a
three-way merge by globally unique folder ID and case-insensitive repository
name. Independent changes merge; conflicting metadata, parent changes,
deletion-versus-edit, memberships, relative sibling/repository ordering and
visibility require review. Invalid combined structures (including cycles or
limit violations) require explicit selection of a valid side. A client must
not silently overwrite a divergent remote version.

For editing and publishing, clients should retain the public revision, private
envelope revision and effective layout at edit start. A private envelope must
be based on the actual published public layout, not an unpublished projection.
Recheck both related revisions before handing off to the native editor. The
protocol itself supplies no atomic GitHub commit lock.

Public projection emits an independent v1 document. A private folder and its
entire subtree are excluded; their public repositories remain uncategorized
unless separately assigned to a public folder. A public policy explicitly
approves the folder's name, ID and description. Auto includes only unchanged
previously published metadata and excludes folders with nonpublic references
or excluded children. New metadata needs explicit approval. Unknown repository
visibility is nonpublic. A previously nonempty branch that would contain only
excluded material is omitted, even if its label was approved; genuinely empty
approved public folders remain legal. Excluded repository-name tokens in
folder metadata are also excluded. No private counts, slots, policy records
or private envelope fields are emitted.

The client-specific sensitive local backup uses the format marker
`repocanopy-sensitive-local-backup`, version 1, identity, target, layout and
visibility. It is not a wire document and MUST NOT be published. Both v1 wire
schemas reject it. Public and private v1 wire layouts are otherwise unchanged.
