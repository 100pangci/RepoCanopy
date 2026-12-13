import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { build } from "esbuild";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const code = (
  await build({
    entryPoints: ["src/content.ts"],
    bundle: true,
    write: false,
    format: "iife",
  })
).outputFiles[0].text;
const messages = JSON.parse(readFileSync("_locales/en/messages.json"));
const fixture = (owner, org = false) =>
  `<meta name="user-login" content="viewer"><main><div id="${org ? "org-repositories" : "user-repositories-list"}"><ul><li><h3><a itemprop="name codeRepository" href="/${owner}/Alpha">Alpha</a></h3><span class="Label">Public</span><p>Native description</p></li><li><h3><a itemprop="name codeRepository" href="/${owner}/Private">Private</a></h3><span class="Label">Private</span></li></ul></div></main>`;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const setup = (url, html, send) => {
  const dom = new JSDOM(html, { url, runScripts: "outside-only" }),
    w = dom.window,
    db = new Map();
  Object.assign(w, {
    TextEncoder,
    TextDecoder,
    Response,
    AbortSignal,
    AbortController,
    fetch: async () => {
      throw Error("Unexpected fetch");
    },
    structuredClone,
    confirm: () => true,
    prompt: () => null,
    chrome: {
      runtime: { id: "test-id", sendMessage: send },
      storage: {
        local: {
          get: async (k) => ({ [k]: db.get(k) }),
          set: async (o) => {
            for (const [k, v] of Object.entries(o)) db.set(k, v);
          },
        },
      },
      i18n: {
        getMessage: (k, s = []) =>
          messages[k]?.message.replace(
            /\$(\d+)/g,
            (_, i) => [].concat(s)[Number(i) - 1] ?? "",
          ) || k,
      },
    },
  });
  vm.runInContext(code, dom.getInternalVMContext());
  return { dom, w, db };
};
test("real DOM grouped view, safe literal labels, editing, export, original and account navigation", async () => {
  const layout = {
    version: 1,
    folders: [
      {
        id: "f",
        name: "<img src=x onerror=alert(1)>",
        repositories: ["Alpha", "Private", "missing"],
      },
    ],
  };
  const { dom, w, db } = setup(
    "https://github.com/alice?tab=repositories",
    fixture("alice"),
    async () => ({ value: layout }),
  );
  try {
    await delay(250);
    const d = w.document;
    assert.equal(d.querySelectorAll(".rc-root").length, 1);
    assert.equal(
      d.querySelector(".rc-tree summary").textContent,
      "<img src=x onerror=alert(1)> (2)",
    );
    assert.equal(d.querySelector(".rc-root img"), null);
    assert.equal(d.querySelector(".rc-root").dataset.grouped, "true");
    const select = d.querySelector(".rc-toolbar select");
    const click = (label) =>
      [...d.querySelectorAll(".rc-root button")]
        .find((b) => b.textContent === label)
        .click();
    select.value = "customized";
    select.dispatchEvent(new w.Event("change"));
    w.prompt = () => "My folder";
    click("New folder");
    assert.ok(d.querySelector(".rc-tree").textContent.includes("My folder"));
    click("JSON / Publish");
    const output = JSON.parse(d.querySelector("textarea").value);
    assert.deepEqual(output.folders[0].repositories, ["Alpha"]);
    await delay(30);
    assert.ok(db.has("layout:v1:viewer:user:alice"));
    click("Original List");
    assert.equal(d.querySelector(".rc-root").dataset.grouped, "false");
    w.history.pushState({}, "", "/orgs/acme/repositories");
    d.body.replaceChildren();
    const parsed = new w.DOMParser().parseFromString(
      fixture("acme", true),
      "text/html",
    );
    d.body.append(parsed.querySelector("main"));
    await delay(350);
    assert.equal(d.querySelectorAll(".rc-root").length, 1);
    assert.equal(d.querySelector(".rc-toolbar select").value, "developer");
    assert.ok(!d.querySelector(".rc-tree").textContent.includes("My folder"));
  } finally {
    dom.window.close();
  }
});
test("stale remote completion cannot mutate a newly visited account", async () => {
  let resolveAlice;
  const { dom, w } = setup(
    "https://github.com/alice?tab=repositories",
    fixture("alice"),
    (msg) =>
      msg.owner === "alice"
        ? new Promise((r) => (resolveAlice = r))
        : Promise.resolve({
            value: { version: 1, folders: [{ id: "b", name: "Bob" }] },
          }),
  );
  try {
    await delay(180);
    w.history.pushState({}, "", "/bob?tab=repositories");
    const d = w.document,
      parsed = new w.DOMParser().parseFromString(fixture("bob"), "text/html");
    d.body.replaceChildren(parsed.querySelector("main"));
    await delay(250);
    resolveAlice({
      value: { version: 1, folders: [{ id: "a", name: "Alice late" }] },
    });
    await delay(200);
    assert.ok(d.querySelector(".rc-tree").textContent.includes("Bob"));
    assert.ok(!d.querySelector(".rc-tree").textContent.includes("Alice late"));
  } finally {
    dom.window.close();
  }
});
test("pagination from page two includes page one and preserves original access", async () => {
  const url = "https://github.com/alice?tab=repositories&page=2";
  const layout = {
    version: 1,
    folders: [{ id: "f", name: "All", repositories: ["Alpha", "Beta"] }],
  };
  const html = fixture("alice")
    .replaceAll("Alpha", "Beta")
    .replace("Private", "Other");
  const { dom, w } = setup(url, html, async () => ({ value: layout }));
  const calls = [];
  w.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(
      fixture("alice").replace(
        "</ul>",
        '</ul><a rel="next" href="?tab=repositories&page=2">Next</a>',
      ),
      { headers: { "content-type": "text/html" } },
    );
  };
  try {
    await delay(1100);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://github.com/alice?tab=repositories");
    assert.equal(calls[0].options.credentials, "same-origin");
    assert.equal(calls[0].options.redirect, "error");
    assert.ok(
      w.document.querySelector(".rc-tree").textContent.includes("Alpha"),
    );
    assert.ok(
      w.document.querySelector(".rc-tree").textContent.includes("Beta"),
    );
  } finally {
    dom.window.close();
  }
});
