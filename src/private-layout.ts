import {
  LIMIT,
  empty,
  flatten,
  validated,
  validatePolicies,
  type Folder,
  type Layout,
  type VisibilityPolicy,
} from "./protocol.ts";

export type PrivateLayout = {
  version: 1;
  base: Layout;
  layout: Layout;
  visibility: VisibilityPolicy[];
};

export type MergeConflictKind =
  | "folder-name"
  | "folder-description"
  | "folder-parent"
  | "folder-deleted"
  | "membership";

export type MergeConflict = {
  key: string;
  kind: MergeConflictKind;
  folderId?: string;
  folderName?: string;
  repository?: string;
  base: string;
  public: string;
  private: string;
};

export type MergeChoice = "public" | "private";

export type MergeResult = {
  layout: Layout;
  conflict: boolean;
  conflicts: MergeConflict[];
};

type IndexedFolder = {
  folder: Folder;
  parent: string | null;
  index: number;
};

type Membership = {
  name: string;
  folders: Set<string>;
  order: number;
};

function folderIndex(layout: Layout): Map<string, IndexedFolder> {
  const result = new Map<string, IndexedFolder>();
  const visit = (folders: Folder[], parent: string | null) => {
    folders.forEach((folder, index) => {
      result.set(folder.id, { folder, parent, index });
      visit(folder.children, folder.id);
    });
  };
  visit(layout.folders, null);
  return result;
}

function memberships(layout: Layout): Map<string, Membership> {
  const result = new Map<string, Membership>();
  let order = 0;
  for (const folder of flatten(layout.folders))
    for (const name of folder.repositories) {
      const key = name.toLowerCase();
      const existing = result.get(key);
      if (existing) existing.folders.add(folder.id);
      else
        result.set(key, {
          name,
          folders: new Set([folder.id]),
          order: order++,
        });
    }
  return result;
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  return a.size === b.size && [...a].every((value) => b.has(value));
}

function folderName(map: Map<string, IndexedFolder>, id: string | null) {
  if (id === null) return "Uncategorized";
  return map.get(id)?.folder.name ?? id;
}

function membershipLabel(
  map: Map<string, IndexedFolder>,
  folders: ReadonlySet<string>,
) {
  if (!folders.size) return "Uncategorized";
  return [...folders]
    .map((id) => folderName(map, id))
    .sort((a, b) => a.localeCompare(b))
    .join(", ");
}

function structurallyChanged(
  current: IndexedFolder,
  base: IndexedFolder,
): boolean {
  return (
    current.folder.name !== base.folder.name ||
    (current.folder.description ?? "") !== (base.folder.description ?? "") ||
    current.parent !== base.parent ||
    !sameSet(
      new Set(current.folder.repositories.map((n) => n.toLowerCase())),
      new Set(base.folder.repositories.map((n) => n.toLowerCase())),
    ) ||
    !sameSet(
      new Set(current.folder.children.map((child) => child.id)),
      new Set(base.folder.children.map((child) => child.id)),
    )
  );
}

function resolveField(
  kind: "folder-name" | "folder-description" | "folder-parent",
  folder: IndexedFolder,
  baseValue: string,
  publicValue: string,
  privateValue: string,
  choices: ReadonlyMap<string, MergeChoice>,
  conflicts: MergeConflict[],
  publicMap: Map<string, IndexedFolder>,
  privateMap: Map<string, IndexedFolder>,
) {
  if (privateValue === baseValue) return publicValue;
  if (publicValue === baseValue) return privateValue;
  if (publicValue === privateValue) return publicValue;
  const key = `folder:${folder.folder.id}:${kind === "folder-parent" ? "parent" : kind === "folder-name" ? "name" : "description"}`;
  const choice = choices.get(key);
  if (!choice) {
    conflicts.push({
      key,
      kind,
      folderId: folder.folder.id,
      folderName: folder.folder.name,
      base:
        kind === "folder-parent"
          ? folderName(publicMap, baseValue || null)
          : baseValue,
      public:
        kind === "folder-parent"
          ? folderName(publicMap, publicValue || null)
          : publicValue,
      private:
        kind === "folder-parent"
          ? folderName(privateMap, privateValue || null)
          : privateValue,
    });
  }
  return choice === "public" ? publicValue : privateValue;
}

/**
 * Three-way merge of the last public base, the current published layout and
 * the private overlay. Non-conflicting additions, removals and edits are
 * combined; divergent edits are reported and default to the private value so
 * a private classification is never silently discarded.
 */
