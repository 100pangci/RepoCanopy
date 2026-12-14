import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import vm from "node:vm";

const code = readFileSync("artifacts/RepoCanopy.user.js", "utf8");
const html =
  '<meta name="user-login" content="alice"><main><div id="user-repositories-list"><ul><li><h3><a itemprop="name codeRepository" href="/alice/Alpha">Alpha</a></h3><span class="Label">Public</span></li></ul></div></main>';
const dom = new JSDOM(html, {
  url: "https://github.com/alice?tab=repositories",
  runScripts: "outside-only",
});
const w = dom.window;
const db = new Map();
Object.assign(w, {
  TextEncoder,
  TextDecoder,
  Response,
  AbortSignal,
  AbortController,
  structuredClone,
  GM_getValue: (key) => db.get(key),
  GM_setValue: (key, value) => db.set(key, value),
  GM_deleteValue: (key) => db.delete(key),
  fetch: async (url, options) => {
    assert.equal(
      url,
      "https://api.github.com/repos/alice/alice/contents/.github/repository-folders.json",
    );
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    return new Response(
      JSON.stringify({
        version: 1,
        folders: [{ id: "apps", name: "Apps", repositories: ["Alpha"] }],
      }),
    );
  },
});
try {
  vm.runInContext(code, dom.getInternalVMContext());
  for (let i = 0; i < 50; i++) {
    if (w.document.querySelector(".rc-root")?.dataset.grouped === "true")
      break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(w.document.querySelector(".rc-root").dataset.grouped, "true");
  assert.ok(w.document.querySelector(".rc-tree").textContent.includes("Alpha"));
  assert.ok([...db.keys()].some((key) => key.startsWith("remote:v1:")));
  const select = w.document.querySelector(".rc-toolbar select");
  select.value = "original";
  select.dispatchEvent(new w.Event("change"));
  assert.equal(w.document.querySelector(".rc-root").dataset.grouped, "false");
  console.log("Built Userscript smoke passed with simulated GM storage");
} finally {
  w.close();
}
