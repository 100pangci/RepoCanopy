import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
rmSync("artifacts", { recursive: true, force: true });
mkdirSync("artifacts", { recursive: true });
for (const b of ["chromium", "firefox"]) {
  const output = resolve("artifacts/RepoCanopy-" + b + ".zip");
  rmSync(output, { force: true });
  execFileSync("zip", ["-q", "-r", output, "."], { cwd: "dist/" + b });
}

copyFileSync("dist/RepoCanopy.user.js", "artifacts/RepoCanopy.user.js");
