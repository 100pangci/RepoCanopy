# Privacy policy

RepoCanopy does not collect analytics or transmit user data to any service other
than GitHub. The extension requests public layout files without authentication.
When grouping repositories across pages it uses the same GitHub origin and the
current page's existing login permissions. It never requests or reads cookies
or tokens directly. The browser may include normal same-origin cookies in
GitHub page requests. Local classifications and public configuration cache are
stored solely in browser extension storage, separated by visitor and target.
Private repository names never become public export references. Uninstalling
removes extension storage according to the browser's own rules. The extension
never writes to GitHub. Publishing is a manual action by the user.

Private layout discovery uses only ordinary same-origin GitHub HTML and embedded
page data that the signed-in viewer can already read from the fixed private
configuration repository. It does not read, export or record Cookie, token,
password or other authentication credentials, and does not send them to any
other origin. The discovered private layout lives in page memory, is merged
temporarily and expires; it is not written to extension storage as a remote
private cache. Missing visibility or a failed same-origin check degrades to the
public layout instead of retrying through an authenticated API.

Userscript drafts and pending publications use the script manager's isolated
storage. Extension drafts use extension-local storage, never browser sync.
Private remote configuration is held temporarily in the current page's
isolated runtime and cleared on focus, visibility changes or expiry. The
private publication task is stored separately from public tasks and expires
after 30 minutes. Explicit clipboard copy may expose the selected content to
your operating system clipboard; only paste it into the verified target.
