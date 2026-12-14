import {
  account,
  LIMIT,
  targetKey,
  validated,
  validatePolicies,
  type Layout,
  type Target,
  type VisibilityPolicy,
} from "./protocol.ts";

export function createBackup(
  identity: string,
  target: Target,
  layout: Layout,
  visibility: VisibilityPolicy[],
) {
  if (!account(identity)) throw Error("Invalid backup identity");
  const clean = validated(layout);
  const raw = JSON.stringify(
    {
      format: "repocanopy-sensitive-local-backup",
      version: 1,
      identity,
      target: targetKey(target),
      layout: clean,
      visibility: validatePolicies(visibility, clean),
    },
    null,
    2,
  );
  if (new TextEncoder().encode(raw).length > LIMIT.bytes * 4)
    throw Error("Backup limit");
  return raw;
}

export function readBackup(raw: string, identity: string, target: Target) {
  if (new TextEncoder().encode(raw).length > LIMIT.bytes * 4)
    throw Error("Backup limit");
  const x = JSON.parse(raw);
  if (
    !x ||
    Object.keys(x).sort().join(",") !==
      "format,identity,layout,target,version,visibility" ||
    x.format !== "repocanopy-sensitive-local-backup" ||
    x.version !== 1 ||
    x.identity !== identity ||
    x.target !== targetKey(target)
  )
    throw Error("Backup context mismatch");
  const layout = validated(x.layout);
  return { layout, visibility: validatePolicies(x.visibility, layout) };
}
