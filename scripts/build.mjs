import { resolve } from "node:path";
import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
for (const browser of ["chromium", "firefox"]) {
  const out = "dist/" + browser;
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await build({
    entryPoints: ["src/background.ts", "src/content.ts"],
    bundle: true,
    outdir: out,
    format: "iife",
    target: browser === "chromium" ? "chrome120" : "firefox128",
    legalComments: "inline",
    banner: { js: "// SPDX-License-Identifier: MPL-2.0" },
  });
  await cp("manifests/" + browser + ".json", out + "/manifest.json");
  await cp("src/content.css", out + "/content.css");
  await cp("_locales", out + "/_locales", { recursive: true });
  await cp("LICENSE", out + "/LICENSE");
}

const metadata = [
  "// ==UserScript==",
  "// @name RepoCanopy",
  "// @namespace https://github.com/100pangci/RepoCanopy",
  "// @version 0.1.0",
  "// @description Organize GitHub repositories with an open folder protocol.",
  "// @license MPL-2.0",
  "// @match https://github.com/*",
  "// @grant GM_getValue",
  "// @grant GM_setValue",
  "// @grant GM_deleteValue",
  "// @run-at document-idle",
  "// @noframes",
  "// @updateURL https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy.user.js",
  "// @downloadURL https://github.com/100pangci/RepoCanopy/releases/latest/download/RepoCanopy.user.js",
  "// ==/UserScript==",
].join("\n");
await build({
  entryPoints: ["src/userscript.ts"],
  bundle: true,
  outfile: "dist/RepoCanopy.user.js",
  format: "iife",
  target: ["chrome120", "firefox128"],
  loader: { ".css": "text" },
  legalComments: "inline",
  banner: { js: metadata },
  plugins: [
    {
      name: "userscript-platform",
      setup(build) {
        build.onResolve({ filter: /^\.\/browser\.ts$/ }, (args) => ({
          path: resolve(args.resolveDir, "userscript-platform.ts"),
        }));
      },
    },
  ],
});
