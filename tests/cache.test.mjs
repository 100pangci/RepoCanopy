import { test } from "node:test";
import assert from "node:assert/strict";
let listener;
const storage = new Map();
globalThis.chrome = {
  storage: {
    local: {
      get: async (k) => ({ [k]: storage.get(k) }),
      set: async (o) => {
        for (const [k, v] of Object.entries(o)) storage.set(k, v);
      },
      remove: async (k) => storage.delete(k),
    },
  },
  runtime: { onMessage: { addListener: (f) => (listener = f) } },
  i18n: { getMessage: (k) => k },
};
const calls = [];
let respond = () =>
  new Response(
    JSON.stringify({ version: 1, folders: [{ id: "f", name: "Folder" }] }),
    { headers: { etag: '"one"' } },
  );
globalThis.fetch = async (url, options) => {
  calls.push({ url, options });
  return respond();
};
await import("../src/background.ts");
const request = (owner, force = false, organization = false) =>
  new Promise((resolve) => {
    const url = organization
      ? "https://github.com/orgs/" + owner + "/repositories"
      : "https://github.com/" + owner + "?tab=repositories";
    const result = listener(
      { kind: "config", owner, organization, force },
      { url },
      resolve,
    );
    if (!result) resolve(null);
  });
test("cache: credentialless fixed path, coalescing, TTL, ETag, negative and stale fallback", async () => {
  calls.length = 0;
  const [a, b] = await Promise.all([request("alice"), request("alice")]);
  assert.deepEqual(a, b);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    "https://api.github.com/repos/alice/alice/contents/.github/repository-folders.json",
  );
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.redirect, "error");
  await request("alice");
  assert.equal(calls.length, 1);
  respond = () => new Response(null, { status: 304 });
  assert.deepEqual(await request("alice", true), a);
  assert.equal(calls[1].options.headers["If-None-Match"], '"one"');
  respond = () => new Response("bad json");
  assert.deepEqual(await request("alice", true), a);
  respond = () => new Response(null, { status: 404 });
  assert.deepEqual(await request("bob"), { value: null });
  const count = calls.length;
  await request("bob");
  assert.equal(calls.length, count);
  assert.notDeepEqual(await request("alice"), await request("bob"));
});
test("cross-target messages and invalid account are rejected", () => {
  const count = calls.length;
  const reply = () => assert.fail("unexpected reply");
  assert.equal(
    listener(
      { kind: "config", owner: "bob", organization: false },
      { url: "https://github.com/alice?tab=repositories" },
      reply,
    ),
    undefined,
  );
  assert.equal(
    listener(
      { kind: "config", owner: "../bad", organization: false },
      { url: "https://github.com/alice?tab=repositories" },
      reply,
    ),
    undefined,
  );
  assert.equal(calls.length, count);
});
