import { test } from "node:test";
import assert from "node:assert/strict";
import {
  destination,
  branchPath,
  editorURL,
  freshPublicNames,
} from "../src/remote-layout.ts";

test("fixed publishing destinations and non-main default branches", () => {
  const target = { owner: "alice", organization: false };
  const d = destination(target, "public");
  assert.deepEqual(d, {
    owner: "alice",
    repo: "alice",
    path: ".github/repository-folders.json",
  });
  assert.equal(
    editorURL({ ...d, kind: "public", branch: "release/next", body: "{}" }),
    "https://github.com/alice/alice/edit/release/next/.github/repository-folders.json",
  );
  assert.equal(
    editorURL({ ...d, kind: "public", branch: "trunk", body: null }),
    "https://github.com/alice/alice/new/trunk?filename=.github%2Frepository-folders.json",
  );
  assert.throws(() => branchPath("../main"));
  assert.throws(() =>
    destination({ owner: "../alice", organization: false }, "private"),
  );
});
test("public visibility is confirmed from a credentialless allowlisted inventory", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(
      url,
      "https://api.github.com/users/alice/repos?per_page=100&page=1&type=public",
    );
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    return new Response(
      JSON.stringify([
        {
          name: "Alpha",
          private: false,
          visibility: "public",
          owner: { login: "alice" },
        },
        {
          name: "Secret",
          private: true,
          visibility: "private",
          owner: { login: "alice" },
        },
        { name: "Unknown", private: false, owner: { login: "alice" } },
        {
          name: "Other",
          private: false,
          visibility: "public",
          owner: { login: "bob" },
        },
      ]),
    );
  };
  try {
    assert.deepEqual(
      await freshPublicNames({ owner: "alice", organization: false }),
      new Set(["alpha"]),
    );
  } finally {
    globalThis.fetch = previous;
  }
});
