// Offline fixtures only: neither Pi's real scratch nor any existing temp output is used.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { relocateOutput } from "../extensions/scratch/output.ts";
import { isScratchFile, workspaceScratch } from "../shared/scratch.ts";

const Session = "original";

function fixture(context: TestContext) {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "scratch-test-")));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agent = join(root, "agent");
  const cwd = join(root, "a-b");
  const other = join(root, "a", "b");
  for (const dir of [agent, cwd, other]) fs.mkdirSync(dir, { recursive: true });
  const scratch = workspaceScratch(agent, cwd, Session, true);
  return { root, agent, cwd, other, scratch };
}

const Bash = { source: "builtin", path: "builtin:bash" };
const Mcp = { source: "builtin", path: "builtin:mcp" };
const Log = "pi-bash-0123456789abcdef.log";
const Text = "pi-mcp-0123456789abcdef.txt";

function result(file: string, bash = true) {
  const text = bash ? `[Showing lines 12-20. Full output: ${file}]` :
    `[Full output: ${file} (read it with offset/limit)]`;
  return {
    toolName: bash ? "bash" : "mcp__example__search",
    content: [{ type: "text" as const, text }],
    details: { fullOutputPath: file },
    structuredContent: { full_output_path: file },
  };
}

test("workspace aliases share a private directory, similar paths do not", (ctx) => {
  const { root, agent, cwd, other, scratch } = fixture(ctx);
  const alias = join(root, "alias");
  fs.symlinkSync(cwd, alias, "dir");
  assert.equal(workspaceScratch(agent, alias, Session), scratch);
  assert.notEqual(workspaceScratch(agent, other, Session, true), scratch);
  assert.equal(fs.statSync(scratch).mode & 0o777, 0o700);
  const target = join(scratch, "new");
  assert.ok(isScratchFile(agent, cwd, Session, target));
  assert.ok(!isScratchFile(agent, other, Session, target));
  assert.ok(!isScratchFile(agent, cwd, Session, `${scratch}-sibling/new`));
  assert.ok(!isScratchFile(agent, cwd, Session, `${scratch}/../new`));
  fs.symlinkSync(other, target, "dir");
  assert.ok(!isScratchFile(agent, cwd, Session, join(target, "new")));
  fs.unlinkSync(target);
  fs.rmdirSync(scratch);
  fs.symlinkSync(other, scratch, "dir");
  assert.throws(() => workspaceScratch(agent, cwd, Session, true));
});

test("sessions share a workdir label, not their files or scratch edit scope", (ctx) => {
  const { agent, cwd, scratch } = fixture(ctx);
  const clone = workspaceScratch(agent, cwd, "clone", true);
  assert.match(basename(dirname(scratch)), /^--.*-a-b--$/);
  assert.match(basename(scratch), /^[a-f0-9]{12}$/);
  assert.equal(dirname(clone), dirname(scratch));
  assert.notEqual(clone, scratch);
  assert.equal(workspaceScratch(agent, cwd, Session, true), scratch);
  assert.ok(!isScratchFile(agent, cwd, "clone", join(scratch, "file")));
  assert.ok(!isScratchFile(agent, cwd, Session, join(clone, "file")));
  assert.throws(() => workspaceScratch(agent, cwd, "", true));
});

test("a linked workdir parent cannot redirect new sessions", (ctx) => {
  const { agent, cwd, scratch, other } = fixture(ctx);
  fs.rmdirSync(scratch);
  fs.rmdirSync(dirname(scratch));
  fs.symlinkSync(other, dirname(scratch), "dir");
  assert.throws(() => workspaceScratch(agent, cwd, "clone", true));
  assert.deepEqual(fs.readdirSync(other), []);
});

for (const [name, origin] of [[Log, Bash], [Text, Mcp]] as const) {
  test(`${origin.path}: move all bytes and update only Pi's own references`, async (ctx) => {
    const { root, scratch } = fixture(ctx);
    const source = join(root, name);
    const target = join(scratch, name);
    const body = "lines\n".repeat(30_000);
    fs.writeFileSync(source, body, { mode: 0o600 });
    const event = result(source, origin === Bash);
    event.content[0].text = `Full output: ${source}]\n` + event.content[0].text;
    const patch = await relocateOutput(event, origin, scratch, undefined, root);
    assert.deepEqual(patch?.details, { fullOutputPath: target });
    const first = patch?.content?.[0];
    assert.ok(first?.type === "text");
    const footer = result(target, origin === Bash).content[0].text;
    assert.equal(first.text, `Full output: ${source}]\n${footer}`);
    const expected = origin === Bash ? target : source;
    assert.deepEqual(patch?.structuredContent, { full_output_path: expected });
    assert.equal(fs.readFileSync(target, "utf8"), body);
    assert.equal(fs.statSync(target).mode & 0o777, 0o600);
    assert.ok(!fs.existsSync(source));
  });
}

test("text alone cannot select a file; cancellation leaves the original intact", async (ctx) => {
  const { root, scratch } = fixture(ctx);
  const source = join(root, Text);
  fs.writeFileSync(source, "original", { mode: 0o600 });
  const event = result(source, false);
  const spoof = { ...event, details: {} };
  assert.equal(await relocateOutput(spoof, Mcp, scratch, undefined, root), undefined);
  await assert.rejects(relocateOutput(event, Mcp, scratch, AbortSignal.abort(), root));
  assert.equal(fs.readFileSync(source, "utf8"), "original");
  assert.deepEqual(fs.readdirSync(scratch), []);
});

test("reject spoofed paths, other tools and linked files; never overwrite", async (ctx) => {
  const { root, cwd, scratch } = fixture(ctx);
  const source = join(root, Log);
  const userFile = join(cwd, Log);
  fs.writeFileSync(userFile, "original", { mode: 0o600 });
  const move = (file: string, origin = Bash) =>
    relocateOutput(result(file), origin, scratch, undefined, root);
  assert.equal(await move(userFile), undefined);
  fs.linkSync(userFile, source);
  assert.equal(await move(source), undefined);
  fs.unlinkSync(source);
  fs.symlinkSync(userFile, source);
  await assert.rejects(move(source));
  fs.unlinkSync(source);
  fs.writeFileSync(source, "output", { mode: 0o600 });
  assert.equal(await move(source, { ...Bash, source: "project" }), undefined);
  assert.equal(await move(source, Mcp), undefined);
  const target = join(scratch, Log);
  fs.writeFileSync(target, "keep");
  await assert.rejects(move(source), /EEXIST/);
  assert.equal(fs.readFileSync(source, "utf8"), "output");
  assert.equal(fs.readFileSync(target, "utf8"), "keep");
  assert.equal(fs.readFileSync(userFile, "utf8"), "original");
});
