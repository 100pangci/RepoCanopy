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
  if (!w.AbortSignal.any) w.AbortSignal.any = (...signals) => signals[0];
  if (!w.AbortSignal.timeout)
    w.AbortSignal.timeout = () => new w.AbortController().signal;
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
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
    await delay(300);
    const d = w.document;
    assert.equal(d.querySelectorAll(".rc-root").length, 1);
    assert.equal(
      d.querySelector(".rc-folder-name").textContent,
      "<img src=x onerror=alert(1)>",
    );
    assert.equal(d.querySelector(".rc-folder-head .rc-count").textContent, "2");
    assert.equal(d.querySelector(".rc-root img"), null);
    assert.equal(d.querySelector(".rc-root").dataset.grouped, "true");
    const click = (label) => {
      const element = [...d.querySelectorAll("button")].find(
        (b) => b.textContent === label,
      );
      assert.ok(element, "missing control: " + label);
      element.click();
    };
    click("Edit folders");
    await delay(30);
    assert.equal(d.querySelector(".rc-root").dataset.editing, "true");
    click("New folder");
    await delay(10);
    const input = d.querySelector(".rc-dialog input");
    assert.ok(input);
    input.value = "My folder";
    click("Create folder");
    await delay(30);
    assert.ok(d.querySelector(".rc-tree").textContent.includes("My folder"));
    click("Advanced settings");
    await delay(10);
    const output = JSON.parse(d.querySelector(".rc-json").value);
    assert.ok(output.folders.some((folder) => folder.name === "My folder"));
    click("Close");
    await delay(10);
    assert.ok(db.has("layout:v1:viewer:user:alice"));
    click("Original List");
    await delay(30);
    assert.equal(d.querySelector(".rc-root").dataset.grouped, "false");
    const nativeList = d.querySelector("#user-repositories-list");
    assert.equal(nativeList.querySelectorAll("li").length, 2);
    assert.ok(!nativeList.classList.contains("rc-native-hidden"));
    assert.equal(d.querySelectorAll(".rc-tree-host li").length, 0);
    click("My local layout");
    await delay(30);
    assert.equal(d.querySelector(".rc-root").dataset.grouped, "true");
    assert.ok(nativeList.classList.contains("rc-native-hidden"));
    assert.ok(d.querySelector(".rc-tree").textContent.includes("My folder"));
    click("Original List");
    await delay(30);
    assert.equal(nativeList.querySelectorAll("li").length, 2);
    w.history.pushState({}, "", "/orgs/acme/repositories");
    d.body.replaceChildren();
    const parsed = new w.DOMParser().parseFromString(
      fixture("acme", true),
      "text/html",
    );
    d.body.append(parsed.querySelector("main"));
    await delay(450);
    assert.equal(d.querySelectorAll(".rc-root").length, 1);
    assert.equal(d.querySelector(".rc-root").dataset.grouped, "true");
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
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://github.com/alice?tab=repositories");
    assert.equal(calls[0].options.credentials, "same-origin");
    assert.equal(calls[0].options.redirect, "error");
    assert.equal(
      calls[1].url,
      "https://github.com/alice?tab=repositories&page=2",
    );
    assert.equal(calls[1].options.credentials, "same-origin");
    assert.ok(
      w.document.querySelector(".rc-tree").textContent.includes("Alpha"),
    );
    assert.ok(
      w.document.querySelector(".rc-tree").textContent.includes("Beta"),
    );
    const local = [...w.document.querySelectorAll("button")].find(
      (button) => button.textContent === "My local layout",
    );
    assert.ok(local);
    local.click();
    await delay(700);
    assert.equal(calls.length, 2, "mode switches must not re-fetch pages");
  } finally {
    dom.window.close();
  }
});
test("expand all and collapse all update details in place", async () => {
  const layout = {
    version: 1,
    folders: [
      { id: "a", name: "Folder A", repositories: ["Alpha"], children: [] },
      { id: "b", name: "Folder B", repositories: [], children: [] },
    ],
  };
  const { dom, w } = setup(
    "https://github.com/alice?tab=repositories",
    fixture("alice"),
    async () => ({ value: layout }),
  );
  try {
    await delay(300);
    const d = w.document;
    const tree = d.querySelector(".rc-tree");
    const row = d.querySelector('.rc-repo-item[data-rc-repo="Alpha"]');
    assert.ok(tree && row);
    const press = (label) => {
      const element = [...d.querySelectorAll("button")].find(
        (button) => button.textContent === label,
      );
      assert.ok(element, "missing control: " + label);
      element.click();
    };
    press("Collapse all");
    await delay(80);
    assert.equal(d.querySelector(".rc-tree"), tree);
    assert.equal(d.querySelector('.rc-repo-item[data-rc-repo="Alpha"]'), row);
    assert.ok(
      [...d.querySelectorAll("details.rc-folder")].every(
        (details) => !details.open,
      ),
    );
    press("Expand all");
    await delay(120);
    assert.equal(d.querySelector(".rc-tree"), tree);
    assert.equal(d.querySelector('.rc-repo-item[data-rc-repo="Alpha"]'), row);
    assert.ok(
      [...d.querySelectorAll("details.rc-folder")].every(
        (details) => details.open,
      ),
    );
  } finally {
    dom.window.close();
  }
});
