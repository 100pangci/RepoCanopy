import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  reactRepoRecord,
  reactState,
  serializedLines,
} from "../src/react-embedded.ts";

test("React state reads repo visibility and branch without other fields", () => {
  const privateState =
    'prefix repo:$R[712]={ownerAvatarUrl:"x",ownerId:1,isPrivate:!0,' +
    'defaultBranch:"main",visibilityLabel:"Private"},next';
  assert.deepEqual(reactRepoRecord(privateState), {
    id: null,
    branch: "main",
    private: true,
  });
  const blobState =
    'repo:$R[9]={id:42,defaultBranch:"trunk",public:!1,private:!0},' +
    'currentUser:$R[1]={login:"x"},uploadToken:"secret"';
  assert.deepEqual(reactRepoRecord(blobState), {
    id: "42",
    branch: "trunk",
    private: true,
  });
  const publicState =
    'repo:$R[1]={id:7,defaultBranch:"main",isPrivate:!1},other';
  assert.equal(reactRepoRecord(publicState).private, false);
  assert.throws(() => reactRepoRecord("no state"));
});

test("React state is limited to inline scripts that carry code-view data", () => {
  const dom = new JSDOM(
    '<script src="/bundle.js"></script>' +
      "<script>const unrelated = 1;</script>" +
      '<script>repo:$R[1]={id:7,defaultBranch:"main",isPrivate:!1}</script>',
  );
  assert.equal(
    reactState(dom.window.document),
    'repo:$R[1]={id:7,defaultBranch:"main",isPrivate:!1}',
  );
  assert.throws(() => reactState(new JSDOM("<p>none</p>").window.document));
});

test("rawLines literals preserve newlines, escapes and reject truncation", () => {
  const state =
    'blob:$R[3]={rawLines:$R[4]=["{","  \\"version\\": 1","}"]' +
    ",colorizedLines:null,truncated:!1}";
  assert.deepEqual(serializedLines(state, "rawLines"), [
    "{",
    '  "version": 1',
    "}",
  ]);
  assert.equal(
    serializedLines('rawLines:$R[1]=["partial"],truncated:!0', "rawLines"),
    null,
  );
  assert.equal(serializedLines("rawLines:[]", "rawLines"), null);
});
