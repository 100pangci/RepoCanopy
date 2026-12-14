// Bounded deterministic protocol/merge workload, not a browser frame-time claim.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { validated, publicExport, LIMIT } from "../src/protocol.ts";
import { mergePrivateLayout } from "../src/private-layout.ts";
const base = validated({
  version: 1,
  folders: Array.from({ length: 500 }, (_, i) => ({
    id: "f" + i,
    name: "Folder " + i,
    children: [],
    repositories: Array.from({ length: 15 }, (_, j) => "repo" + (i * 15 + j)),
  })),
});
const local = validated(base);
const remote = validated(base);
local.folders[50].name = "Local rename";
remote.folders[400].name = "Remote rename";
const known = new Set(base.folders.flatMap((f) => f.repositories));
const policies = base.folders.map((f) => ({ id: f.id, visibility: "public" }));
const samples = [];
for (let i = 0; i < 12; i++) {
  const start = performance.now();
  const result = mergePrivateLayout(remote, {
    version: 1,
    base,
    layout: local,
    visibility: [],
  });
  assert.equal(result.conflict, false);
  assert.equal(result.layout.folders[50].name, "Local rename");
  assert.equal(result.layout.folders[400].name, "Remote rename");
  assert.equal(
    publicExport(result.layout, known, policies).folders.length,
    500,
  );
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
assert.ok(samples.at(-1) < 5000, "bounded workload exceeded 5 seconds");
console.log(
  JSON.stringify({
    folders: 500,
    references: 7500,
    bytes: Buffer.byteLength(JSON.stringify(base)),
    limit: LIMIT.bytes,
    iterations: samples.length,
    medianMs: +samples[6].toFixed(2),
    maxMs: +samples.at(-1).toFixed(2),
  }),
);
