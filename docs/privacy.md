# Privacy policy

RepoCanopy does not collect analytics or transmit user data to any service other
than GitHub. Public configuration and public repository inventory requests omit
credentials. The repository-list collector and private configuration reader use
only normal same-origin GitHub pages with the browser's existing session. No
authentication credentials are read, exported or recorded.

Local classifications, editing baselines, drafts and pending publications use
isolated extension-local storage or userscript-manager storage, partitioned by
viewer and target. They are never uploaded automatically or stored in browser
sync. Private overlay data is verified in page memory, not persisted as a
remote cache. The user-created full draft is different: it can contain private
repository names and its remote editing baseline, and remains local so it can
be recovered after a temporary network or access failure. Confirmed access loss
and identity/navigation changes remove the extension's private view and dialogs.
An expired access lease suspends display until reverified.

The advanced JSON editor intentionally shows the full editable layout. Its
public preview, copy and download are separate, freshly verified, public-only
projections. An explicitly confirmed full backup uses a distinct
`repocanopy-sensitive-local-backup.json` filename and includes local policies;
it is bound to the original viewer and target and cannot be parsed as a public
or private publication file. Keep backups private.

A pending private publication contains sensitive JSON locally for native editor
handoff and expires after 30 minutes; verified/cancelled or accessed expired
tasks are removed. A public publication stores its public JSON and, if derived
from an accessible private overlay, a revision digest only. Clipboard copies
are controlled by the operating system; do not paste sensitive data into public
repositories. Uninstalling removes extension storage according to browser or
script-manager rules.

RepoCanopy never commits to GitHub. Repository creation, repository visibility,
and commit confirmation remain user actions on GitHub's own pages.
