// Check: after the builder's turn its work is committed, and what can be checked without an opinion is (the project's
// tests and build, its page); items plainly about a check are set by it.
import fs from "node:fs";
import path from "node:path";
import type { LoopCheck, LoopRound } from "../../shared/loop";
import { cutTo, Stopped, tail, type Entry } from "./base";
import { command } from "./command";
import { commit } from "./commit";
import { browserTrail, lookAtPages } from "./look";
import { doing, placeOf, save, set } from "./state";

/** What an item says when it is plainly about one of the checks, and which checks those are. */
const ABOUT: [RegExp, (c: LoopCheck) => boolean][] = [
  [
    /^(all |the )?((unit|automated|existing|project'?s?( own)?) )*tests?( suite)? (all )?(pass(es)?|succeeds?|(is|are) green|runs? (through|green|clean))\b[^,;]{0,40}$/i,
    (c) => c.name === "tests",
  ],
  [
    /^(the )?(project |app )?(build|type ?check|typecheck)( script)? (pass(es)?|succeeds?|runs? (through|clean)|is clean)\b[^,;]{0,40}$/i,
    (c) => c.name === "build" || c.name === "typecheck",
  ],
];

/** An item that is plainly about one of the checks is set by it: met when it passes, open again when it fails. */
function tickByChecks(e: Entry, r: LoopRound) {
  for (const item of e.loop.items) {
    if (item.state === "dropped" || item.by === "person") continue;
    const text = item.text
      .replace(/^[`"“]?npm (run )?(test|build)[`"”]?/i, (_, __, w) => (w === "test" ? "tests" : "build"))
      .replace(/[.!]$/, "")
      .trim();
    const mine = ABOUT.find(([re]) => re.test(text));
    const found = mine ? (r.checks || []).filter(mine[1]) : [];
    if (!found.length) continue;
    const ok = found.every((c) => c.ok);
    if (ok) {
      item.state = "done";
      item.by = "check";
      item.evidence = `${found.map((c) => c.name).join(" and ")} passed after round ${r.n}.`;
    } else if (item.state === "done" && item.by === "check") {
      item.state = "open";
      item.evidence = `${found.find((c) => !c.ok)!.name} failed after round ${r.n}.`;
    }
  }
}

/** After the builder's turn: its work is committed, and what can be checked without an opinion is. */
export async function check(e: Entry, r: LoopRound) {
  const folder = placeOf(e),
    signal = e.ctrl!.signal;
  set(e, "checking");
  doing(e, `Round ${r.n}: committing its work and running the project's checks`);
  await commit(e, r, folder);
  save(e);
  const checks: LoopCheck[] = [],
    outputs: Record<string, string> = {};
  const run = async (name: string, cmd: string, minutes: number) => {
    if (signal.aborted) throw new Stopped();
    const res = await command(cmd, folder, minutes * 60_000, { signal });
    if (signal.aborted) throw new Stopped();
    outputs[name] = tail(res.out, 3000);
    // (In a few lines: the end of what it wrote; of one that failed, the lines that say what failed first.)
    const lines = res.out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      told = res.ok
        ? []
        : lines
            .filter((l) =>
              /^(not ok|✖|✗|×|FAIL|Error|error)\b|\b(failed|Error:|error TS\d+|AssertionError|expected)\b/.test(l),
            )
            .slice(0, 5);
    checks.push({
      name,
      ok: res.ok,
      detail: res.late
        ? `“${cmd}” didn't finish within ${minutes} minutes.`
        : cutTo([...new Set([...told, ...lines.slice(told.length ? -3 : -8)])].join(" ⏎ "), 620) ||
          (res.ok ? "It passed." : "It failed without saying why."),
    });
  };
  let pkg: any = null;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
  } catch {
    /* not a node project */
  }
  if (pkg && typeof pkg === "object") {
    const scripts: Record<string, unknown> = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
    const has = (s: string) => typeof scripts[s] === "string" && !!(scripts[s] as string).trim();
    if (
      (has("test") || has("build") || has("typecheck")) &&
      (Object.keys(pkg.dependencies || {}).length || Object.keys(pkg.devDependencies || {}).length) &&
      !fs.existsSync(path.join(folder, "node_modules"))
    ) {
      const res = await command("npm install --no-audit --no-fund", folder, 6 * 60_000, { signal });
      if (!res.ok) checks.push({ name: "install", ok: false, detail: cutTo(tail(res.out, 500), 520) });
    }
    if (has("test") && !/no test specified/i.test(String(scripts.test))) await run("tests", "npm test", 6);
    if (has("typecheck")) await run("typecheck", "npm run typecheck", 5);
    if (has("build")) await run("build", "npm run build", 8);
  } else if (fs.existsSync(path.join(folder, "Cargo.toml"))) await run("tests", "cargo test", 12);
  else if (fs.existsSync(path.join(folder, "go.mod"))) await run("tests", "go test ./...", 8);
  else if (
    fs.existsSync(path.join(folder, "pyproject.toml")) &&
    (fs.existsSync(path.join(folder, "tests")) || fs.existsSync(path.join(folder, "test")))
  )
    await run("tests", "python -m pytest -q", 8);
  if (signal.aborted) throw new Stopped();
  r.checks = checks;
  doing(e, `Round ${r.n}: looking at the page it built`);
  checks.push(...(await lookAtPages(e, r, folder, pkg, outputs).catch((): LoopCheck[] => [])));
  if (signal.aborted) throw new Stopped();
  e.outputs = outputs;
  if (browserTrail(e, r, folder).length) e.mine.looked = true;
  tickByChecks(e, r);
  save(e);
}
