// No Pi runtime, terminal, permission engine or real memories required.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkFile, MemoryApprovals } from "../extensions/memory/approval.ts";
import { PreviewNavigation } from "../extensions/memory/navigation.ts";
import { ReviewWindow } from "../shared/review-panel/navigation.ts";

for (const mode of ["manual", "auto-edit", "auto-run"] as const) {
  test(`${mode}: scope, session, named asks and ALWAYS READ`, () => {
    const grants = new MemoryApprovals();
    const pathDefault = mode === "auto-run" ? "automatic" : "ask";
    assert.equal(grants.requirement("PATH", "a", false, mode, false), pathDefault);
    assert.equal(grants.requirement("PROJECT", "a", false, mode, false), "ask");
    grants.remember("PATH", "a");
    assert.equal(grants.requirement("PROJECT", "a", false, mode, false), "ask");
    grants.remember("PROJECT", "a");
    assert.equal(grants.requirement("PROJECT", "b", false, mode, false), "ask");
    assert.equal(grants.requirement("PATH", "b", false, mode, false), pathDefault);
    for (const scope of ["PATH", "PROJECT"] as const) {
      assert.equal(grants.requirement(scope, "a", false, mode, false), "automatic");
      assert.equal(grants.requirement(scope, "a", true, mode, false), "always");
      assert.equal(grants.requirement(scope, "a", false, mode, true), "always");
    }
    grants.remember("GLOBAL", "a");
    assert.equal(grants.requirement("GLOBAL", "a", false, mode, false), "always");
    assert.equal(grants.requirement("GLOBAL", "a", true, mode, false), "always");
    grants.clear();
    assert.equal(grants.requirement("PROJECT", "a", false, mode, false), "ask");
    assert.equal(grants.requirement("PATH", "a", false, mode, false), pathDefault);
  });
}

test("reject a deny on any applicable surface, including in auto-run", () => {
  for (const action of ["read", "edit", "write"] as const) {
    const direction = action === "read" ? "read" : "write";
    for (const denied of [action, `path_${direction}`, `external_directory_${direction}`]) {
      assert.throws(() => checkFile({
        mode: "auto-run",
        checkPermission: (key) => ({ state: key === denied ? "deny" : "allow" }),
      }, "/memory/note.md", action, true), /denied/);
    }
  }
  assert.throws(() => checkFile({
    mode: "manual", checkPermission: () => { throw new Error("broken engine"); },
  }, "/memory/note.md", "write", true), /broken engine/);
});

test("only generic tool and outside-directory asks can use the matrix", () => {
  for (const pattern of ["*", "/memory/*"]) {
    const fresh = checkFile({
      mode: "auto-run",
      checkPermission: (key) => key === "path_write" ? { state: "allow" } :
        { state: "ask", matchedPattern: pattern },
    }, "/memory/note.md", "write", true);
    assert.equal(fresh, pattern !== "*");
  }
});

test("large preview reserves fixed controls, scrolls to both ends and starts on No", () => {
  const nav = new PreviewNavigation(true);
  nav.resize(80, 20, 2_000);
  assert.equal(nav.visible, 5); // 10 rows at half height, minus five fixed rows.
  assert.equal(nav.key("enter"), "no");
  nav.key("j");
  nav.key("ctrl+d");
  nav.key("ctrl+f");
  assert.equal(nav.top, 9);
  nav.key("up");
  nav.key("ctrl+u");
  nav.key("ctrl+b");
  assert.equal(nav.top, 0);
  nav.key("G");
  assert.equal(nav.top, 1_995);
  nav.resize(80, 40, 2_000);
  assert.equal(nav.top + nav.visible, 2_000);
  nav.key("g");
  nav.key("g");
  assert.equal(nav.top, 0);
  nav.key("right");
  assert.equal(nav.key("enter"), "once");
  nav.key("right");
  assert.equal(nav.key("enter"), "session");
  assert.equal(nav.key("escape"), "no");
});

test("inline file panels recompute half height and clamp after reflow", () => {
  const view = new ReviewWindow();
  view.resize(90, 41, 100, 3);
  assert.equal(view.visible, 17);
  view.scroll("pageDown");
  assert.equal(view.top, 17);
  view.resize(90, 20, 100, 3); // Height-only resize.
  assert.equal(view.visible, 7);
  assert.equal(view.top, 17);
  view.scroll("G");
  view.resize(45, 21, 200, 3); // A narrower pane wraps the same diff to more rows.
  assert.equal(view.top + view.visible, 200);
  view.resize(120, 60, 8, 3);
  assert.equal(view.top, 0);
  assert.equal(view.visible, 8);
  assert.equal(view.scrollable, false);
});

test("no blind approval in a tiny pane and no session control for protected saves", () => {
  const nav = new PreviewNavigation(false);
  nav.resize(60, 30, 50);
  nav.key("right");
  nav.key("right");
  assert.equal(nav.key("enter"), "once");
  for (const [width, height] of [[20, 40], [80, 6]]) {
    nav.resize(width, height, 50);
    nav.key("right");
    assert.equal(nav.key("enter"), undefined);
    assert.equal(nav.key("escape"), "no");
  }
  nav.resize(80, 25, 50);
  assert.equal(nav.key("enter"), "no");
});
