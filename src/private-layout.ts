import {
  LIMIT,
  empty,
  validated,
  validatePolicies,
  type Layout,
  type VisibilityPolicy,
} from "./protocol.ts";

export type PrivateLayout = {
  version: 1;
  base: Layout;
  layout: Layout;
  visibility: VisibilityPolicy[];
};

export function parsePrivateLayout(raw: string): PrivateLayout {
  if (new TextEncoder().encode(raw).length > LIMIT.bytes)
    throw Error("Private configuration limit");
  const x = JSON.parse(raw);
  if (
    !x ||
    typeof x !== "object" ||
    Array.isArray(x) ||
    Object.keys(x).sort().join(",") !== "base,layout,version,visibility" ||
    x.version !== 1
  )
    throw Error("Invalid private configuration");
  const base = validated(x.base);
  const layout = validated(x.layout);
  return {
    version: 1,
    base,
    layout,
    visibility: validatePolicies(x.visibility, layout),
  };
}
export function makePrivateLayout(
  base: Layout,
  layout: Layout,
  visibility: VisibilityPolicy[],
): PrivateLayout {
  return parsePrivateLayout(
    JSON.stringify({ version: 1, base, layout, visibility }),
  );
}
export function applyPrivateLayout(
  publicLayout: Layout | null,
  privateLayout: PrivateLayout,
): { layout: Layout; conflict: boolean } {
  const p = validated(publicLayout ?? empty());
  const overlay = parsePrivateLayout(JSON.stringify(privateLayout));
  if (JSON.stringify(p) === JSON.stringify(overlay.base))
    return { layout: overlay.layout, conflict: false };
  if (JSON.stringify(overlay.base) === JSON.stringify(overlay.layout))
    return { layout: p, conflict: false };
  // Do not guess whether a divergent public edit was intended to override a
  // private move or deletion. Retain the overlay separately for explicit review.
  return { layout: p, conflict: true };
}
