// Offline tests of save_memory. Only the fixture implements file tools, under a temporary root.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { EmptyIndex, type MemoryRequest, saveMemory } from "../extensions/memory/save.ts";

const Note: MemoryRequest = {
  scope: "PROJECT", slug: "tool-manual", title: "Tool manual", kind: "reference",
  description: "Reference: pinned version", body: "Consult docs/manual.md.",
};

function fixture(context: TestContext) {
  const root = fs.mkdtempSync(join(tmpdir(), "pi-memory-save-"));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectRoot = join(root, "projects");
  const project = join(projectRoot, "first");
  const index = join(project, "MEMORY.md");
  const note = join(project, "memory", "tool-manual.md");
  const access: Parameters<typeof saveMemory>[1] = {
    projectRoot, projects: ["first"], pathDir: join(root, "path"),
    globalRoot: join(root, "layers"), layers: ["public"],
    confirm: async () => true,
    invoke: async (tool, args) => {
      const file = String(args.path);
      if (tool === "read") return fs.readFileSync(file, "utf8");
      if (tool === "write") {
        fs.mkdirSync(dirname(file), { recursive: true });
        fs.writeFileSync(file, String(args.content));
      } else {
        const [edit] = args.edits as { oldText: string; newText: string }[];
        const before = fs.readFileSync(file, "utf8");
        assert.ok(before.includes(edit.oldText));
        fs.writeFileSync(file, before.replace(edit.oldText, () => edit.newText));
      }
      return "";
    },
  };
  return { access, project, index, note };
}

test("new project gets both files, a single confirmation and a scoped receipt", async (context) => {
  const { access, note, index } = fixture(context);
  let approvals = 0;
  access.confirm = async (title, preview) => {
    approvals++;
    return title.includes("PROJECT") && preview.includes(note) && preview.includes(Note.body);
  };
  const receipt = await saveMemory(Note, access);
  assert.equal(receipt, `PROJECT: ${note}\nIndex: ${index}`);
  assert.match(fs.readFileSync(note, "utf8"), /metadata:\n  type: reference/);
  assert.match(fs.readFileSync(index, "utf8"), /# Context-dependent\n- \[Tool manual\]/);
  assert.equal(await saveMemory(Note, access), receipt);
  assert.equal(approvals, 1);
  assert.equal(fs.existsSync(access.pathDir), false);
});

test("reject ambiguous, inactive, mixed or traversing targets without PATH fallback", async (ctx) => {
  const { access } = fixture(ctx);
  access.projects = ["first", "second"];
  await assert.rejects(saveMemory(Note, access), /active project/);
  await assert.rejects(saveMemory({ ...Note, project: "other" }, access), /active project/);
  await assert.rejects(saveMemory({ ...Note, scope: "PATH", project: "first" }, access));
  await assert.rejects(saveMemory({ ...Note, slug: "../outside" }, access), /kebab/);
  assert.equal(fs.existsSync(access.pathDir), false);
  await saveMemory({ ...Note, project: "first" }, access);
  assert.equal(fs.existsSync(join(access.projectRoot, "second")), false);
});

test("declining either shared scope writes nothing; PATH uses only its own root", async (ctx) => {
  const { access, project } = fixture(ctx);
  access.confirm = async () => false;
  await assert.rejects(saveMemory(Note, access), /not approved/);
  const shared = { ...Note, scope: "GLOBAL" as const, layer: "public" };
  await assert.rejects(saveMemory(shared, access), /not approved/);
  assert.equal(fs.existsSync(project), false);
  assert.equal(fs.existsSync(access.globalRoot), false);
  await saveMemory({ ...Note, scope: "PATH" }, access);
  assert.ok(fs.existsSync(join(access.pathDir, "MEMORY.md")));
});

test("update preserves preamble, other entries and original section", async (ctx) => {
  const { access, project, index } = fixture(ctx);
  fs.mkdirSync(project, { recursive: true });
  const other = "- [Other](memory/other.md) leave alone";
  fs.writeFileSync(index, `Preamble\n${EmptyIndex}${other}\n`);
  await saveMemory({ ...Note, alwaysRead: true }, access);
  const update = { ...Note, title: "Updated", body: "Updated content." };
  await assert.rejects(saveMemory(update, access), /replace: true/);
  await saveMemory({ ...update, replace: true }, access);
  const result = fs.readFileSync(index, "utf8");
  assert.ok(result.startsWith("Preamble\n# ALWAYS READ\n- [Updated]"));
  assert.equal(result.split("tool-manual.md").length, 2);
  assert.ok(result.includes(other));
});

test("denied index step reports a partial save; retry repairs it", async (ctx) => {
  const { access, index, note } = fixture(ctx);
  const invoke = access.invoke;
  access.invoke = async (tool, args) => {
    if (tool === "write" && args.path === index) throw new Error("denied");
    return invoke(tool, args);
  };
  await assert.rejects(saveMemory(Note, access), /Incomplete save: Note verified.*denied/);
  assert.ok(fs.existsSync(note));
  access.invoke = invoke;
  await saveMemory(Note, access);
  assert.ok(fs.readFileSync(index, "utf8").includes("memory/tool-manual.md"));
});

test("a tool claiming success without writing the index fails verification", async (ctx) => {
  const { access, index } = fixture(ctx);
  const invoke = access.invoke;
  access.invoke = async (tool, args) => args.path === index ? "" : invoke(tool, args);
  await assert.rejects(saveMemory(Note, access), /Index verification failed/);
});
