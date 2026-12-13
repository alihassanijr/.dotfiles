// Offline tests of save_memory. Real file operations stay under a temporary fixture root.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { MemoryApprovals, type Policy } from "../extensions/memory/approval.ts";
import { EmptyIndex, type MemoryRequest, saveMemory } from "../extensions/memory/save.ts";
import { pathName } from "../extensions/memory/storage.ts";

const Note: MemoryRequest = {
  scope: "PROJECT", slug: "tool-manual", title: "Tool manual", kind: "reference",
  description: "Reference: pinned version", body: "Consult docs/manual.md.",
};

function fixture(context: TestContext) {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "pi-memory-save-")));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectRoot = join(root, "memory-projects");
  const pathDir = join(root, "memory-paths", pathName(root));
  const globalRoot = join(root, "memory");
  fs.mkdirSync(join(globalRoot, "public"), { recursive: true });
  const project = join(projectRoot, "first");
  const index = join(project, "MEMORY.md");
  const note = join(project, "memory", "tool-manual.md");
  const policy: Policy = { mode: "manual", checkPermission: () => ({ state: "allow" }) };
  const access: Parameters<typeof saveMemory>[1] = {
    cwd: root, agentDir: root, projects: ["first"], layers: ["public"],
    approvals: new MemoryApprovals(), policy: () => policy,
    confirm: async () => "once", queue: async (_file, action) => action(),
  };
  return { access, policy, project, projectRoot, pathDir, globalRoot, index, note };
}

