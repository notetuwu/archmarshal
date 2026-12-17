// Building the live copy from this folder as it is now (scripts/live.mjs update).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { alive, data, live, lockHash, read, root, run, write } from "./common.mjs";
import { start, stop } from "./server.mjs";

// What's built: this folder as it is now, changes not committed and new files included (not what .gitignore leaves
// out), so what's worked on here, by hand or by a chat, is in the next build. It's taken as a commit of its own on top
// of the one checked out, made with an index of its own: the branch, and what's staged here, stay as they are.
function snapshot() {
  const idx = path.join(data, "live-index");
  const git = (args) =>
    execFileSync("git", args, {
      cwd: root,
      env: { ...process.env, GIT_INDEX_FILE: idx },
      windowsHide: true,
      encoding: "utf8",
    }).trim();
  fs.rmSync(idx, { force: true });
  try {
    git(["read-tree", "HEAD"]);
    git(["add", "-A"]);
    const tree = git(["write-tree"]),
      head = git(["rev-parse", "HEAD"]);
    if (tree === git(["rev-parse", "HEAD^{tree}"])) return head;
    return git(["commit-tree", tree, "-p", head, "-m", "Archmarshal as it was in the folder (built copy)"]);
  } finally {
    fs.rmSync(idx, { force: true });
  }
}

export async function update() {
  const take = snapshot();
  if (!fs.existsSync(live)) run("git", ["worktree", "add", "--detach", live, take]);
  else run("git", ["checkout", "--detach", "--force", take], live);
  const commit = run("git", ["rev-parse", "HEAD"], live, true).trim();
  // Packages only when the lock file changed since the last install there.
  const lock = lockHash();
  const s = read();
  if (s.lock !== lock || !fs.existsSync(path.join(live, "node_modules"))) {
    // (The copy in use runs from these packages, and Windows won't replace a program that runs (tsx's esbuild.exe, the
    // terminal's and onnxruntime's .node files): it's stopped first. Until then it goes on as it was.)
    if (alive(read().pid)) {
      console.log("Stopping the copy in use, so its packages can be replaced…");
      await stop();
    }
    console.log("Installing packages…");
    run("npm", ["ci", "--no-audit", "--no-fund"], live);
  }
  console.log("Building the page…");
  run("npx", ["vite", "build", "--logLevel", "warn"], live);
  write({ ...read(), lock, commit, builtAt: Date.now() });
  if (alive(read().pid)) await stop();
  await start();
}