export function mergePrivateLayout(
  publicLayout: Layout | null,
  privateLayout: PrivateLayout,
  choices: ReadonlyMap<string, MergeChoice> = new Map(),
): MergeResult {
  const publicRoot = validated(publicLayout ?? empty());
  const overlay = parsePrivateLayout(JSON.stringify(privateLayout));
  const base = overlay.base;
  const privateRoot = overlay.layout;
  const baseMap = folderIndex(base);
  const publicMap = folderIndex(publicRoot);
  const privateMap = folderIndex(privateRoot);
  const ids = new Set([
    ...baseMap.keys(),
    ...publicMap.keys(),
    ...privateMap.keys(),
  ]);
  const conflicts: MergeConflict[] = [];

  type Chosen = {
    id: string;
    name: string;
    description?: string;
    parent: string | null;
    source: "base" | "public" | "private" | "merged";
  };
  const chosen = new Map<string, Chosen>();

  for (const id of ids) {
    const b = baseMap.get(id);
    const p = publicMap.get(id);
    const v = privateMap.get(id);
    if (!p && !v) continue; // both removed
    const conflictKey = `folder:${id}:deleted`;

    if (b && !p && v) {
      const changed = structurallyChanged(v, b);
      if (!changed) continue;
      const choice = choices.get(conflictKey) ?? "private";
      if (!choices.has(conflictKey))
        conflicts.push({
          key: conflictKey,
          kind: "folder-deleted",
          folderId: id,
          folderName: v.folder.name,
          base: "Kept",
          public: "Deleted",
          private: "Kept",
        });
      if (choice === "public") continue;
      chosen.set(id, {
        id,
        name: v.folder.name,
        description: v.folder.description,
        parent: v.parent,
        source: "private",
      });
      continue;
    }

    if (b && !v && p) {
      const changed = structurallyChanged(p, b);
      if (!changed) continue;
      const choice = choices.get(conflictKey) ?? "public";
      if (!choices.has(conflictKey))
        conflicts.push({
          key: conflictKey,
          kind: "folder-deleted",
          folderId: id,
          folderName: p.folder.name,
          base: "Kept",
          public: "Kept",
          private: "Deleted",
        });
      if (choice === "private") continue;
      chosen.set(id, {
        id,
        name: p.folder.name,
        description: p.folder.description,
        parent: p.parent,
        source: "public",
      });
      continue;
    }

    if (!b) {
      if (p && v) {
        // Identical id added on both sides: combine without losing either.
        const nameKey = `folder:${id}:name`;
        if (
          p.folder.name !== v.folder.name &&
          !choices.has(nameKey) &&
          !conflicts.some((conflict) => conflict.key === nameKey)
        )
          conflicts.push({
            key: nameKey,
            kind: "folder-name",
            folderId: id,
            folderName: v.folder.name,
            base: p.folder.name,
            public: p.folder.name,
            private: v.folder.name,
          });
        const chosenName =
          p.folder.name === v.folder.name
            ? p.folder.name
            : (choices.get(nameKey) ?? "private") === "public"
              ? p.folder.name
              : v.folder.name;
        chosen.set(id, {
          id,
          name: chosenName,
          description: v.folder.description ?? p.folder.description,
          parent: v.parent,
          source: "merged",
        });
      } else if (p) {
        chosen.set(id, {
          id,
          name: p.folder.name,
          description: p.folder.description,
          parent: p.parent,
          source: "public",
        });
      } else if (v) {
        chosen.set(id, {
          id,
          name: v.folder.name,
          description: v.folder.description,
          parent: v.parent,
          source: "private",
        });
      }
      continue;
    }

    // Folder exists in all three revisions.
    if (!p || !v) continue;
    const name = resolveField(
      "folder-name",
      v,
      b.folder.name,
      p.folder.name,
      v.folder.name,
      choices,
      conflicts,
      publicMap,
      privateMap,
    );
    const description = resolveField(
      "folder-description",
      v,
      b.folder.description ?? "",
      p.folder.description ?? "",
      v.folder.description ?? "",
      choices,
      conflicts,
      publicMap,
      privateMap,
    );
    const parent = resolveField(
      "folder-parent",
      v,
      b.parent ?? "",
      p.parent ?? "",
      v.parent ?? "",
      choices,
      conflicts,
      publicMap,
      privateMap,
    );
    chosen.set(id, {
      id,
      name,
      ...(description ? { description } : {}),
      parent: parent || null,
      source: "merged",
    });
  }

  // Ensure parents refer to a folder that survived the merge.
  for (const record of chosen.values())
    if (record.parent && !chosen.has(record.parent)) record.parent = null;

  // Resolve repository memberships.
  const baseMembers = memberships(base);
  const publicMembers = memberships(publicRoot);
  const privateMembers = memberships(privateRoot);
  const keys = new Set([
    ...baseMembers.keys(),
    ...publicMembers.keys(),
    ...privateMembers.keys(),
  ]);
  const finalMembers = new Map<
    string,
    { name: string; folders: Set<string> }
  >();
  for (const key of keys) {
    const b = baseMembers.get(key)?.folders ?? new Set<string>();
    const p = publicMembers.get(key)?.folders ?? new Set<string>();
    const v = privateMembers.get(key)?.folders ?? new Set<string>();
    let result: Set<string>;
    if (sameSet(p, b)) result = new Set(v);
    else if (sameSet(v, b) || sameSet(p, v)) result = new Set(p);
    else {
      const conflictKey = `repo:${key}:membership`;
      const choice = choices.get(conflictKey);
      if (!choice)
        conflicts.push({
          key: conflictKey,
          kind: "membership",
          repository:
            privateMembers.get(key)?.name ??
            publicMembers.get(key)?.name ??
            baseMembers.get(key)?.name ??
            key,
          base: membershipLabel(baseMap, b),
          public: membershipLabel(publicMap, p),
          private: membershipLabel(privateMap, v),
        });
      result = new Set(choice === "public" ? p : v);
    }
    for (const id of [...result]) if (!chosen.has(id)) result.delete(id);
    finalMembers.set(key, {
      name:
        privateMembers.get(key)?.name ??
        publicMembers.get(key)?.name ??
        baseMembers.get(key)?.name ??
        key,
      folders: result,
    });
  }

  // Build folder order: private ordering first, then public additions.
  const orderOf = (
    map: Map<string, IndexedFolder>,
    id: string,
    parent: string | null,
  ) => {
    const item = map.get(id);
    if (!item || (item.parent ?? null) !== parent) return null;
    return item.index;
  };
  const children = new Map<string | null, string[]>();
  const rank = (id: string, parent: string | null) => {
    const v = orderOf(privateMap, id, parent);
    if (v !== null) return v;
    const p = orderOf(publicMap, id, parent);
    if (p !== null) return 10000 + p;
    return 20000 + (orderOf(baseMap, id, parent) ?? 0);
  };
  for (const record of chosen.values()) {
    const parent =
      record.parent && chosen.has(record.parent) ? record.parent : null;
    record.parent = parent;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(record.id);
  }
  for (const list of children.values())
    list.sort((a, b) => {
      const pa = chosen.get(a)!.parent;
      const pb = chosen.get(b)!.parent;
      return rank(a, pa) - rank(b, pb) || a.localeCompare(b);
    });

  const repositoriesFor = (parent: string) => {
    const names = new Map<string, { name: string; rank: number }>();
    const from = (map: Map<string, Membership>, offset: number) => {
      for (const [key, membership] of map)
        if (
          membership.folders.has(parent) &&
          finalMembers.get(key)?.folders.has(parent) &&
          !names.has(key)
        )
          names.set(key, {
            name: membership.name,
            rank: offset + membership.order,
          });
    };
    from(privateMembers, 0);
    from(publicMembers, 100000);
    from(baseMembers, 200000);
    for (const [key, membership] of finalMembers)
      if (membership.folders.has(parent) && !names.has(key))
        names.set(key, { name: membership.name, rank: 300000 });
    return [...names.values()]
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
      .map((item) => item.name);
  };

  const build = (parent: string | null): Folder[] => {
    const result: Folder[] = [];
    for (const id of children.get(parent) ?? []) {
      const record = chosen.get(id)!;
      result.push({
        id: record.id,
        name: record.name,
        ...(record.description ? { description: record.description } : {}),
        repositories: repositoriesFor(id),
        children: build(id),
      });
    }
    return result;
  };

  let layout: Layout;
  try {
    layout = validated({ version: 1, folders: build(null) });
  } catch {
    layout = privateRoot;
    conflicts.push({
      key: "layout:invalid",
      kind: "folder-deleted",
      base: "Merged layout",
      public: "Public layout",
      private: "Private layout",
    });
  }
  return { layout, conflict: conflicts.length > 0, conflicts };
}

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
  const result = mergePrivateLayout(publicLayout, privateLayout);
  return { layout: result.layout, conflict: result.conflict };
}