test("new project gets both files, a single confirmation and a scoped receipt", async (context) => {
  const { access, note, index, pathDir } = fixture(context);
  let approvals = 0;
  let previewText = "";
  access.confirm = async (preview) => {
    approvals++;
    assert.match(preview.question, /PROJECT/);
    assert.equal(preview.note.file, note);
    assert.equal(preview.index.file, index);
    assert.equal(preview.note.before, undefined);
    assert.ok(preview.index.after.includes(Note.title));
    previewText = preview.note.after;
    return "once";
  };
  const receipt = await saveMemory(Note, access);
  assert.equal(receipt, `PROJECT: ${note}\nIndex: ${index}`);
  assert.equal(previewText, fs.readFileSync(note, "utf8"));
  assert.match(previewText, /metadata:\n  type: reference/);
  assert.match(fs.readFileSync(index, "utf8"), /# Context-dependent\n- \[Tool manual\]/);
  assert.equal(await saveMemory(Note, access), receipt);
  assert.equal(approvals, 1);
  assert.equal(fs.existsSync(pathDir), false);
});

test("reject ambiguous, inactive, mixed or traversing targets without PATH fallback", async (ctx) => {
  const { access, projectRoot, pathDir } = fixture(ctx);
  access.projects = ["first", "second"];
  await assert.rejects(saveMemory(Note, access), /active project/);
  await assert.rejects(saveMemory({ ...Note, project: "other" }, access), /active project/);
  await assert.rejects(saveMemory({ ...Note, scope: "PATH", project: "first" }, access));
  await assert.rejects(saveMemory({ ...Note, project: "first", slug: "../outside" }, access), /kebab/);
  assert.equal(fs.existsSync(pathDir), false);
  await saveMemory({ ...Note, project: "first" }, access);
  assert.equal(fs.existsSync(join(projectRoot, "second")), false);
});

test("declining either shared scope writes nothing; PATH uses only its own root", async (ctx) => {
  const { access, project, globalRoot, pathDir, policy } = fixture(ctx);
  access.confirm = async () => "no";
  await assert.rejects(saveMemory(Note, access), /not approved/);
  const shared = { ...Note, scope: "GLOBAL" as const, layer: "public" };
  await assert.rejects(saveMemory(shared, access), /not approved/);
  assert.equal(fs.existsSync(project), false);
  assert.equal(fs.existsSync(join(globalRoot, "public", "MEMORY.md")), false);
  policy.mode = "auto-run";
  await saveMemory({ ...Note, scope: "PATH" }, access);
  assert.ok(fs.existsSync(join(pathDir, "MEMORY.md")));
});

test("update preserves preamble, other entries and original section", async (ctx) => {
  const { access, project, index } = fixture(ctx);
  fs.mkdirSync(project, { recursive: true });
  const other = "- [Other](memory/other.md) leave alone";
  fs.writeFileSync(index, `Preamble\n${EmptyIndex}${other}\n`);
  await saveMemory({ ...Note, alwaysRead: true }, access);
  const update = { ...Note, title: "Updated", body: "Updated content." };
  await assert.rejects(saveMemory(update, access), /replace: true/);
  access.confirm = async (preview) => {
    assert.ok(preview.note.before?.includes(Note.body));
    assert.ok(preview.note.after.includes(update.body));
    assert.ok(preview.index.before?.includes(Note.title));
    assert.ok(preview.index.after.includes(update.title));
    assert.ok(!preview.index.before?.includes(other));
    assert.ok(!preview.note.after.includes(index));
    return "once";
  };
  await saveMemory({ ...update, replace: true }, access);
  const result = fs.readFileSync(index, "utf8");
  assert.ok(result.startsWith("Preamble\n# ALWAYS READ\n- [Updated]"));
  assert.equal(result.split("tool-manual.md").length, 2);
  assert.ok(result.includes(other));
});

test("denied index or missing engine fails before creating either file", async (ctx) => {
  const { access, policy, index, project } = fixture(ctx);
  policy.checkPermission = (surface, file) => ({
    state: surface === "write" && file === index ? "deny" : "allow",
  });
  await assert.rejects(saveMemory(Note, access), /denied/);
  access.policy = () => { throw new Error("engine unavailable"); };
  await assert.rejects(saveMemory(Note, access), /engine unavailable/);
  assert.equal(fs.existsSync(project), false);
});

test("a concurrent index change invalidates review and does not grant the session", async (ctx) => {
  const { access, index, project, note } = fixture(ctx);
  fs.mkdirSync(project, { recursive: true });
  access.confirm = async () => {
    fs.writeFileSync(index, EmptyIndex);
    return "session";
  };
  await assert.rejects(saveMemory(Note, access), /changed during review/);
  assert.equal(fs.existsSync(note), false);
  access.confirm = async () => "no";
  await assert.rejects(saveMemory(Note, access), /not approved/);
});

test("a permission revoked during review blocks the save", async (ctx) => {
  const { access, policy, project } = fixture(ctx);
  const outside = join(access.agentDir, "checkout");
  fs.mkdirSync(outside);
  access.cwd = outside;
  access.confirm = async () => {
    policy.checkPermission = (surface) => ({
      state: surface === "external_directory_write" ? "deny" : "allow",
    });
    return "once";
  };
  await assert.rejects(saveMemory(Note, access), /denied/);
  assert.equal(fs.existsSync(project), false);
});

test("a concurrent writer's lock is never taken over", async (ctx) => {
  const { access, project, note } = fixture(ctx);
  fs.mkdirSync(project, { recursive: true });
  const lock = join(project, ".save_memory.lock");
  fs.writeFileSync(lock, "held");
  await assert.rejects(saveMemory(Note, access), /EEXIST/);
  assert.equal(fs.readFileSync(lock, "utf8"), "held");
  assert.equal(fs.existsSync(note), false);
});

test("block hard links and directory swaps during review", async (ctx) => {
  const { access, project, note, index } = fixture(ctx);
  fs.mkdirSync(dirname(note), { recursive: true });
  fs.writeFileSync(index, EmptyIndex);
  fs.linkSync(index, note);
  await assert.rejects(saveMemory(Note, access), /Unsafe memory file/);
  fs.unlinkSync(note);
  access.confirm = async () => {
    fs.renameSync(project, `${project}-moved`);
    fs.symlinkSync(`${project}-moved`, project, "dir");
    return "once";
  };
  await assert.rejects(saveMemory(Note, access), /Unexpected memory directory/);
  assert.equal(fs.readFileSync(index, "utf8"), EmptyIndex);
});

function trackedProject(context: TestContext, name = "first") {
  const repo = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "pi-project-")));
  context.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const root = join(repo, "memory-projects", name);
  fs.mkdirSync(root, { recursive: true });
  return root;
}

test("a direct project link saves and verifies at the reviewed checkout", async (ctx) => {
  const { access, projectRoot, project, note, index, policy } = fixture(ctx);
  const tracked = trackedProject(ctx);
  const trackedNote = join(tracked, "memory", "tool-manual.md");
  const trackedIndex = join(tracked, "MEMORY.md");
  fs.mkdirSync(projectRoot);
  fs.symlinkSync(tracked, project, "dir");
  access.cwd = tracked;
  access.confirm = async (preview) => {
    assert.equal(preview.note.file, trackedNote);
    assert.equal(preview.index.file, trackedIndex);
    return "once";
  };
  for (const denied of [index, trackedIndex]) {
    policy.checkPermission = (surface, file) => ({
      state: surface === "write" && file === denied ? "deny" : "allow",
    });
    await assert.rejects(saveMemory(Note, access), /denied/);
    assert.equal(fs.existsSync(note), false);
  }
  policy.checkPermission = () => ({ state: "allow" });
  const receipt = await saveMemory(Note, access);
  assert.equal(receipt, `PROJECT: ${trackedNote}\nIndex: ${trackedIndex}`);
  assert.equal(fs.realpathSync(note), trackedNote);
  assert.equal(fs.realpathSync(index), trackedIndex);
  assert.ok(fs.lstatSync(project).isSymbolicLink());
});

