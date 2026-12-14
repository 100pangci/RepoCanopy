import { test } from "node:test";
import assert from "node:assert/strict";
import { publicExport, empty, validated } from "../src/protocol.ts";
import {
  makePrivateLayout,
  applyPrivateLayout,
  mergePrivateLayout,
  parsePrivateLayout,
} from "../src/private-layout.ts";

const folder = (id, name, repositories, children = [], description) => ({
  id,
  name,
  repositories,
  children,
  ...(description === undefined ? {} : { description }),
});
const layout = validated({
  version: 1,
  folders: [
    folder("public", "Apps", ["Alpha", "Secret"], [], "Reviewed"),
    folder("sensitive", "Secret Research", ["Beta"], [], "Confidential"),
    folder("parent", "Hidden", [], [folder("child", "Public Child", ["Beta"])]),
  ],
});
test("projection excludes unapproved metadata, unknown refs and private ancestors", () => {
  const known = new Set(["alpha", "beta"]);
  assert.deepEqual(publicExport(layout, known), empty());
  const result = publicExport(layout, known, [
    { id: "public", visibility: "public" },
    { id: "sensitive", visibility: "private" },
    { id: "parent", visibility: "private" },
    { id: "child", visibility: "public" },
  ]);
  assert.deepEqual(
    result.folders.map((f) => f.id),
    ["public"],
  );
  assert.deepEqual(result.folders[0].repositories, ["Alpha"]);
  assert.doesNotMatch(
    JSON.stringify(result),
    /Secret|Confidential|Hidden|Beta|"id":"child"/,
  );
  assert.deepEqual(
    publicExport(layout, new Set(), [{ id: "public", visibility: "public" }])
      .folders,
    [],
  );
});
test("private overlay conflicts preserve both remote and full documents", () => {
  const base = empty();
  const overlay = makePrivateLayout(base, layout, []);
  assert.deepEqual(applyPrivateLayout(base, overlay), {
    layout,
    conflict: false,
  });
  const remote = validated({
    version: 1,
    folders: [folder("other", "New", ["Beta"])],
  });
  const merged = mergePrivateLayout(remote, overlay);
  assert.equal(merged.conflict, true);
  assert.deepEqual(
    merged.conflicts.map((conflict) => conflict.kind),
    ["membership"],
  );
  assert.deepEqual(
    merged.layout.folders.map((folder) => folder.id),
    ["public", "sensitive", "parent", "other"],
  );
  // The private classification is the default, while the public folder is
  // retained for explicit review.
  assert.deepEqual(
    merged.layout.folders.find((folder) => folder.id === "other").repositories,
    [],
  );
  const resolved = mergePrivateLayout(
    remote,
    overlay,
    new Map([["repo:beta:membership", "public"]]),
  );
  assert.equal(resolved.conflict, false);
  assert.deepEqual(
    resolved.layout.folders.find((folder) => folder.id === "other")
      .repositories,
    ["Beta"],
  );
  assert.deepEqual(overlay.layout, layout);
  assert.throws(() =>
    parsePrivateLayout(
      JSON.stringify({ ...overlay, url: "https://evil.invalid" }),
    ),
  );
});
test("three-way merge keeps non-conflicting public additions and private edits", () => {
  const base = validated({
    version: 1,
    folders: [
      folder("apps", "Apps", ["Alpha", "Beta"]),
      folder("tools", "Tools", ["Gamma"]),
    ],
  });
  const privateLayout = validated({
    version: 1,
    folders: [
      folder("apps", "Applications", ["Alpha", "Beta"], [], "Reviewed"),
      folder("tools", "Tools", ["Gamma"]),
      folder("secret", "Secret", ["Delta"]),
    ],
  });
  const remote = validated({
    version: 1,
    folders: [
      folder("apps", "Apps", ["Alpha", "Beta", "Epsilon"]),
      folder("public-new", "Public New", ["Zeta"]),
    ],
  });
  const result = mergePrivateLayout(
    remote,
    makePrivateLayout(base, privateLayout, []),
  );
  assert.equal(result.conflict, false);
  assert.deepEqual(
    result.layout.folders.map((folder) => folder.id),
    ["apps", "secret", "public-new"],
  );
  assert.equal(
    result.layout.folders.find((folder) => folder.id === "apps").name,
    "Applications",
  );
  assert.deepEqual(
    result.layout.folders.find((folder) => folder.id === "apps").repositories,
    ["Alpha", "Beta", "Epsilon"],
  );
  assert.deepEqual(
    result.layout.folders.find((folder) => folder.id === "secret").repositories,
    ["Delta"],
  );
  assert.deepEqual(
    result.layout.folders.find((folder) => folder.id === "public-new")
      .repositories,
    ["Zeta"],
  );
});
test("divergent folder metadata is reported and can be resolved", () => {
  const base = validated({
    version: 1,
    folders: [folder("apps", "Apps", ["Alpha"])],
  });
  const privateLayout = validated({
    version: 1,
    folders: [folder("apps", "Private Apps", ["Alpha"])],
  });
  const remote = validated({
    version: 1,
    folders: [folder("apps", "Public Apps", ["Alpha"])],
  });
  const overlay = makePrivateLayout(base, privateLayout, []);
  const result = mergePrivateLayout(remote, overlay);
  assert.equal(result.conflict, true);
  assert.equal(result.conflicts[0].kind, "folder-name");
  assert.equal(result.layout.folders[0].name, "Private Apps");
  const resolved = mergePrivateLayout(
    remote,
    overlay,
    new Map([["folder:apps:name", "public"]]),
  );
  assert.equal(resolved.conflict, false);
  assert.equal(resolved.layout.folders[0].name, "Public Apps");
});
test("public deletion of a privately modified folder needs review", () => {
  const base = validated({
    version: 1,
    folders: [folder("apps", "Apps", ["Alpha"])],
  });
  const privateLayout = validated({
    version: 1,
    folders: [folder("apps", "Apps", ["Alpha", "Beta"])],
  });
  const overlay = makePrivateLayout(base, privateLayout, []);
  const result = mergePrivateLayout(empty(), overlay);
  assert.equal(result.conflict, true);
  assert.equal(result.conflicts[0].kind, "folder-deleted");
  assert.equal(result.layout.folders.length, 1);
  const removed = mergePrivateLayout(
    empty(),
    overlay,
    new Map([["folder:apps:deleted", "public"]]),
  );
  assert.equal(removed.conflict, false);
  assert.equal(removed.layout.folders.length, 0);
});

