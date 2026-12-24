/** Run with: node --test scripts/changelog.check.mjs */
import assert from "node:assert/strict";
import { test } from "node:test";
import { addCommits, hasVersion, release } from "./changelog.mjs";

const commit = (subject, files = ["src/a.ts"], body = "") => ({ subject, files, body });

const before = `# Changelog

## 0.1.0 (2026-12-20)

The first version.

### New features

- Draws a diagram.
`;

test("commits become an open section, which a release closes", () => {
  const filled = addCommits(before, [
    commit("Move a Platform without copying it (#107)"),
    commit("fix(core): keep the last Node"),
    commit("Add a search box (#3) (#4)"),
    commit("Address the review"),
    commit("Spec: a search box"),
    commit("Release mariner-js 0.1.1"),
    commit("Describe the search box", ["docs/a.md", "packages/core/test/a.test.ts", "README.md"]),
  ]);
  assert.equal(
    filled,
    `# Changelog

## Unreleased

### New features

- Add a search box.

### Bug fixes

- Keep the last Node.

### Changes

- Move a Platform without copying it.
- Address the review.
${before.slice("# Changelog\n".length)}`,
  );

  // More go under the headings that are there, and none twice.
  const more = addCommits(filled, [commit("Fix the zoom"), commit("Add a search box")]);
  assert.equal(more, filled.replace("last Node.\n", "last Node.\n- Fix the zoom.\n"));

  const released = release(more, "0.2.0", "2026-12-24", "Finds things.");
  assert.equal(released, more.replace("## Unreleased\n", "## 0.2.0 (2026-12-24)\n\nFinds things.\n"));
  assert.equal(hasVersion(released, "0.2.0"), true);
  assert.equal(hasVersion(more, "0.2.0"), false);
  assert.throws(() => release(released, "0.3.0", "2026-12-25", "Nothing."), /nothing unreleased/);
  assert.throws(() => release(more, "0.1.0", "2026-12-25", "Again."), /already/);
});

test("a version chosen before its release is open, and a new heading goes in its place among the others", () => {
  const open = "# Changelog\n\n## 1.0.1 (Unreleased)\n\n### Changes\n\n- Faster.\n";
  const filled = addCommits(open, [commit("Fix the zoom")]);
  assert.equal(filled, open.replace("### Changes", "### Bug fixes\n\n- Fix the zoom.\n\n### Changes"));
  assert.ok(
    release(filled, "1.0.1", "2026-12-24", "Quicker.").includes("## 1.0.1 (2026-12-24)\n\nQuicker.\n\n### Bug"),
  );
});

test("docs have a section for each day", () => {
  const day = addCommits("# Changelog\n", [commit("Document heads", ["syntax/links.md"])], "2026-12-24");
  assert.equal(day, "# Changelog\n\n## 2026-12-24\n\n### Changes\n\n- Document heads.\n");
  assert.equal(addCommits(day, [commit("Fix a link")], "2026-12-24").match(/^## /gm).length, 1);
  assert.deepEqual(
    [...addCommits(day, [commit("Fix a link")], "2026-12-25").match(/^## .*/gm)],
    ["## 2026-12-25", "## 2026-12-24"],
  );
});

test("a push marked as having nothing to tell adds nothing", () => {
  const marked = commit("Tidy up", ["src/a.ts"], "Only names.\n\nChangelog: none\nCo-Authored-By: A <a@b.c>");
  assert.equal(addCommits(before, [commit("Add a thing"), marked]), before);
});
