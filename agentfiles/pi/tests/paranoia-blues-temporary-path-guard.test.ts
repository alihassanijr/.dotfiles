// Exercise the same veto as tool_call, without loading Pi or opening any files.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileToolVeto } from "../extensions/paranoia-blues/temporary-path-guard.ts";

const Cwd = "/work/project";

for (const tool of ["read", "edit", "write", "grep", "find", "ls"]) {
  test(`${tool}: no veto for ordinary path spellings`, () => {
    for (const path of [
      "src/kernel.cu",
      "/work/project/src/kernel.cu",
      "my project/kernel.cu",
      "./@types/global.d.ts",
      "node_modules/@types/foo",
      "日本語.txt",
      "report AM",
      "stampPM.png",
    ]) {
      assert.equal(fileToolVeto(tool, { path }, Cwd), undefined, path);
    }
  });

  test(`${tool}: veto leading @, file URLs and ambiguous whitespace`, () => {
    for (const path of [
      "@types/global.d.ts",
      " src/kernel.cu",
      "src/kernel.cu\t",
      "file:///work/project/src/kernel.cu",
      "file:///work/project/my%20file",
    ]) {
      assert.equal(fileToolVeto(tool, { path }, Cwd)?.block, true, JSON.stringify(path));
    }
    for (const space of ["\u00a0", "\u2000", "\u2005", "\u200a", "\u202f", "\u205f", "\u3000"]) {
      const path = `my${space}project/kernel.cu`;
      const codePoint = `U+${space.charCodeAt(0).toString(16)}`;
      assert.equal(fileToolVeto(tool, { path }, Cwd)?.block, true, codePoint);
    }
  });
}

test("only write uses the literal spelling when another lookup spelling is possible", () => {
  for (const path of ["John's kernel.cu", "résumé.md", "shot 10 AM.png", "shot 10 pm.png"]) {
    assert.equal(fileToolVeto("write", { path }, Cwd), undefined, path);
    for (const tool of ["read", "edit", "grep", "find", "ls"]) {
      assert.equal(fileToolVeto(tool, { path }, Cwd)?.block, true, `${tool}: ${path}`);
    }
  }
});

test("only read checks variants introduced by resolving a relative path against cwd", () => {
  const cwd = "/work/John's project";
  const input = { path: "README.md" };
  const veto = fileToolVeto("read", input, cwd);
  assert.equal(veto?.block, true);
  assert.match(veto?.reason ?? "", /expanded path/);
  assert.equal(fileToolVeto("read", { path: "/work/README.md" }, cwd), undefined);
  for (const tool of ["edit", "write", "grep", "find", "ls"]) {
    assert.equal(fileToolVeto(tool, input, cwd), undefined, tool);
  }
});

test("search checks the root, not the pattern or glob, and accepts the default directory", () => {
  const query = { pattern: "John's kernel", glob: "@types/*.ts" };
  assert.equal(fileToolVeto("grep", query, Cwd), undefined);
  assert.equal(fileToolVeto("grep", { ...query, path: "src" }, Cwd), undefined);
  assert.equal(fileToolVeto("find", { pattern: "@types/**" }, Cwd), undefined);
  assert.equal(fileToolVeto("ls", {}, Cwd), undefined);
});

test("the file-tool veto leaves Bash and MCP calls alone", () => {
  assert.equal(fileToolVeto("bash", { command: "ls @types" }, Cwd), undefined);
  assert.equal(fileToolVeto("mcp__docs__lookup", { path: "@types/foo" }, Cwd), undefined);
});
