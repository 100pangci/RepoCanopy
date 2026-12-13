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
