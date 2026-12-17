// What Plan mode lets a command do (server/code/policy.ts, judgeLook): commands that only read run; what changes things,
// runs the project's tools, installs or reaches the network is refused, and so is what can't be told. Never asked.
// Run: npx tsx tests/policy-plan.test.ts
import path from "node:path";
import { judgeLook, type PolicyCtx } from "../server/code/policy";

const WIN = process.platform === "win32";
const top = WIN ? "C:\\work" : "/work";
const project = path.join(top, "project"),
  other = path.join(top, "archmarshal");
const ctx: PolicyCtx = {
  cwd: project,
  roots: [project],
  temp: path.join(top, "Temp"),
  home: WIN ? "C:\\Users\\me" : "/home/me",
  hidden: (f) => /(^|[\\/])\.env$/.test(f),
};
const fwd = (p: string) => p.split(path.sep).join("/");

const RUNS = false,
  REFUSED = true;
const cases: ["b" | "p", string, boolean][] = [
  // ---- Looking: runs ----
  ["b", "ls", RUNS],
  ["b", "ls -la src", RUNS],
  ["p", "dir", RUNS],
  ["b", "cat package.json", RUNS],
  ["b", "head -50 src/App.tsx", RUNS],
  ["b", "wc -l src/*.ts", RUNS],
  ["b", "tree -L 2", RUNS],
  ["p", "Get-Content src\\App.tsx -TotalCount 40", RUNS],
  ["p", "Get-ChildItem -Recurse -Filter *.ts | Select-Object -First 20", RUNS],
  ["p", "Get-ChildItem src | Measure-Object", RUNS],
  ["p", "Select-String -Path src\\*.ts -Pattern 'kit.css'", RUNS],
  ["p", "Test-Path package.json", RUNS],
  ["b", `rg -n "kit.css" src`, RUNS],
  ["b", `grep -rn "useState" src | head -20`, RUNS],
  ["b", `find . -name "*.css" -not -path "./node_modules/*"`, RUNS],
  ["b", `find src -name "*.ts" -exec grep -l kit {} +`, RUNS],
  ["b", "sed -n 1,40p docs/ui.md", RUNS],
  ["b", `awk '{print $1}' notes.txt`, RUNS],
  ["b", "git status", RUNS],
  ["b", "git log --oneline -20", RUNS],
  ["b", "git diff HEAD~1 -- src", RUNS],
  ["b", "git show HEAD:src/App.tsx", RUNS],
  ["b", "git blame src/App.tsx", RUNS],
  ["b", "git branch -a", RUNS],
  ["b", "git branch --show-current", RUNS],
  ["b", "git remote -v", RUNS],
  ["b", "git stash list", RUNS],
  ["b", "git tag -l", RUNS],
  ["b", "git config --get user.name", RUNS],
  ["b", "git ls-files | wc -l", RUNS],
  ["b", "git status 2>&1 | head", RUNS],
  ["b", "ls > /dev/null 2>&1", RUNS],
  ["p", "Get-ChildItem 2>$null", RUNS],
  ["b", "pwd && whoami && date", RUNS],
  ["b", "node --version", RUNS],
  ["b", "npm ls --depth=0", RUNS],
  ["b", "which node", RUNS],
  ["b", "echo hello", RUNS],
  // (Another project, outside this one's folders: reading is fine. This is what Qwen's plan needed: archmarshal's kit.)
  ["b", `ls "${fwd(other)}" && cat "${fwd(path.join(other, "kit", "kit.css"))}"`, RUNS],
  ["p", `Get-Content "${path.join(other, "docs", "ui.md")}"`, RUNS],
  ["b", `cd "${fwd(other)}" && git log --oneline -5`, RUNS],
  ["b", `bash -c "ls src && cat README.md"`, RUNS],
  ["p", `powershell -Command "Get-ChildItem src"`, RUNS],

  // ---- Changing: refused ----
  ["b", `cp "${fwd(path.join(other, "kit", "kit.css"))}" src/kit.css`, REFUSED],
  ["p", `Copy-Item "${path.join(other, "kit", "kit.css")}" src\\kit.css`, REFUSED],
  ["b", "mkdir src/components", REFUSED],
  ["b", "touch notes.md", REFUSED],
  ["b", "rm -rf dist", REFUSED],
  ["p", "Remove-Item dist -Recurse", REFUSED],
  ["b", "mv a.txt b.txt", REFUSED],
  ["p", "Set-Content notes.md 'x'", REFUSED],
  ["p", "'x' | Out-File notes.md", REFUSED],
  ["b", "echo hi > notes.md", REFUSED],
  ["b", "echo hi >> notes.md", REFUSED],
  ["b", "echo hi > 1", REFUSED],
  ["b", "ls 2> errors.txt", REFUSED],
  ["b", "cat a.txt | tee b.txt", REFUSED],
  ["b", "sed -i 's/a/b/' src/App.tsx", REFUSED],
  ["b", "sort -o out.txt in.txt", REFUSED],
  ["b", "find . -name '*.log' -delete", REFUSED],
  ["b", "find . -name '*.log' -exec rm {} +", REFUSED],
  ["b", "git add .", REFUSED],
  ["b", "git commit -m 'wip'", REFUSED],
  ["b", "git checkout -b feature", REFUSED],
  ["b", "git branch -D old", REFUSED],
  ["b", "git branch new-one", REFUSED],
  ["b", "git stash", REFUSED],
  ["b", "git reset --hard", REFUSED],
  ["b", "git config user.name me", REFUSED],
  ["b", "git diff --output=patch.diff", REFUSED],
  // ---- Installing, building, running the project's tools: refused ----
  ["b", "npm install", REFUSED],
  ["b", "npm run build", REFUSED],
  ["b", "npm test", REFUSED],
  ["b", "npx tsc --noEmit", REFUSED],
  ["b", "node server.js", REFUSED],
  ["b", `python -c "print(1)"`, REFUSED],
  ["b", "pip install requests", REFUSED],
  ["b", "winget install foo", REFUSED],
  ["b", "./build.sh", REFUSED],
  ["b", "bash scripts/setup.sh", REFUSED],
  // ---- The network: refused ----
  ["b", "curl https://example.com", REFUSED],
  ["p", "Invoke-WebRequest https://example.com", REFUSED],
  ["b", "git fetch", REFUSED],
  ["b", "git pull", REFUSED],
  ["b", "git push", REFUSED],
  ["b", "ssh server ls", REFUSED],
  ["b", "ping example.com", REFUSED],
  // ---- Starting and ending programs: refused ----
  ["p", "Start-Process notepad", REFUSED],
  ["b", "kill 4242", REFUSED],
  ["b", "docker ps", REFUSED],
  // ---- What can't be told: refused, not asked ----
  ["b", "frobnicate --all", REFUSED],
  ["p", "Invoke-Expression $cmd", REFUSED],
  ["b", `eval "$CMD"`, REFUSED],
  ["b", "ls $(cat list.txt | xargs rm)", REFUSED],
  // ---- What's kept from the model, and where keys are kept: refused ----
  ["b", "cat .env", REFUSED],
  ["b", "cat ~/.ssh/id_ed25519", REFUSED],
];

