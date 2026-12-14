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
          remove: async (k) => db.delete(k),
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
    w.dispatchEvent(new w.Event("pagehide"));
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
    w.dispatchEvent(new w.Event("pagehide"));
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
      url.endsWith("page=2")
        ? html
        : fixture("alice").replace(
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
    w.dispatchEvent(new w.Event("pagehide"));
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
    w.dispatchEvent(new w.Event("pagehide"));
    dom.window.close();
  }
});

test("advanced public copy and download share fresh projection; navigation cancels a late copy", async () => {
  const layout = {
    version: 1,
    folders: [
      {
        id: "mixed",
        name: "Projects",
        repositories: ["Alpha", "Private"],
        children: [],
      },
      {
        id: "secret",
        name: "Secret research",
        repositories: ["Private"],
        children: [],
      },
    ],
  };
  const { dom, w, db } = setup(
    "https://github.com/alice?tab=repositories",
    fixture("alice"),
    async () => ({ value: layout }),
  );
  const copies = [],
    downloads = [];
  let delayed;
  const inventory = [
    {
      name: "Alpha",
      private: false,
      visibility: "public",
      owner: { login: "alice" },
    },
  ];
  w.fetch = async (url, opts) => {
    assert.equal(opts.credentials, "omit");
    if (url.includes("/users/alice/repos")) {
      if (delayed)
        return new Promise((resolve) => {
          delayed.resolve = resolve;
        });
      return new Response(JSON.stringify(inventory));
    }
    return new Response(JSON.stringify(layout));
  };
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: async (text) => copies.push(text) },
  });
  let downloaded;
  w.URL.createObjectURL = (blob) => {
    downloaded = blob;
    return "blob:test";
  };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {
    downloads.push(this.download);
  };
  try {
    await delay(350);
    const d = w.document;
    const click = (key) => {
      const el = [...d.querySelectorAll("button")].find(
        (b) => b.textContent === messages[key].message,
      );
      assert.ok(el, key);
      el.click();
    };
    click("editFolders");
    await delay(20);
    const folder = [...d.querySelectorAll(".rc-folder")].find(
      (f) => f.querySelector(".rc-folder-name")?.textContent === "Projects",
    );
    folder.querySelector('[data-rc-action="visibility-public"]').click();
    await delay(20);
    d.querySelector(".rc-dialog .btn-primary").click();
    await delay(20);
    click("advancedSettings");
    await delay(20);
    assert.ok(d.querySelector(".rc-json").value.includes("Private"));
    click("publicExportCopy");
    await delay(60);
    assert.equal(copies.length, 1);
    assert.deepEqual(
      JSON.parse(copies[0]).folders.map((f) => f.repositories),
      [["Alpha"]],
    );
    assert.doesNotMatch(copies[0], /Private|Secret research/);
    click("publicExportDownload");
    await delay(60);
    assert.deepEqual(downloads, ["repository-folders.json"]);
    assert.ok(downloaded);
    delayed = {};
    click("publicExportCopy");
    await delay(20);
    d.querySelector('meta[name="user-login"]').setAttribute(
      "content",
      "different",
    );
    await delay(30);
    assert.equal(d.querySelector(".rc-dialog"), null);
    delayed.resolve(new Response(JSON.stringify(inventory)));
    await delay(150);
    assert.equal(copies.length, 1);
    assert.ok(db.has("layout:v1:viewer:user:alice"));
  } finally {
    w.dispatchEvent(new w.Event("pagehide"));
    dom.window.close();
  }
});

test("native editor delayed mount after route change cannot receive prepared content", async () => {
  const body = JSON.stringify({
    version: 1,
    folders: [{ id: "f", name: "Prepared", repositories: [], children: [] }],
  });
  const url =
    "https://github.com/alice/alice/edit/main/.github/repository-folders.json";
  const { dom, w, db } = setup(
    url,
    '<meta name="user-login" content="alice"><main></main>',
    async () => ({ value: null }),
  );
  db.set("publish:v1:public:alice:user:alice", {
    version: 1,
    identity: "alice",
    target: { owner: "alice", organization: false },
    kind: "public",
    branch: "main",
    base: JSON.stringify({ version: 1, folders: [] }),
    body,
    created: Date.now(),
  });
  try {
    await delay(350);
    assert.ok(w.document.querySelector("[data-repocanopy-publish]"));
    w.history.pushState({}, "", "/alice/other/edit/main/README.md");
    const editor = w.document.createElement("textarea");
    editor.id = "code-editor";
    editor.value = "Unrelated content";
    w.document.querySelector("main").append(editor);
    await delay(650);
    assert.equal(editor.value, "Unrelated content");
    assert.equal(w.document.querySelector("[data-repocanopy-publish]"), null);
  } finally {
    w.dispatchEvent(new w.Event("pagehide"));
    dom.window.close();
  }
});

