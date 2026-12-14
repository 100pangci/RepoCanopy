import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  parseLayout,
  group,
  publicExport,
  localKey,
  mergeLayouts,
  configurationURL,
  targetFromURL,
  boundedText,
  LIMIT,
} from "../src/protocol.ts";
import { nextURL } from "../src/github/page.ts";
const parse = (folders) => parseLayout(JSON.stringify({ version: 1, folders }));
const folder = (id, extra = {}) => ({ id, name: id, ...extra });
test("published examples parse", () => {
  for (const p of readdirSync("spec/examples"))
    assert.equal(
      parseLayout(readFileSync("spec/examples/" + p, "utf8")).version,
      1,
    );
});
test("nested, ordered, multiple, unmatched and uncategorized", () => {
  const l = parse([
    folder("a", {
      repositories: ["B", "a", "b", "missing"],
      children: [folder("b", { repositories: ["a"] })],
    }),
    folder("empty"),
  ]);
  const rows = ["a", "B", "c"].map((name) => ({ name })),
    g = group(l, rows);
  assert.deepEqual(
    g.folders.get("a").map((r) => r.name),
    ["B", "a"],
  );
  assert.deepEqual(g.folders.get("b"), [rows[0]]);
  assert.deepEqual(g.missing, ["missing"]);
  assert.deepEqual(g.uncategorized, [rows[2]]);
});
test("reject unknown fields, invalid names, duplicate IDs, versions", () => {
  for (const f of [
    folder("x", { repositories: ["https://evil.com"] }),
    folder("x", { repositories: ["../a"] }),
    folder("x", { repositories: ["javascript:alert(1)"] }),
    folder("x", { name: "a".repeat(129) }),
    folder("x", { name: "\u202eabc" }),
    folder("x", { children: [folder("x")] }),
    folder("x", { url: "https://evil.com" }),
  ])
    assert.throws(() => parse([f]));
  assert.throws(() => parseLayout('{"version":2,"folders":[]}'));
  assert.throws(() =>
    parseLayout('{"version":1,"folders":[],"__proto__":{"polluted":true}}'),
  );
  assert.equal({}.polluted, undefined);
});
test("XSS labels remain literal strings", () => {
  const s = "<img src=x onerror=alert(1)>";
  assert.equal(parse([folder("x", { name: s })]).folders[0].name, s);
});
test("limits", () => {
  let f = folder("leaf");
  for (let i = 0; i < 16; i++) f = folder("a" + i, { children: [f] });
  assert.throws(() => parse([f]));
  assert.throws(() =>
    parse(Array.from({ length: 1001 }, (_, i) => folder("a" + i))),
  );
  assert.throws(() =>
    parse([folder("r", { repositories: Array(10001).fill("x") })]),
  );
  assert.throws(() => parseLayout(" ".repeat(LIMIT.bytes + 1)));
});
test("export excludes private and unresolved references", () => {
  const l = parse([
    folder("a", { repositories: ["public", "private", "unknown"] }),
  ]);
  assert.deepEqual(
    publicExport(l, new Set(["public"]), [{ id: "a", visibility: "public" }])
      .folders[0].repositories,
    ["public"],
  );
  assert.equal(l.folders[0].repositories.length, 3);
});
test("account isolation and fixed API discovery", () => {
  const t = { owner: "ALICE", organization: false };
  assert.notEqual(localKey("bob", t), localKey("alice", t));
  assert.notEqual(
    localKey("bob", t),
    localKey("bob", { ...t, organization: true }),
  );
  assert.equal(
    configurationURL(t),
    "https://api.github.com/repos/alice/alice/contents/.github/repository-folders.json",
  );
  assert.equal(
    configurationURL({ ...t, organization: true }),
    "https://api.github.com/repos/alice/.github/contents/repository-folders.json",
  );
  assert.throws(() =>
    configurationURL({ owner: "../evil", organization: false }),
  );
});
test("pagination rejects other origins, accounts, filters and requests", () => {
  const base = "https://github.com/alice?tab=repositories&q=test",
    t = targetFromURL(base);
  assert.equal(
    nextURL("?tab=repositories&q=test&page=2", base, t),
    base + "&page=2",
  );
  for (const href of [
    "https://evil.com/alice?tab=repositories&q=test",
    "/bob?tab=repositories&q=test",
    "?tab=repositories&q=secret&page=2",
    "?tab=repositories&q=test&redirect=evil",
    "/alice/repo",
  ])
    assert.equal(nextURL(href, base, t), null);
  const typed =
    "https://github.com/alice?tab=repositories&q=&type=&language=&sort=name";
  const tt = targetFromURL(typed);
  assert.equal(
    nextURL("?tab=repositories&q=&type=&language=&sort=name&page=2", typed, tt),
    typed + "&page=2",
  );
  assert.equal(
    nextURL("?language=&page=2&q=&sort=name&tab=repositories", typed, tt),
    "https://github.com/alice?language=&page=2&q=&sort=name&tab=repositories",
  );
  assert.equal(
    nextURL(
      "?tab=repositories&q=&type=forks&language=&sort=name&page=2",
      typed,
      tt,
    ),
    null,
  );
});
test("three-way merge preserves edits and admits remote additions", () => {
  const base = parse([
    folder("a", { repositories: ["old"] }),
    folder("deleted"),
  ]);
  const local = parse([
    folder("a", { name: "My name", repositories: ["old"] }),
  ]);
  const remote = parse([
    folder("a", { name: "Remote", repositories: ["new"] }),
    folder("deleted"),
    folder("added"),
  ]);
  const merged = mergeLayouts(base, local, remote);
  assert.deepEqual(
    merged.folders.map((f) => f.id),
    ["a", "added"],
  );
  assert.equal(merged.folders[0].name, "My name");
  assert.deepEqual(merged.folders[0].repositories, ["new"]);
});
test("stream size enforced without Content-Length", async () => {
  assert.equal(await boundedText(new Response("hello"), 5), "hello");
  await assert.rejects(boundedText(new Response("hello"), 4));
  await assert.rejects(boundedText(new Response(new Uint8Array([255])), 8));
});
test("first page discovery preserves existing filters", async () => {
  const { firstURL } = await import("../src/github/page.ts");
  const url = "https://github.com/alice?tab=repositories&q=abc&page=3";
  assert.equal(
    firstURL(url, targetFromURL(url)),
    "https://github.com/alice?tab=repositories&q=abc",
  );
  assert.equal(
    firstURL("https://github.com/alice?tab=repositories", targetFromURL(url)),
    null,
  );
});
