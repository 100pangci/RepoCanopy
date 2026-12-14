export const LIMIT = Object.freeze({
  bytes: 262144,
  depth: 16,
  folders: 1000,
  refs: 10000,
  name: 128,
  description: 1024,
});
export type Folder = {
  id: string;
  name: string;
  description?: string;
  repositories: string[];
  children: Folder[];
};
export type Layout = { version: 1; folders: Folder[] };
export type Target = { owner: string; organization: boolean };
export const empty = (): Layout => ({ version: 1, folders: [] });
export const repoName = (s: unknown): s is string =>
  typeof s === "string" &&
  /^[a-z0-9_.-]{1,100}$/i.test(s) &&
  s !== "." &&
  s !== "..";
export const account = (s: unknown): s is string =>
  typeof s === "string" && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(s);
const validText = (s: unknown, max: number, min = 0): s is string =>
  typeof s === "string" &&
  [...s].length >= min &&
  [...s].length <= max &&
  !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u.test(
    s,
  );
const object = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).every((k) => keys.includes(k));
function invalid(): never {
  throw new Error("Invalid protocol v1 document");
}
export function parseLayout(raw: string): Layout {
  if (new TextEncoder().encode(raw).length > LIMIT.bytes) invalid();
  const root: unknown = JSON.parse(raw);
  if (
    !object(root, ["version", "folders"]) ||
    root.version !== 1 ||
    !Array.isArray(root.folders)
  )
    invalid();
  let count = 0,
    refs = 0;
  const ids = new Set<string>();
  function folder(v: unknown, depth: number): Folder {
    if (
      ++count > LIMIT.folders ||
      depth > LIMIT.depth ||
      !object(v, ["id", "name", "description", "repositories", "children"])
    )
      invalid();
    const { id, name, description, repositories = [], children = [] } = v;
    if (
      typeof id !== "string" ||
      !/^[a-z0-9_-]{1,64}$/i.test(id) ||
      ids.has(id) ||
      !validText(name, LIMIT.name, 1) ||
      (description !== undefined &&
        !validText(description, LIMIT.description)) ||
      !Array.isArray(repositories) ||
      !Array.isArray(children)
    )
      invalid();
    ids.add(id);
    refs += repositories.length;
    if (refs > LIMIT.refs || !repositories.every(repoName)) invalid();
    const seen = new Set<string>();
    return {
      id,
      name,
      ...(description === undefined ? {} : { description }),
      repositories: repositories.filter((r) => {
        const key = r.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
      children: children.map((c) => folder(c, depth + 1)),
    };
  }
  return { version: 1, folders: root.folders.map((v) => folder(v, 1)) };
}
export const validated = (v: unknown): Layout => parseLayout(JSON.stringify(v));
export function flatten(folders: Folder[]): Folder[] {
  return folders.flatMap((f) => [f, ...flatten(f.children)]);
}
export function configurationURL(target: Target): string {
  if (!account(target.owner) || typeof target.organization !== "boolean")
    invalid();
  const o = encodeURIComponent(target.owner.toLowerCase());
  return (
    "https://api.github.com/repos/" +
    o +
    "/" +
    (target.organization
      ? ".github/contents/repository-folders.json"
      : o + "/contents/.github/repository-folders.json")
  );
}
export function targetFromURL(url: string): Target | null {
  const u = new URL(url);
  if (u.origin !== "https://github.com") return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (
    parts.length === 1 &&
    account(parts[0]) &&
    u.searchParams.get("tab") === "repositories"
  )
    return { owner: parts[0].toLowerCase(), organization: false };
  if (
    parts.length === 3 &&
    parts[0] === "orgs" &&
    parts[2] === "repositories" &&
    account(parts[1])
  )
    return { owner: parts[1].toLowerCase(), organization: true };
  return null;
}
export const targetKey = (t: Target) =>
  (t.organization ? "org:" : "user:") + t.owner.toLowerCase();
export function localKey(viewer: string, t: Target): string {
  if (viewer !== "anonymous" && !account(viewer)) invalid();
  return "layout:v1:" + viewer.toLowerCase() + ":" + targetKey(t);
}
export type Local = { mode: "personal" | "customized"; layout: Layout };
export function effective(
  remote: Layout | null,
  local: Local | null,
  mode: string,
): Layout | null {
  return mode === "original"
    ? null
    : mode === "developer"
      ? remote
      : local?.mode === mode
        ? local.layout
        : mode === "personal"
          ? empty()
          : (remote ?? empty());
}
export function group<T extends { name: string }>(layout: Layout, items: T[]) {
  const index = new Map(items.map((r) => [r.name.toLowerCase(), r]));
  const used = new Set<string>(),
    missing = new Set<string>();
  const folders = new Map<string, T[]>();
  for (const f of flatten(layout.folders)) {
    const rows: T[] = [];
    for (const name of f.repositories) {
      const key = name.toLowerCase(),
        row = index.get(key);
      if (row) {
        rows.push(row);
        used.add(key);
      } else missing.add(name);
    }
    folders.set(f.id, rows);
  }
  return {
    folders,
    missing: [...missing],
    uncategorized: items.filter((r) => !used.has(r.name.toLowerCase())),
  };
}
export type Visibility = "auto" | "public" | "private";
export type VisibilityPolicy = { id: string; visibility: Visibility };
export function validatePolicies(
  policies: unknown,
  layout: Layout,
): VisibilityPolicy[] {
  if (!Array.isArray(policies) || policies.length > LIMIT.folders) invalid();
  const ids = new Set(flatten(layout.folders).map((f) => f.id));
  const seen = new Set<string>();
  const result: VisibilityPolicy[] = [];
  for (const p of policies) {
    if (
      !object(p, ["id", "visibility"]) ||
      typeof p.id !== "string" ||
      !ids.has(p.id) ||
      seen.has(p.id) ||
      (p.visibility !== "auto" &&
        p.visibility !== "public" &&
        p.visibility !== "private")
    )
      invalid();
    seen.add(p.id);
    result.push({ id: p.id, visibility: p.visibility });
  }
  return result;
}
// Only previously public metadata or explicitly approved folder metadata can
// enter a public document. Unknown repositories are never public.
export function publicExport(
  layout: Layout,
  knownPublic: ReadonlySet<string>,
  policies: readonly VisibilityPolicy[] = [],
  previousPublic: Layout = empty(),
): Layout {
  const clean = validated(layout);
  const policy = new Map(
    validatePolicies(policies, clean).map((p) => [p.id, p.visibility]),
  );
  const prior = new Map(
    flatten(validated(previousPublic).folders).map((f) => [f.id, f]),
  );
  const isPublic = (name: string) => knownPublic.has(name.toLowerCase());
  const excludedNames = new Set(
    flatten(clean.folders).flatMap((f) =>
      f.repositories
        .filter((name) => !isPublic(name))
        .map((name) => name.toLowerCase()),
    ),
  );
  const containsExcludedName = (text: string) =>
    (text.toLowerCase().match(/[a-z0-9_.-]+/g) ?? []).some((word) =>
      excludedNames.has(word),
    );
  function project(f: Folder): Folder | null {
    const v = policy.get(f.id) ?? "auto";
    if (
      v === "private" ||
      [f.id, f.name, f.description ?? ""].some(containsExcludedName)
    )
      return null;
    const old = prior.get(f.id);
    const alreadyPublic =
      old?.name === f.name && old.description === f.description;
    if (v !== "public" && !alreadyPublic) return null;
    const children = f.children.flatMap((child) => {
      const result = project(child);
      return result ? [result] : [];
    });
    const repositories = f.repositories.filter(isPublic);
    // A folder containing only excluded material is itself excluded, even
    // when its label was approved earlier. Empty public folders remain legal.
    if (
      !repositories.length &&
      !children.length &&
      (f.repositories.length || f.children.length)
    )
      return null;
    if (
      v === "auto" &&
      (repositories.length !== f.repositories.length ||
        children.length !== f.children.length)
    )
      return null;
    return {
      id: f.id,
      name: f.name,
      ...(f.description === undefined ? {} : { description: f.description }),
      repositories,
      children,
    };
  }
  return validated({
    version: 1,
    folders: clean.folders.flatMap((f) => {
      const projected = project(f);
      return projected ? [projected] : [];
    }),
  });
}
export async function boundedText(
  response: Response,
  limit: number,
): Promise<string> {
  if (!response.body) throw new Error("Missing response body");
  const reader = response.body.getReader(),
    decoder = new TextDecoder("utf-8", { fatal: true });
  let n = 0,
    result = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > limit) throw new Error("Response limit");
      result += decoder.decode(value, { stream: true });
    }
    return result + decoder.decode();
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  } finally {
    reader.releaseLock();
  }
}
export function mergeLayouts(
  base: Layout,
  local: Layout,
  remote: Layout,
): Layout {
  if (JSON.stringify(base) === JSON.stringify(local)) return validated(remote);
  const old = new Map(flatten(base.folders).map((f) => [f.id, f]));
  const latest = new Map(flatten(remote.folders).map((f) => [f.id, f]));
  const present = new Set(flatten(local.folders).map((f) => f.id));
  const copy = validated(local);
  for (const f of flatten(copy.folders)) {
    const b = old.get(f.id),
      r = latest.get(f.id);
    if (!b || !r) continue;
    if (f.name === b.name) f.name = r.name;
    if (f.description === b.description) {
      if (r.description === undefined) delete f.description;
      else f.description = r.description;
    }
    if (JSON.stringify(f.repositories) === JSON.stringify(b.repositories))
      f.repositories = [...r.repositories];
  }
  const byId = new Map(flatten(copy.folders).map((f) => [f.id, f]));
  function additions(fs: Folder[], parent: Folder | null) {
    for (const f of fs) {
      if (present.has(f.id)) {
        additions(f.children, byId.get(f.id) ?? null);
        continue;
      }
      if (old.has(f.id)) continue;
      const next = {
        ...f,
        repositories: [...f.repositories],
        children: [] as Folder[],
      };
      (parent ? parent.children : copy.folders).push(next);
      additions(f.children, next);
    }
  }
  additions(remote.folders, null);
  try {
    return validated(copy);
  } catch {
    return validated(local);
  }
}