test("a redirected project cannot inherit an outstanding approval", async (ctx) => {
  const { access, projectRoot, project } = fixture(ctx);
  const original = trackedProject(ctx);
  const replacement = trackedProject(ctx);
  fs.mkdirSync(projectRoot);
  fs.symlinkSync(original, project, "dir");
  access.confirm = async () => {
    fs.unlinkSync(project);
    fs.symlinkSync(replacement, project, "dir");
    return "session";
  };
  await assert.rejects(saveMemory(Note, access), /changed during review/);
  access.confirm = async () => "no";
  await assert.rejects(saveMemory(Note, access), /not approved/);
  assert.deepEqual(fs.readdirSync(original), []);
  assert.deepEqual(fs.readdirSync(replacement), []);
});

test("project links cannot change names, redirect notes or relax PATH rules", async (ctx) => {
  const { access, projectRoot, project, pathDir } = fixture(ctx);
  const tracked = trackedProject(ctx);
  const other = trackedProject(ctx, "second");
  fs.mkdirSync(projectRoot);
  fs.symlinkSync(other, project, "dir");
  await assert.rejects(saveMemory(Note, access), /Unexpected memory directory/);
  fs.unlinkSync(project);
  fs.symlinkSync(tracked, project, "dir");
  fs.symlinkSync(other, join(tracked, "memory"), "dir");
  await assert.rejects(saveMemory(Note, access), /Unexpected memory directory/);
  fs.mkdirSync(dirname(pathDir));
  fs.symlinkSync(other, pathDir, "dir");
  await assert.rejects(saveMemory({ ...Note, scope: "PATH" }, access), /Unexpected memory directory/);
  assert.deepEqual(fs.readdirSync(other), []);
});

test("a linked GLOBAL layer is independent of the same-named project", async (ctx) => {
  const { access, globalRoot, project } = fixture(ctx);
  const source = join(access.agentDir, "checkout", "memory");
  fs.mkdirSync(source, { recursive: true });
  fs.symlinkSync(source, join(globalRoot, "first"), "dir");
  access.layers = ["public", "first"];
  const receipt = await saveMemory({ ...Note, scope: "GLOBAL", layer: "first" }, access);
  const note = join(source, "memory", "tool-manual.md");
  assert.equal(receipt, `GLOBAL: ${note}\nIndex: ${join(source, "MEMORY.md")}`);
  assert.equal(fs.existsSync(project), false);
  assert.equal(fs.existsSync(join(globalRoot, "public", "MEMORY.md")), false);
});

test("legacy matching GLOBAL links work but always need fresh consent", async (ctx) => {
  const { access, globalRoot, project, index, note } = fixture(ctx);
  fs.mkdirSync(dirname(note), { recursive: true });
  fs.writeFileSync(index, EmptyIndex);
  const layer = join(globalRoot, "public");
  fs.symlinkSync(index, join(layer, "MEMORY.md"));
  fs.symlinkSync(join(project, "memory"), join(layer, "memory"), "dir");
  const global = { ...Note, scope: "GLOBAL" as const, layer: "public" };
  access.confirm = async (preview) => {
    assert.equal(preview.allowSession, false);
    return "session";
  };
  await assert.rejects(saveMemory(global, access), /not approved/);
  access.confirm = async () => "once";
  await saveMemory(global, access);
  assert.ok(fs.readFileSync(note, "utf8").includes(Note.body));
  assert.ok(fs.lstatSync(join(layer, "MEMORY.md")).isSymbolicLink());
});

test("session consent never covers an existing ALWAYS READ update", async (ctx) => {
  const { access, policy } = fixture(ctx);
  policy.mode = "auto-run";
  access.confirm = async () => "session";
  await saveMemory(Note, access);
  access.confirm = async () => "no";
  await saveMemory({ ...Note, slug: "ordinary" }, access);
  await assert.rejects(saveMemory({ ...Note, alwaysRead: true, slug: "rule" }, access));
  access.confirm = async () => "once";
  await saveMemory({ ...Note, alwaysRead: true, slug: "rule" }, access);
  access.confirm = async () => "no";
  const update = { ...Note, slug: "rule", replace: true, body: "Changed rule" };
  await assert.rejects(saveMemory(update, access), /not approved/);
  await assert.rejects(saveMemory({ ...update, alwaysRead: false }, access), /section/);
});
