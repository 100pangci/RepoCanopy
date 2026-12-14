# Changelog

## 0.1.1 — release candidate (unreleased)

- Fixed raw public JSON copy/download and page-wide visibility allowlisting.
  Public preview, export and publication use one freshly verified projection.
- Added explicitly confirmed sensitive local backup and account-scoped restore
  with visibility policies; the backup is not a publication format.
- Added page/session teardown, cancellable native handoff and permission leases.
- Retained original editing baselines and three-way merge for concurrent
  public/private edits, ordering, memberships, deletion and visibility.
- Added native repository setup entry points and supported verified private
  repositories with no configuration file.
- Hardened fetched card construction, inventory and pagination validation.
- Added regression tests, bounded protocol/merge performance workload and real
  anonymous GitHub browser acceptance.
- Public wire protocol remains v1; no new runtime dependencies or permissions.

Formal tag/release is withheld pending the remaining authenticated acceptance
checks described in [docs/testing.md](docs/testing.md).

## 0.1.0

Initial Userscript and Chromium / Firefox extension release.
