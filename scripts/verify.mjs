import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
const load = (p) => JSON.parse(readFileSync(p, "utf8"));
const base = load("_locales/en/messages.json");
for (const l of readdirSync("_locales")) {
  const data = load("_locales/" + l + "/messages.json");
  assert.deepEqual(Object.keys(data).sort(), Object.keys(base).sort());
  for (const [k, v] of Object.entries(data)) {
    assert.ok(v.message.trim());
    assert.deepEqual(
      v.message.match(/\$\d+/g)?.sort(),
      base[k].message.match(/\$\d+/g)?.sort(),
    );
  }
}
for (const b of ["chromium", "firefox"]) {
  const dir = "dist/" + b,
    m = load(dir + "/manifest.json");
  assert.equal(m.manifest_version, 3);
  assert.deepEqual(m.permissions, ["storage"]);
  assert.deepEqual(m.host_permissions, ["https://api.github.com/*"]);
  assert.equal(
    b === "chromium" ? m.background.service_worker : m.background.scripts[0],
    "background.js",
  );
  for (const c of m.content_scripts)
    for (const path of [...c.js, ...c.css])
      assert.ok(existsSync(dir + "/" + path));
  for (const path of ["content.js", "background.js"])
    assert.doesNotMatch(
      readFileSync(dir + "/" + path, "utf8"),
      /\beval\s*\(|\bnew Function\s*\(|\.innerHTML\s*=|insertAdjacentHTML\s*\(/,
    );
}
console.log(
  "Manifest, permissions, localization and static security checks passed",
);

const userscript = readFileSync("dist/RepoCanopy.user.js", "utf8");
assert.ok(userscript.startsWith("// ==UserScript=="));
assert.deepEqual(
  [...userscript.matchAll(/^\/\/ @grant (.+)$/gm)].map((m) => m[1]),
  ["GM_getValue", "GM_setValue", "GM_deleteValue"],
);
assert.deepEqual(
  [...userscript.matchAll(/^\/\/ @match (.+)$/gm)].map((m) => m[1]),
  ["https://github.com/*"],
);
assert.doesNotMatch(userscript, /^\/\/ @(require|resource|connect)\s/m);
assert.doesNotMatch(
  userscript,
  /\beval\s*\(|\bnew Function\s*\(|\.innerHTML\s*=|insertAdjacentHTML\s*\(/,
);
