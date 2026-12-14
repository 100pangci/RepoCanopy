import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { assets, latest, version } from "./version.mjs";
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
  assert.equal(m.version, version);
  assert.ok(!("version" in load("manifests/" + b + ".json")));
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

for (const [field, value] of [
  ["version", version],
  ["updateURL", latest + assets[0]],
  ["downloadURL", latest + assets[0]],
]) {
  const values = [
    ...userscript.matchAll(new RegExp("^// @" + field + " (.+)$", "gm")),
  ];
  assert.deepEqual(
    values.map((match) => match[1]),
    [value],
  );
}
assert.deepEqual(readdirSync("artifacts").sort(), [...assets].sort());
assert.equal(readFileSync("artifacts/" + assets[0], "utf8"), userscript);
for (const b of ["chromium", "firefox"]) {
  const file = "artifacts/RepoCanopy-" + b + ".zip";
  execFileSync("unzip", ["-tq", file]);
  const list = execFileSync("unzip", ["-Z1", file], { encoding: "utf8" })
    .trim()
    .split("\n");
  for (const required of [
    "manifest.json",
    "content.js",
    "background.js",
    "content.css",
    "LICENSE",
    "_locales/en/messages.json",
    "_locales/zh_CN/messages.json",
    "_locales/zh_TW/messages.json",
    "_locales/ja/messages.json",
  ]) {
    assert.ok(list.includes(required));
    assert.deepEqual(
      execFileSync("unzip", ["-p", file, required]),
      readFileSync("dist/" + b + "/" + required),
    );
  }
  assert.ok(
    list.every(
      (name) => !name.startsWith("/") && !name.split("/").includes(".."),
    ),
  );
}
for (const readme of ["README.md", "README.zh-CN.md"])
  for (const asset of assets)
    assert.ok(readFileSync(readme, "utf8").includes(latest + asset));
console.log("Version, installation URLs and all three release assets verified");
