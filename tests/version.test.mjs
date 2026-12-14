import { test } from "node:test";
import assert from "node:assert/strict";
import { tag, version, verifyTag } from "../scripts/version.mjs";

test("release tag must match package.json exactly", () => {
  assert.equal(tag, "v" + version);
  verifyTag(tag);
  for (const invalid of [version, tag + "-rc.1", "v999.0.0", "", undefined])
    assert.throws(() => verifyTag(invalid));
});
