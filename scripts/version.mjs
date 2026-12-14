import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const project = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
export const version = project.version;
assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
assert.ok(
  version.split(".").every((part) => Number(part) <= 65535),
  "Version exceeds Chromium manifest component limit",
);
assert.notEqual(version, "0.0.0");
export const tag = "v" + version;
export const latest =
  "https://github.com/100pangci/RepoCanopy/releases/latest/download/";
export const assets = [
  "RepoCanopy.user.js",
  "RepoCanopy-chromium.zip",
  "RepoCanopy-firefox.zip",
];

export function verifyTag(value) {
  assert.equal(value, tag, "Release tag must match package.json version");
}

if (process.argv[2] !== undefined) verifyTag(process.argv[2]);