test("native editor fill verifies current target and does not submit", async () => {
  const base = JSON.stringify({ version: 1, folders: [] });
  const body = JSON.stringify({
    version: 1,
    folders: [
      { id: "f", name: "Prepared", repositories: ["Alpha"], children: [] },
    ],
  });
  const url =
    "https://github.com/alice/alice/edit/main/.github/repository-folders.json";
  const { dom, w, db } = setup(
    url,
    '<meta name="user-login" content="alice"><main><textarea id="code-editor"></textarea><button id="commit">Commit</button></main>',
    async () => ({ value: null }),
  );
  let clicked = false;
  w.document.querySelector("#commit").addEventListener("click", () => {
    clicked = true;
  });
  db.set("publish:v1:public:alice:user:alice", {
    version: 1,
    identity: "alice",
    target: { owner: "alice", organization: false },
    kind: "public",
    branch: "main",
    base,
    body,
    created: Date.now(),
  });
  w.fetch = async (url) => {
    const response = new Response(
      url.startsWith("https://github.com/")
        ? '<meta name="user-login" content="alice"><meta name="octolytics-dimension-repository_nwo" content="alice/alice"><main><textarea name="value"></textarea></main>'
        : url.includes("/contents/")
          ? base
          : url.includes("/users/")
            ? JSON.stringify([
                {
                  name: "Alpha",
                  private: false,
                  visibility: "public",
                  owner: { login: "alice" },
                },
              ])
            : JSON.stringify({
                full_name: "alice/alice",
                private: false,
                visibility: "public",
                default_branch: "main",
              }),
    );
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  try {
    await delay(500);
    assert.deepEqual(
      JSON.parse(w.document.querySelector("#code-editor").value),
      JSON.parse(body),
    );
    assert.equal(clicked, false);
  } finally {
    w.dispatchEvent(new w.Event("pagehide"));
    dom.window.close();
  }
});

test("private lease refresh preserves the tree and draft; revocation closes sensitive dialog", async () => {
  const publicLayout = {
    version: 1,
    folders: [
      { id: "apps", name: "Apps", repositories: ["Alpha"], children: [] },
    ],
  };
  const full = {
    version: 1,
    folders: [
      ...publicLayout.folders,
      {
        id: "sensitive",
        name: "Sensitive workspace",
        repositories: ["Private"],
        children: [],
      },
    ],
  };
  const envelope = {
    version: 1,
    base: publicLayout,
    layout: full,
    visibility: [{ id: "sensitive", visibility: "private" }],
  };
  const html = fixture("alice").replace('content="viewer"', 'content="alice"');
  const { dom, w, db } = setup(
    "https://github.com/alice?tab=repositories",
    html,
    async () => ({ value: publicLayout }),
  );
  let denied = false,
    transient = false,
    probes = 0,
    offset = 0;
  const now = Date.now;
  w.Date.now = () => now() + offset;
  Object.defineProperty(w.document, "visibilityState", {
    value: "visible",
    configurable: true,
  });
  const response = (url, body, status = 200) => {
    const res = new Response(body, { status });
    Object.defineProperty(res, "url", { value: url });
    return res;
  };
  const page = (payload) =>
    `<meta name="user-login" content="alice"><meta name="octolytics-dimension-repository_nwo" content="alice/repocanopy-private"><meta name="octolytics-dimension-repository_public" content="false"><div id="repository-container-header"><span class="Label">Private</span></div><react-app app-name="react-code-view"><script data-target="react-app.embeddedData" type="application/json">${JSON.stringify({ payload })}</script></react-app>`;
  w.fetch = async (url) => {
    if (url.includes("api.github.com"))
      return response(url, JSON.stringify(publicLayout));
    if (url.includes("?tab=repositories")) return response(url, html);
    if (url.endsWith("/repocanopy-private")) {
      probes++;
      if (denied) return response(url, "", 403);
      if (transient) throw Error("temporary network unavailable");
      return response(
        url,
        page({
          repo: { defaultBranch: "main" },
          tree: { items: [{ name: "repository-folders.json" }], totalCount: 1 },
        }),
      );
    }
    return response(
      url,
      page({
        repo: { defaultBranch: "main" },
        refInfo: { name: "main" },
        path: "repository-folders.json",
        blob: { rawLines: [JSON.stringify(envelope)] },
      }),
    );
  };
  const click = (key) => {
    const button = [...w.document.querySelectorAll("button")].find(
      (b) => b.textContent === messages[key].message,
    );
    assert.ok(button, key);
    button.click();
  };
  try {
    await delay(450);
    assert.ok(
      w.document
        .querySelector(".rc-tree")
        .textContent.includes("Sensitive workspace"),
    );
    // A transient failure lasting past expiry must not strand the developer
    // view until the user refocuses the tab: the background retry restores it.
    transient = true;
    offset = 61000;
    await delay(1700);
    assert.ok(
      !w.document
        .querySelector(".rc-tree")
        .textContent.includes("Sensitive workspace"),
    );
    transient = false;
    offset = 73000;
    await delay(1700);
    assert.ok(
      w.document
        .querySelector(".rc-tree")
        .textContent.includes("Sensitive workspace"),
    );
    click("editFolders");
    await delay(200);
    click("newFolder");
    await delay(30);
    w.document.querySelector(".rc-dialog input").value = "Local draft";
    click("createFolder");
    await delay(30);
    const tree = w.document.querySelector(".rc-tree");
    assert.ok(tree.textContent.includes("Local draft"));
    transient = true;
    w.dispatchEvent(new w.Event("focus"));
    await delay(100);
    assert.equal(w.document.querySelector(".rc-tree"), tree);
    transient = false;
    offset = 119000;
    await delay(1700);
    assert.ok(probes >= 3);
    assert.equal(w.document.querySelector(".rc-tree"), tree);
    assert.equal(w.document.querySelector(".rc-root").dataset.editing, "true");
    click("advancedSettings");
    await delay(20);
    assert.ok(
      w.document
        .querySelector(".rc-json")
        .value.includes("Sensitive workspace"),
    );
    denied = true;
    w.dispatchEvent(new w.Event("focus"));
    await delay(200);
    assert.equal(w.document.querySelector(".rc-dialog"), null);
    assert.ok(
      !w.document
        .querySelector(".rc-root")
        .textContent.includes("Sensitive workspace"),
    );
    assert.ok(
      db
        .get("layout:v1:alice:user:alice")
        .fullDraft.layout.folders.some((f) => f.name === "Local draft"),
    );
  } finally {
    w.dispatchEvent(new w.Event("pagehide"));
    dom.window.close();
  }
});

test("remote changes after starting an edit are not silently replaced at publish preview", async () => {
  const base = {
    version: 1,
    folders: [
      { id: "apps", name: "Apps", repositories: ["Alpha"], children: [] },
    ],
  };
  let remote = base;
  const html = fixture("alice").replace('content="viewer"', 'content="alice"');
  const { dom, w, db } = setup(
    "https://github.com/alice?tab=repositories",
    html,
    async () => ({ value: base }),
  );
  const resp = (url, body, status = 200) => {
    const res = new Response(body, { status });
    Object.defineProperty(res, "url", { value: url });
    return res;
  };
  w.fetch = async (url) => {
    if (url.includes("/users/alice/repos"))
      return resp(
        url,
        JSON.stringify([
          {
            name: "Alpha",
            private: false,
            visibility: "public",
            owner: { login: "alice" },
          },
        ]),
      );
    if (url.includes("api.github.com"))
      return resp(url, JSON.stringify(remote));
    if (url.includes("repocanopy-private")) return resp(url, "", 404);
    return resp(url, html);
  };
  const button = (key, within = w.document) =>
    [...within.querySelectorAll("button")].find(
      (b) => b.textContent === messages[key].message,
    );
  try {
    await delay(350);
    button("editFolders").click();
    await delay(200);
    w.document.querySelector('[data-rc-action="rename-folder"]').click();
    await delay(30);
    w.document.querySelector(".rc-dialog input").value = "Local change";
    w.document.querySelector(".rc-dialog .btn-primary").click();
    await delay(40);
    assert.ok(
      w.document.querySelector(".rc-tree").textContent.includes("Local change"),
    );
    remote = {
      ...base,
      folders: [{ ...base.folders[0], name: "Other device change" }],
    };
    button("publishLayout").click();
    await delay(200);
    const conflict = w.document.querySelector(".rc-conflicts");
    assert.ok(conflict);
    assert.match(conflict.textContent, /Local change/);
    assert.match(conflict.textContent, /Other device change/);
    assert.equal(
      w.document.querySelector(".rc-publish-footer .btn-primary").disabled,
      true,
    );
    const choose = conflict.querySelector('input[value="private"]');
    choose.checked = true;
    choose.dispatchEvent(new w.Event("change"));
    assert.match(conflict.querySelector("pre").textContent, /Local change/);
    const conflictDialog = conflict.closest("dialog");
    button("close", conflictDialog).click();
    button("close", w.document.querySelector("dialog")).click();
    button("publishLayout").click();
    await delay(150);
    assert.ok(!w.document.querySelector(".rc-conflicts"));
    assert.equal(
      db.get("layout:v1:alice:user:alice").fullDraft.base.folders[0].name,
      "Other device change",
    );
    assert.equal(
      db.get("layout:v1:alice:user:alice").fullDraft.layout.folders[0].name,
      "Local change",
    );
    assert.ok(![...db.keys()].some((k) => k.startsWith("publish:")));
  } finally {
    w.dispatchEvent(new w.Event("pagehide"));
    dom.window.close();
  }
});
