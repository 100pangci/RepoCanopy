import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  rmSync,
  utimesSync,
} from "node:fs";
import { resolve } from "node:path";

function files(root, prefix = "") {
  return readdirSync(resolve(root, prefix), { withFileTypes: true })
    .flatMap((entry) => {
      const name = prefix + entry.name;
      return entry.isDirectory() ? files(root, name + "/") : [name];
    })
    .sort();
}

rmSync("artifacts", { recursive: true, force: true });
mkdirSync("artifacts", { recursive: true });
const epoch = new Date("2000-01-01T00:00:00Z");
for (const b of ["chromium", "firefox"]) {
  const output = resolve("artifacts/RepoCanopy-" + b + ".zip");
  const cwd = "dist/" + b;
  const paths = files(cwd);
  for (const path of paths) {
    const file = resolve(cwd, path);
    chmodSync(file, 0o644);
    utimesSync(file, epoch, epoch);
  }
  execFileSync("zip", ["-X", "-q", output, "-@"], {
    cwd,
    input: paths.join("\n") + "\n",
    env: { ...process.env, TZ: "UTC" },
  });
}

copyFileSync("dist/RepoCanopy.user.js", "artifacts/RepoCanopy.user.js");