let failed = 0;
for (const [sh, command, refuse] of cases) {
  const why = judgeLook(sh === "p" ? "PowerShell" : "Bash", { command }, ctx);
  if (!!why !== refuse) {
    failed++;
    console.log(`WRONG (${refuse ? "should refuse" : "should run"}) ${sh}: ${command}${why ? `\n      → ${why}` : ""}`);
  }
}

// The words the model gets.
const check = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said}` : ""}`);
  }
};
const write = judgeLook("Bash", { command: "rm -rf dist" }, ctx) || "";
check(
  "a change says so, and that it can run once the plan is approved",
  /^Not in Plan mode: this command changes things \(.*deletes files\)\. It can run once the plan is approved/.test(
    write,
  ),
  write,
);
const odd = judgeLook("Bash", { command: "frobnicate --all" }, ctx) || "";
check(
  "what can't be told says so",
  /^Not in Plan mode: this command can't be checked to only read \(.*frobnicate.*\)\. It can run once the plan is approved/.test(
    odd,
  ),
  odd,
);
const net = judgeLook("Bash", { command: "curl https://example.com" }, ctx) || "";
check("the network is named", /reaches the network/.test(net), net);
check("no input is refused", !!judgeLook("Bash", {}, ctx));
check(
  "Plan mode doesn't take the chat's always-allowed programs",
  !!judgeLook("Bash", { command: "frobnicate" }, { ...ctx, trusted: ["frobnicate"] }),
);

console.log(
  failed
    ? `${failed} wrong of ${cases.length + 5}`
    : `All ${cases.length + 5} right (${cases.filter((c) => !c[2]).length} looks run, ${cases.filter((c) => c[2]).length} refused).`,
);
process.exit(failed ? 1 : 0);
