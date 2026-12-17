// What a model on this computer is told or refused while it works (server/code/circles.ts). Run: npx tsx tests/circles.test.ts
// Each row: a call as the hooks see it, and the note expected on it (null: nothing said).
import { circles } from "../server/code/circles";

let failed = 0;
function run(name: string, asked: string, calls: [string, any, boolean, RegExp | null][], attended = true) {
  const w = circles(asked, attended);
  calls.forEach(([tool, input, fails, expect], n) => {
    const b = w.before(tool, input),
      a = b?.deny ? null : w.after(tool, input, fails),
      got = (b || a)?.note || null;
    if (expect ? !got || !expect.test(got) : got) {
      failed++;
      console.log(
        `WRONG ${name}, call ${n + 1} (${tool} ${JSON.stringify(input).slice(0, 60)}): ${got ?? "nothing said"}`,
      );
    }
  });
}

const edit = ["Edit", { file_path: "src/a.ts" }, false, null] as [string, any, boolean, null];
// The detour seen on 2026-12-12: after a right edit, install, start the app, open the browser, end Edge by name.
run("detour", "Add a tick box to Settings", [
  ["Grep", { pattern: "x" }, false, null],
  edit,
  ["Bash", { command: "npm run typecheck 2>&1 | tail -20" }, true, null],
  ["Bash", { command: "npm ci --no-audit" }, false, /Not asked for.*install/],
  ["Bash", { command: "npm ci --no-audit" }, false, null],
  ["Bash", { command: "npm run dev", run_in_background: true }, false, /Not asked for.*server/],
  ["mcp__archmarshal__browser_open", { url: "http://127.0.0.1:5516" }, true, /Not asked for.*browser/],
  ["Bash", { command: "taskkill //IM msedge.exe //F" }, false, /end programs by name/],
]);
// Asked for in the message: run as it comes.
run("asked", "Add a tick box to Settings and check it in the browser", [
  edit,
  ["mcp__archmarshal__browser_open", { url: "http://127.0.0.1:5516" }, false, null],
]);
run("asked install", "Install zod and use it in src/a.ts", [["Bash", { command: "npm install zod" }, false, null]]);
// Keep going: detours are its work; ending by name is refused all the same.
run(
  "keep going",
  "",
  [
    edit,
    ["Bash", { command: "npm run dev", run_in_background: true }, false, null],
    ["Bash", { command: "pkill node" }, false, /end programs by name/],
  ],
  false,
);
// The same tool failing with other calls between.
run("fails between", "Look at the page", [
  ["mcp__archmarshal__browser_open", { url: "http://localhost:1" }, true, null],
  ["Bash", { command: "tasklist" }, false, null],
  ["mcp__archmarshal__browser_open", { url: "http://localhost:2" }, true, null],
  ["Read", { file_path: "a" }, false, null],
  ["mcp__archmarshal__browser_open", { url: "http://localhost:3" }, true, /failed 3 times/],
]);
// Six calls after the last change with nothing more changed.
run("after change", "Change a", [
  edit,
  ...[1, 2, 3, 4, 5].map((n) => ["Read", { file_path: `f${n}` }, false, null] as [string, any, boolean, null]),
  ["Read", { file_path: "f6" }, false, /6 calls since its last change/],
]);
// Reading after a change is fine while it goes on changing.
run("still changing", "Change a", [
  edit,
  ["Read", { file_path: "b" }, false, null],
  ["Read", { file_path: "c" }, false, null],
  edit,
  ["Read", { file_path: "d" }, false, null],
  ["Read", { file_path: "e" }, false, null],
  edit,
]);

console.log(failed ? `${failed} wrong` : "All right.");
process.exit(failed ? 1 : 0);
