import { test } from "node:test";
import assert from "node:assert/strict";
import { createBackup, readBackup } from "../src/backup.ts";
import {
  publicExport,
  parseLayout,
  validated,
  empty,
} from "../src/protocol.ts";
import { parsePrivateLayout, mergeVisibility } from "../src/private-layout.ts";
import { projectPublic } from "../src/remote-layout.ts";
import { JSDOM } from "jsdom";
import { sanitizeClone } from "../src/github/page.ts";

const target = { owner: "alice", organization: false };
const layout = validated({
  version: 1,
  folders: [
    { id: "a", name: "Apps", repositories: ["Public", "Secret"] },
    { id: "b", name: "Private workspace", repositories: ["Secret"] },
    { id: "c", name: "Secret", repositories: ["Public"] },
  ],
});
const policies = layout.folders.map((f) => ({
  id: f.id,
  visibility: "public",
}));
test("backup has distinct sensitive envelope and restores visibility only in matching context", () => {
  const text = createBackup("alice", target, layout, policies);
  assert.deepEqual(readBackup(text, "alice", target), {
    layout,
    visibility: policies,
  });
  assert.throws(() => readBackup(text, "bob", target));
  assert.throws(() =>
    readBackup(text, "alice", { ...target, organization: true }),
  );
  assert.throws(() => parseLayout(text));
  assert.throws(() => parsePrivateLayout(text));
});
test("approved metadata and nested private-only folders are excluded when visibility changes", () => {
  assert.deepEqual(
    publicExport(layout, new Set(["public"]), policies).folders.map(
      (f) => f.id,
    ),
    ["a"],
  );
  assert.deepEqual(publicExport(layout, new Set(), policies), empty());
});
test("fresh public projection rejects failed and incomplete inventories, never exporting a partial snapshot", async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async (url, opts) => {
      assert.equal(opts.credentials, "omit");
      if (url.includes("page=1&"))
        return new Response(
          JSON.stringify(
            Array.from({ length: 100 }, (_, i) => ({
              name: "repo" + i,
              visibility: "public",
              private: false,
              owner: { login: "alice" },
            })),
          ),
        );
      return new Response("", { status: 503 });
    };
    await assert.rejects(
      projectPublic(target, layout, policies, new AbortController().signal),
    );
    globalThis.fetch = async (url) =>
      new Response(
        JSON.stringify(
          url.includes("/repos?")
            ? [
                {
                  name: "Public",
                  visibility: "public",
                  private: false,
                  owner: { login: "alice" },
                },
              ]
            : empty(),
        ),
      );
    const result = await projectPublic(
      target,
      layout,
      policies,
      new AbortController().signal,
    );
    assert.deepEqual(
      result.layout.folders.map((f) => f.repositories),
      [["Public"]],
    );
  } finally {
    globalThis.fetch = real;
  }
});
test("visibility policies merge across devices and conflicting disclosure fails closed", () => {
  const base = [{ id: "a", visibility: "private" }];
  const remote = [{ id: "a", visibility: "public" }];
  const local = [{ id: "a", visibility: "auto" }];
  const unresolved = mergeVisibility(base, remote, local, layout);
  assert.equal(unresolved.conflicts.length, 1);
  assert.deepEqual(unresolved.visibility, [{ id: "a", visibility: "private" }]);
  assert.deepEqual(
    mergeVisibility(
      base,
      remote,
      local,
      layout,
      new Map([["visibility:a", "public"]]),
    ).visibility,
    remote,
  );
});
test("fetched markup reconstruction strips executable and remote-resource vectors", () => {
  const dom = new JSDOM(
    '<ul><li onclick="evil()"><custom-element onload="evil()"><a href="javascript:evil()">bad</a></custom-element><svg><a xlink:href="javascript:evil()"><animate onbegin="evil()"/></a><path d="M1 1"/></svg><img src="https://evil.invalid/x"><span style="background:url(https://evil.invalid/x)">text</span><a href="/alice/Public">Public</a></li></ul>',
    { url: "https://github.com" },
  );
  const oldDoc = globalThis.document,
    oldNode = globalThis.Node;
  globalThis.document = dom.window.document;
  globalThis.Node = dom.window.Node;
  try {
    const safe = sanitizeClone(dom.window.document.querySelector("li"));
    assert.doesNotMatch(
      safe.outerHTML,
      /evil|custom-element|xlink|animate|<img|background:url/,
    );
    assert.match(safe.outerHTML, /https:\/\/github.com\/alice\/Public/);
  } finally {
    globalThis.document = oldDoc;
    globalThis.Node = oldNode;
    dom.window.close();
  }
});