test("editing baseline detects later remote rename and concurrent membership moves", () => {
  const base = validated({
    version: 1,
    folders: [
      folder("a", "A", ["Alpha"]),
      folder("b", "B", []),
      folder("c", "C", []),
    ],
  });
  const local = validated(base);
  local.folders[0].name = "Local";
  local.folders[0].repositories = [];
  local.folders[1].repositories = ["Alpha"];
  const remote = validated(base);
  remote.folders[0].name = "Remote";
  remote.folders[0].repositories = [];
  remote.folders[2].repositories = ["Alpha"];
  const merged = mergePrivateLayout(remote, makePrivateLayout(base, local, []));
  assert.deepEqual(
    new Set(merged.conflicts.map((c) => c.kind)),
    new Set(["folder-name", "membership"]),
  );
  const result = mergePrivateLayout(
    remote,
    makePrivateLayout(base, local, []),
    new Map(merged.conflicts.map((c) => [c.key, "public"])),
  );
  assert.equal(result.conflict, false);
  assert.deepEqual(result.layout, remote);
});

test("deletion versus adding a repository retains existing memberships when kept", () => {
  const base = validated({
    version: 1,
    folders: [folder("a", "A", ["Alpha"])],
  });
  const local = validated(base);
  local.folders[0].repositories.push("Beta");
  const result = mergePrivateLayout(
    empty(),
    makePrivateLayout(base, local, []),
    new Map([["folder:a:deleted", "private"]]),
  );
  assert.equal(result.conflict, false);
  assert.deepEqual(result.layout, local);
});

test("remote-only sorting is preserved and divergent sorting is a conflict", () => {
  const base = validated({
    version: 1,
    folders: [
      folder("a", "A", ["Alpha", "Beta", "Gamma"]),
      folder("b", "B", []),
      folder("c", "C", []),
    ],
  });
  const remote = validated(base);
  remote.folders.reverse();
  remote.folders[2].repositories.reverse();
  const local = validated(base);
  local.folders[1].name = "Local";
  const result = mergePrivateLayout(remote, makePrivateLayout(base, local, []));
  assert.equal(result.conflict, false);
  assert.deepEqual(
    result.layout.folders.map((f) => f.id),
    ["c", "b", "a"],
  );
  assert.deepEqual(result.layout.folders[2].repositories, [
    "Gamma",
    "Beta",
    "Alpha",
  ]);
  local.folders = [local.folders[1], local.folders[0], local.folders[2]];
  const conflict = mergePrivateLayout(
    remote,
    makePrivateLayout(base, local, []),
  );
  assert.ok(conflict.conflicts.some((c) => c.kind === "order"));
});

test("merging individually acyclic parent moves cannot silently drop a cycle", () => {
  const base = validated({
    version: 1,
    folders: [folder("a", "A", []), folder("b", "B", [])],
  });
  const local = validated({
    version: 1,
    folders: [folder("a", "A", [], [folder("b", "B", [])])],
  });
  const remote = validated({
    version: 1,
    folders: [folder("b", "B", [], [folder("a", "A", [])])],
  });
  const result = mergePrivateLayout(remote, makePrivateLayout(base, local, []));
  assert.equal(result.conflict, true);
  assert.ok(result.conflicts.find((c) => c.key === "layout:invalid"));
  assert.deepEqual(
    mergePrivateLayout(
      remote,
      makePrivateLayout(base, local, []),
      new Map([["layout:invalid", "public"]]),
    ).layout,
    remote,
  );
});
