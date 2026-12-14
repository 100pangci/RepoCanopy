import { test } from "node:test";
import assert from "node:assert/strict";
import { publicExport, empty, validated } from "../src/protocol.ts";
import {
  makePrivateLayout,
  applyPrivateLayout,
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
      .folders[0].repositories,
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
  assert.deepEqual(applyPrivateLayout(remote, overlay), {
    layout: remote,
    conflict: true,
  });
  assert.deepEqual(overlay.layout, layout);
  assert.throws(() =>
    parsePrivateLayout(
      JSON.stringify({ ...overlay, url: "https://evil.invalid" }),
    ),
  );
});
