// A project's tests, its source control and the review as Archmarshal's own tools (server/own/git.ts), without a
// model: the tools are called with what a model might send, and stub yes/no answers stand in for the person. Every
// git command runs in a small repository made here, with a bare repository beside it as its remote.
// Run: npx tsx tests/own-git.test.ts (everything is under a new folder in the system's temp folder, or OWN_TEST_DIR,
// removed again at the end).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = fs.mkdtempSync(path.join(process.env.OWN_TEST_DIR || os.tmpdir(), "own-git-"));
const data = path.join(base, "data"),
  remote = path.join(base, "remote.git"),
  work = path.join(base, "work"),
  other = path.join(base, "other");
fs.mkdirSync(data);
process.env.PORTAL_DATA = data;

let failed = 0;
const ok = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said}` : ""}`);
  }
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const who = (cwd: string) => {
  git(cwd, "config", "user.name", "Test Person");
  git(cwd, "config", "user.email", "test@example.com");
  git(cwd, "config", "core.autocrlf", "false");
};
const write = (rel: string, text: string, root = work) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

async function main() {
  // ---- The repositories: a bare one as the remote, the project's folder, and another clone that pushes meanwhile ----
  execFileSync("git", ["init", "--bare", "-b", "main", remote], { windowsHide: true, stdio: "ignore" });
  execFileSync("git", ["clone", "-c", "core.autocrlf=false", remote, work], { windowsHide: true, stdio: "ignore" });
  who(work);
  git(work, "checkout", "-B", "main");
  write("a.txt", "one\ntwo\nthree\n");
  write(
    "t.js",
    "const fs = require('fs'); const c = Number(fs.readFileSync(__dirname + '/code.txt', 'utf8')); console.log('ran the tests: ' + (c ? 'one failed' : 'all passed')); process.exit(c);\n",
  );
  write("code.txt", "0");
  write("slow.js", "setTimeout(() => {}, 60000);\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "First things");
  git(work, "push", "-q", "-u", "origin", "main");
  execFileSync("git", ["clone", "-c", "core.autocrlf=false", remote, other], { windowsHide: true, stdio: "ignore" });
  who(other);

  const store = await import("../server/store");
  const projects = await import("../server/projects");
  const { callOwn, ownTools, TOOLS } = await import("../server/own/tools");
  const p = projects.makeProject(work, "Invoices");
  const chat = store.readChat(await projects.newProjectChat(p.id, { title: "[TEST] own git" }))!;
  const asked: string[] = [];
  const yes = async (q: string) => {
      asked.push(q);
      return true;
    },
    no = async (q: string) => {
      asked.push(q);
      return false;
    };
  const ctx = (kind: "chat" | "code" | "talk" = "chat") => ({ chatId: chat.id, kind, byPerson: true });
  const call = (
    name: string,
    args: Record<string, unknown>,
    ask?: (q: string) => Promise<boolean>,
    kind: "chat" | "code" | "talk" = "chat",
  ) => callOwn(name, args, ctx(kind), ask);
  const refused = async (
    name: string,
    args: Record<string, unknown>,
    expect: RegExp,
    what: string,
    kind: "chat" | "code" | "talk" = "chat",
  ) => {
    try {
      const r = await call(name, args, yes, kind);
      ok(what, false, `allowed: ${r.text}`);
    } catch (e) {
      ok(what, expect.test((e as Error).message), (e as Error).message);
    }
  };

  // ---- What is never offered ----
  const names = TOOLS.map((t) => t.name);
  ok(
    "nothing that throws away, resets, deletes, amends, merges, reverts or forces",
    !names
      .filter((n) => /^(git_|tests_|changes_)/.test(n))
      .some((n) =>
        /discard|reset|delete|remove|amend|rebase|merge|revert|force|clean|credential|tests_set|test_command/.test(n),
      ),
    names.join(", "),
  );
  ok(
    "no tool's arguments speak of force, amend or a target branch for push",
    !TOOLS.some((t) => /force|amend|refspec|upstream_branch/i.test(JSON.stringify(t.parameters))),
  );
  const code = ownTools("code").map((t) => t.name);
  ok(
    "a code chat gets the tests and the review, not git",
    code.includes("tests_run") && code.includes("changes_review") && !code.some((n) => n.startsWith("git_")),
    code.join(", "),
  );
  ok(
    "a plain chat and the conductor get git",
    ["chat", "talk"].every((k) => ownTools(k as "chat").some((t) => t.name === "git_commit")),
  );
  await refused("git_discard", {}, /no tool/, "asking for a tool that isn't there");

  // ---- Tests ----
  const none = await call("tests_status", {});
  ok(
    "no test command: says where the person sets it",
    /no test command/.test(none.text) && /project's menu → Tests/.test(none.text),
    none.text,
  );
  await refused("tests_run", {}, /no test command[\s\S]*project's menu → Tests/, "no test command: nothing to run");
  // (The person sets it, on the project's page: here, the seed's file is written as that page would.)
  const file = path.join(data, "projects", `${p.id}.json`),
    seed = JSON.parse(fs.readFileSync(file, "utf8"));
  seed.tests = { command: "node t.js", minutes: 1 };
  fs.writeFileSync(file, JSON.stringify(seed, null, 2));
  asked.length = 0;
  const notRun = await call("tests_run", {}, no);
  ok(
    "tests: asked with the command and the folder",
    asked[0] === `Run the tests of "Invoices" now? This runs node t.js in ${work}, as you.`,
    asked[0],
  );
  ok(
    "tests: no, and nothing ran",
    /said no/.test(notRun.text) && !(await import("../server/code/tests")).testRuns(p.id).runs.length,
    notRun.text,
  );
  const passed = await call("tests_run", { command: "echo hacked > hacked.txt" }, yes);
  ok(
    "tests: yes, they ran with the project's own command and passed",
    /The tests passed/.test(passed.text) &&
      /all passed/.test(passed.text) &&
      !fs.existsSync(path.join(work, "hacked.txt")),
    passed.text,
  );
  write("code.txt", "1");
  const failedRun = await call("tests_run", {}, yes);
  ok(
    "tests: a failure says so, with the end of the output",
    /The tests failed \(exit code 1\)/.test(failedRun.text) && /one failed/.test(failedRun.text),
    failedRun.text,
  );
  write("code.txt", "0");
  const st = await call("tests_status", {});
  ok(
    "tests: the status has the command, the runs and the end of the latest",
    /`node t.js`/.test(st.text) &&
      /passed/.test(st.text) &&
      /failed/.test(st.text) &&
      /one failed/.test(st.text) &&
      /project's menu → Tests/.test(st.text),
    st.text,
  );
  ok("tests: the command is unchanged", JSON.parse(fs.readFileSync(file, "utf8")).tests.command === "node t.js");
  // A long one, stopped.
  seed.tests = { command: "node slow.js", minutes: 1 };
  fs.writeFileSync(file, JSON.stringify(seed, null, 2));
  const tests = await import("../server/code/tests");
  tests.runTestsByHand(p.id);
  asked.length = 0;
  const kept = await call("tests_stop", {}, no);
  ok(
    "stop: asked, no leaves it running",
    /^Stop the tests of "Invoices" that are running \(node slow.js/.test(asked[0] || "") &&
      /said no/.test(kept.text) &&
      !!tests.testRuns(p.id).running,
    asked[0],
  );
  const stopped = await call("tests_stop", {}, yes);
  await new Promise((r) => setTimeout(r, 1500));
  ok("stop: yes stops it", /Stopped/.test(stopped.text) && !tests.testRuns(p.id).running, stopped.text);
  const idle = await call("tests_stop", {}, yes);
  ok("stop: nothing running, nothing asked", /aren't running/.test(idle.text), idle.text);
  // The conductor: proposed, and only the person's next message carries it out.
  seed.tests = { command: "node t.js", minutes: 1 };
  fs.writeFileSync(file, JSON.stringify(seed, null, 2));
  const spoken = await call("tests_run", {}, undefined, "talk");
  ok(
    "conductor: tests aren't run at once",
    /Not done yet/.test(spoken.text) && spoken.text.includes("node t.js"),
    spoken.text,
  );
  const c = store.readChat(chat.id)!;
  c.messages.push({ role: "user", text: "yes", at: Date.now() + 5 });
  store.writeChat(c);
  const confirmed = await call("change_confirm", { allow: true }, undefined, "talk");
  ok("conductor: the person's yes runs them", /The tests passed/.test(confirmed.text), confirmed.text);

  // ---- Source control, reading ----
  write("a.txt", "one\nTWO\nthree\nfour\n");
  write("b.txt", "new file\n");
  write(".env", "SECRET=1\n");
  const status = await call("git_status", {});
  ok(
    "status: the branch and its upstream",
    /on the branch main/.test(status.text) && /follows origin\/main: 0 ahead/.test(status.text),
    status.text,
  );
  ok(
    "status: files with marks and line counts",
    /- M a\.txt: changed, \+2 -1/.test(status.text) && /- U b\.txt: new, not in git yet/.test(status.text),
    status.text,
  );
  ok(
    "status: a file kept from the model is counted, not named",
    !/\.env/.test(status.text) && /1 more changed file is kept from you/.test(status.text),
    status.text,
  );
  const diff = await call("git_diff", { path: "a.txt" });
  ok("diff: the file's change", /\+TWO/.test(diff.text) && /-two/.test(diff.text), diff.text);
  const fresh = await call("git_diff", { path: "b.txt" });
  ok("diff: a new file's start", /new file/.test(fresh.text), fresh.text);
  await refused("git_diff", { path: ".env" }, /kept from you/, "diff: a kept file is refused");
  await refused(
    "git_diff",
    { path: "../outside.txt" },
    /outside the folder/,
    "diff: a path outside the folder is refused",
  );
  await refused(
    "git_status",
    { project: "Invoices", folder: base },
    /isn't one of the folders/,
    "status: a folder that isn't the project's is refused",
  );

  // ---- Staging and committing ----
  asked.length = 0;
  await call("git_stage", { paths: ["a.txt"] }, no);
  ok(
    "stage: asked with the file, no stages nothing",
    asked[0] === `Stage 1 file in "Invoices": a.txt?` && git(work, "diff", "--cached", "--name-only") === "",
    asked[0],
  );
  await refused("git_stage", { paths: [".env"] }, /kept from you/, "stage: a kept file can't be named");
  await refused("git_stage", { paths: ["nothing.txt"] }, /nothing to stage/, "stage: a file with no change");
  await call("git_stage", { paths: ["a.txt", "b.txt"] }, yes);
  ok(
    "stage: yes stages them",
    git(work, "diff", "--cached", "--name-only").split("\n").sort().join(",") === "a.txt,b.txt",
  );
  await call("git_unstage", { paths: ["b.txt"] }, yes);
  ok(
    "unstage: yes unstages, the file stays",
    git(work, "diff", "--cached", "--name-only") === "a.txt" && fs.existsSync(path.join(work, "b.txt")),
  );
  asked.length = 0;
  const msg = "Lines two and four of a\n\nA longer note.";
  await call("git_commit", { message: msg }, no);
  ok(
    "commit: asked with the message and the files",
    asked[0] === `Commit 1 file in "Invoices" on main with this message?\n\n${msg}\n\nThe staged files: a.txt.`,
    asked[0],
  );
  ok("commit: no commits nothing", git(work, "log", "-1", "--format=%s") === "First things");
  const committed = await call("git_commit", { message: msg, amend: true }, yes);
  ok(
    "commit: yes commits (a new commit: amend is never taken)",
    git(work, "log", "-1", "--format=%s") === "Lines two and four of a" &&
      git(work, "rev-list", "--count", "HEAD") === "2" &&
      /isn't pushed/.test(committed.text),
    committed.text,
  );
  // Committing with nothing staged takes every change, the kept file too (the person sees it named in the question).
  asked.length = 0;
  await call("git_commit", { message: "The rest" }, yes);
  ok(
    "commit: with nothing staged, every change, named to the person",
    /Every change \(nothing is staged\): \.env, b\.txt\./.test(asked[0] || ""),
    asked[0],
  );
  const log = await call("git_log", {});
  ok(
    "log: newest first, with who and what's not pushed",
    /The rest/.test(log.text) &&
      /Test Person: Lines two and four of a/.test(log.text) &&
      /\(not pushed yet\)/.test(log.text),
    log.text,
  );
  const head = git(work, "rev-parse", "HEAD");
  const shown = await call("git_commit_show", { commit: head.slice(0, 8) });
  ok(
    "commit_show: the message, the files and the diff, without the kept file",
    /The rest/.test(shown.text) &&
      /A b\.txt/.test(shown.text) &&
      /\+new file/.test(shown.text) &&
      !/\.env|SECRET/.test(shown.text) &&
      /1 more is kept from you/.test(shown.text),
    shown.text,
  );
  await refused("git_commit_show", { commit: "HEAD; rm -rf /" }, /Say which commit/, "commit_show: only a commit id");

  // ---- Pushing and pulling ----
  asked.length = 0;
  await call("git_push", { force: true }, no);
  ok(
    "push: asked with the remote and the branch",
    asked[0] === `Push 2 commits of main in "Invoices" to origin/main (the remote origin)?`,
    asked[0],
  );
  ok("push: no pushes nothing", git(remote, "rev-parse", "main") !== head);
  const pushed = await call("git_push", {}, yes);
  ok("push: yes pushes to its upstream", git(remote, "rev-parse", "main") === head, pushed.text);
  // Someone else pushes; the project's own commit then diverges: a push is refused, never forced.
  git(other, "pull", "-q");
  write("c.txt", "from elsewhere\n", other);
  git(other, "add", "-A");
  git(other, "commit", "-q", "-m", "Elsewhere");
  git(other, "push", "-q");
  const theirs = git(remote, "rev-parse", "main");
  write("a.txt", "mine\n");
  git(work, "commit", "-q", "-am", "Mine");
  git(work, "fetch", "-q");
  await refused("git_push", { force: true }, /refused|Pull/, "push: diverged, refused (nothing forced)");
  ok("push: the remote still has their commit", git(remote, "rev-parse", "main") === theirs);
  asked.length = 0;
  const pulled = await call("git_pull", {}, yes);
  ok(
    "pull: asked with the upstream, yes pulls",
    /^Pull origin\/main into main in "Invoices"\?/.test(asked[0] || "") && fs.existsSync(path.join(work, "c.txt")),
    `${asked[0]} / ${pulled.text}`,
  );
  await call("git_push", {}, yes);
  ok("push after the pull works", git(remote, "rev-parse", "main") === git(work, "rev-parse", "HEAD"));

  // ---- Branches ----
  asked.length = 0;
  await call("git_branch_make", { name: "feature/x" }, yes);
  ok(
    "branch: asked, made, switched",
    asked[0] === `Make the branch feature/x in "Invoices" from main, and switch to it?` &&
      git(work, "branch", "--show-current") === "feature/x",
    asked[0],
  );
  await refused(
    "git_branch_make",
    { name: "-D main" },
    /can't be a branch's name/,
    "branch: a name that reads as an option",
  );
  await refused("git_branch_make", { name: "main" }, /already/, "branch: one that exists");
  asked.length = 0;
  const publishAsk = await call("git_push", {}, no);
  ok(
    "push: a branch without upstream is asked as publishing",
    asked[0] ===
      `Publish the branch feature/x of "Invoices" to the remote origin, as origin/feature/x? It then follows it.`,
    `${asked[0]} ${publishAsk.text}`,
  );
  await call("git_switch", { branch: "main" }, yes);
  ok("switch: yes switches", git(work, "branch", "--show-current") === "main");
  await refused("git_switch", { branch: "nope" }, /no branch nope/, "switch: a branch that isn't there");
  ok("the branch made is still there (nothing deletes branches)", git(work, "branch", "--list", "feature/x") !== "");

  // ---- Stash ----
  write("a.txt", "stashed change\n");
  write("d.txt", "new and stashed\n");
  asked.length = 0;
  await call("git_stash", { message: "for later" }, yes);
  ok(
    "stash: asked, the folder is as the last commit",
    /^Put the 2 changed files of "Invoices" aside in a stash \("for later"\)/.test(asked[0] || "") &&
      !fs.existsSync(path.join(work, "d.txt")) &&
      fs.readFileSync(path.join(work, "a.txt"), "utf8") === "mine\n",
    asked[0],
  );
  await call("git_stash_pop", {}, yes);
  ok(
    "pop: the changes are back",
    fs.existsSync(path.join(work, "d.txt")) && fs.readFileSync(path.join(work, "a.txt"), "utf8") === "stashed change\n",
  );
  const noStash = await call("git_stash_pop", {}, yes);
  ok("pop: none left", /no stash/.test(noStash.text), noStash.text);

  // ---- The review ----
  await refused(
    "changes_review",
    { model: "nowhere::nothing" },
    /isn't among the models/,
    "review: a model that isn't there",
  );
  const ai = await import("../server/ai");
  if (ai.findModel("claude-code::haiku")) {
    // The chat's own model runs on this computer, the review's doesn't: asked first; no sends nothing.
    const c2 = store.readChat(chat.id)!;
    c2.messages.push({ role: "assistant", text: "hi", model: "ollama::local-model", at: Date.now() + 10 });
    store.writeChat(c2);
    asked.length = 0;
    const r = await call("changes_review", { model: "claude-code::haiku" }, no);
    ok(
      "review: asked before the diff goes over the internet",
      /^Send the diff of 2 changed files of "Invoices" to haiku \(Claude Code\), over the internet, for a review\?/.test(
        asked[0] || "",
      ) && /said no/.test(r.text),
      `${asked[0]} / ${r.text}`,
    );
  } else console.log("(Claude Code isn't on this computer: the review's question isn't checked.)");
  const reviewCode = ownTools("code").find((t) => t.name === "changes_review");
  ok("review: offered to a code chat", !!reviewCode);

  // ---- Not a repository ----
  const plain = path.join(base, "plain");
  fs.mkdirSync(plain);
  projects.makeProject(plain, "Plain");
  await refused("git_status", { project: "Plain" }, /isn't a git repository/, "a folder that isn't a repository");
}

main()
  .catch((e) => {
    failed++;
    console.log("FAILED", e);
  })
  .finally(() => {
    // (git keeps some files read-only: they're made writable to be removed.)
    try {
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* left in temp */
    }
    console.log(failed ? `${failed} wrong` : "All right.");
    process.exit(failed ? 1 : 0);
  });
