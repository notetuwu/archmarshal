// The code view's Stats tab (server/code/stats.ts): what's left out of the count, with git and without: node_modules and
// the like always, at any depth, and what the person names. Run: npx tsx --test tests/code-stats.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { handle } from "../server/code/stats";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "code-stats-")),
  plain = path.join(base, "plain"),
  repo = path.join(base, "repo");
before(() => {
  for (const r of [plain, repo])
    for (const f of [
      "src/a.ts",
      "src/vendor/v.ts",
      "vendor/b.ts",
      "docs/old/c.md",
      "docs/new/d.md",
      "node_modules/x/i.js",
      "packages/p/node_modules/y/i.js",
      "data.csv",
    ]) {
      fs.mkdirSync(path.dirname(path.join(r, f)), { recursive: true });
      fs.writeFileSync(path.join(r, f), "one\ntwo\n");
    }
  execFileSync("git", ["-C", repo, "init", "-q"]); // (No .gitignore: node_modules is left out all the same.)
});
after(() => fs.rmSync(base, { recursive: true, force: true }));
const count = async (root: string, exclude = "") => {
  let got: any;
  await handle("GET", "", new URLSearchParams({ root, exclude }), null, (_s, b) => {
    got = b;
  });
  return {
    files: got.files as number,
    git: got.git as boolean,
    folders: got.folders.map((f: any) => f.name || ".").sort() as string[],
  };
};
test("node_modules is never counted, at any depth", async () => {
  for (const [r, git] of [
    [plain, false],
    [repo, true],
  ] as const)
    assert.deepEqual(await count(r), { files: 6, git, folders: [".", "docs", "src", "vendor"] });
});
test("what's named is left out: a folder anywhere, one at the top, a path, a kind of file", async () => {
  for (const r of [plain, repo]) {
    assert.deepEqual(await count(r, "vendor"), { files: 4, git: r === repo, folders: [".", "docs", "src"] });
    assert.deepEqual((await count(r, "./vendor")).files, 5, "src/vendor stays");
    assert.deepEqual(await count(r, "docs/old, *.csv"), {
      files: 4,
      git: r === repo,
      folders: ["docs", "src", "vendor"],
    });
  }
});
test("everything left out is nothing, and doesn't count the folder as one without git", async () => {
  assert.equal((await count(repo, "*")).files, 0);
  assert.equal((await count(path.join(repo, "src"), "*.ts")).files, 0);
});
