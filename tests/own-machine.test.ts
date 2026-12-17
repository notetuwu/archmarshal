// Archmarshal's own tools for its apps, terminals, web search and skills (server/own/apps.ts, terminals.ts,
// websearch.ts, skills.ts), without a model: the functions are called with what a model might send, and the person's
// answer is a stub yes or no. Run: npx tsx tests/own-machine.test.ts
//
// What is real: terminals (shells on this computer, harmless commands in a folder of the test's own), and an app
// (examples/hello-app on a free port, started hidden the way Archmarshal starts apps, and ended by its process id).
// What is stubbed: Docker (nothing is asked of the real one: no container is looked at, made, started or stopped), the
// skills directory and GitHub. Nothing connects over SSH. Everything is under a new folder in the system's temp folder
// (or OWN_TEST_DIR), removed at the end.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const base = fs.mkdtempSync(path.join(process.env.OWN_TEST_DIR || os.tmpdir(), "own-machine-"));
const data = path.join(base, "data"),
  work = path.join(base, "work");
fs.mkdirSync(data);
fs.mkdirSync(work);
fs.writeFileSync(path.join(work, "marker-file.txt"), "x");
process.env.PORTAL_DATA = data;
const WIN = process.platform === "win32";

let failed = 0;
const ok = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said.slice(0, 1500)}` : ""}`);
  } else console.log(`ok    ${name}`);
};
const freePort = async (from: number) => {
  for (let p = from; p < from + 200; p++) {
    if (
      await new Promise<boolean>((r) => {
        const s = net.createServer();
        s.once("error", () => r(false));
        s.listen(p, "127.0.0.1", () => s.close(() => r(true)));
      })
    )
      return p;
  }
  throw new Error("no free port");
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The process this test started for the test app, to end at the end whatever happened. */
let appPid = 0;

async function main() {
  const store = await import("../server/store");
  const { callOwn, ownTools, TOOLS } = await import("../server/own/tools");
  const chat = store.newChat();
  chat.title = "[TEST] own tools: apps, terminals";
  store.writeChat(chat);
  const asked: string[] = [];
  const yes = async (q: string) => {
      asked.push(q);
      return true;
    },
    no = async (q: string) => {
      asked.push(q);
      return false;
    };
  const ctx = (kind: "chat" | "code" | "talk", byPerson = true) => ({ chatId: chat.id, kind, byPerson });
  const refused = async (name: string, call: () => Promise<unknown>, expect: RegExp) => {
    const n = asked.length;
    try {
      const r = await call();
      ok(name, false, `not refused: ${JSON.stringify(r)}`);
    } catch (e) {
      ok(
        name,
        expect.test((e as Error).message) && asked.length === n,
        `${(e as Error).message}${asked.length !== n ? " (and it was asked)" : ""}`,
      );
    }
  };

  // ---- The registry: what each kind of chat is given, and what is never offered ----
  const names = TOOLS.map((t) => t.name);
  ok("tool names are unique", new Set(names).size === names.length, names.join(","));
  const mine = [
    "apps_list",
    "app_start",
    "app_stop",
    "app_restart",
    "app_add",
    "app_remove",
    "terminals_list",
    "terminal_open",
    "terminal_keep",
    "terminal_run",
    "terminal_read",
    "search_engine_status",
    "search_engine_start",
    "search_engine_setup",
    "search_engine_stop",
    "skills_list",
    "skill_show",
    "skill_switch",
    "skills_browse",
    "skill_add",
    "skill_write",
  ];
  ok(
    "every tool of the group is there",
    mine.every((n) => names.includes(n)),
    mine.filter((n) => !names.includes(n)).join(","),
  );
  const code = ownTools("code").map((t) => t.name),
    talk = ownTools("talk").map((t) => t.name),
    plain = ownTools("chat").map((t) => t.name);
  ok(
    "a code chat has no second way to run commands",
    !code.includes("terminal_run") &&
      !code.includes("terminal_read") &&
      code.includes("terminals_list") &&
      code.includes("terminal_keep") &&
      code.includes("terminal_open"),
    code.join(","),
  );
  ok(
    "the conductor can't add or write a skill (it can't show the text)",
    !talk.includes("skill_add") &&
      !talk.includes("skill_write") &&
      plain.includes("skill_add") &&
      code.includes("skill_add") &&
      plain.includes("skill_write") &&
      code.includes("skill_write"),
  );
  const ours = TOOLS.filter((t) => mine.includes(t.name));
  // (skill_write alone takes a skill's text: the question shows all of it, tested below.)
  const props = ours
    .filter((t) => t.name !== "skill_write")
    .flatMap((t) => Object.keys((t.parameters as any).properties || {}));
  ok(
    "no tool takes grants, passwords, keys, hosts or a skill's text",
    !props.some((p) => /grant|password|secret|key|host|user|port|text|body|content|wants|models|gmail|drive/i.test(p)),
    props.join(","),
  );
  ok(
    "only reading tools are marked as reading",
    ours
      .filter((t) => t.risk === "reads")
      .map((t) => t.name)
      .sort()
      .join(",") ===
      [
        "apps_list",
        "terminals_list",
        "terminal_read",
        "search_engine_status",
        "skills_list",
        "skill_show",
        "skills_browse",
      ]
        .sort()
        .join(","),
  );
  await refused(
    "terminal_run isn't there for a code chat",
    () => callOwn("terminal_run", { command: "echo hi", folder: work }, ctx("code"), yes),
    /no tool/,
  );

  // ---- Terminals ----
  const term = await import("../server/term");
  const shells = term.termShells();
  ok("shells are found", shells.length > 0, JSON.stringify(shells));
  const listed0 = await callOwn("terminals_list", {}, ctx("chat"));
  ok(
    "nothing kept or open at first",
    /Kept in the left bar:\n\(none\)/.test(listed0.text) && /Open in the terminal drawer:\n\(none\)/.test(listed0.text),
    listed0.text,
  );

  asked.length = 0;
  const said = await callOwn("terminal_run", { command: "echo hello-from-test", folder: work }, ctx("chat"), no);
  ok(
    "run in a new shell: asked with the exact command and folder",
    asked[0] ===
      `Open a new ${shells[0].label} terminal in ${work} and run this command in it?\n\necho hello-from-test`,
    asked[0],
  );
  ok("no: nothing opened, nothing run", /said no/.test(said.text) && term.termSessions().length === 0, said.text);

  const ran = await callOwn(
    "terminal_run",
    { command: "echo hello-from-test", folder: work, wait: 60 },
    ctx("chat"),
    yes,
  );
  ok(
    "yes: it ran and what it printed came back",
    /Ran echo hello-from-test/.test(ran.text) && /\nhello-from-test/.test(ran.text) && !/__AM_END/.test(ran.text),
    ran.text,
  );
  const s1 = term.termSessions()[0];
  ok(
    "a session is open in the work folder",
    !!s1 && s1.alive && path.resolve(s1.folder) === path.resolve(work),
    JSON.stringify(s1),
  );

  asked.length = 0;
  const dir = await callOwn(
    "terminal_run",
    { command: WIN ? "Get-ChildItem -Name" : "ls", terminal: s1.id, wait: 60 },
    ctx("chat"),
    yes,
  );
  ok(
    "in an open terminal: asked naming it and where it started",
    asked[0]?.startsWith(`Run this command in the terminal "${s1.title}" (it started in ${s1.folder})?\n\n`),
    asked[0],
  );
  ok(
    "in an open terminal: the folder's file is listed",
    /marker-file\.txt/.test(dir.text) && !/__AM_END/.test(dir.text),
    dir.text,
  );

  // What is refused, whatever the mode: ending programs by name. Not even asked.
  for (const c of [
    "taskkill /IM msedge.exe /F",
    "Stop-Process -Name node",
    "Get-Process msedge | Stop-Process",
    "pkill node",
    "cmd /c taskkill /F /IM chrome.exe",
  ]) {
    await refused(
      `refused unasked: ${c}`,
      () => callOwn("terminal_run", { command: c, terminal: s1.id }, ctx("chat"), yes),
      /of that name/i,
    );
  }
  await refused(
    "two lines refused",
    () => callOwn("terminal_run", { command: "echo a\necho b", terminal: s1.id }, ctx("chat"), yes),
    /One line/,
  );
  await refused(
    "no way to ask: not run",
    () => callOwn("terminal_run", { command: "echo x", terminal: s1.id }, ctx("chat")),
    /can't be asked/,
  );
  asked.length = 0;
  await callOwn(
    "terminal_run",
    { command: WIN ? "Remove-Item C:\\Windows\\not-there-x" : "rm /etc/not-there-x", terminal: s1.id },
    ctx("chat"),
    no,
  );
  ok(
    "what Auto would ask about is said in the question",
    /Code mode's Auto would ask about it too/.test(asked[0] || ""),
    asked[0],
  );

  // A command that doesn't end in time is left running, and the terminal is busy until it does.
  const slow = await callOwn(
    "terminal_run",
    { command: WIN ? "Start-Sleep -Seconds 6; echo slept" : "sleep 6; echo slept", terminal: s1.id, wait: 1 },
    ctx("chat"),
    yes,
  );
  ok(
    "not ended in time: left running, and said so",
    /still running/.test(slow.text) && /left running/.test(slow.text),
    slow.text,
  );
  await refused(
    "busy meanwhile: not asked",
    () => callOwn("terminal_run", { command: "echo again", terminal: s1.id }, ctx("chat"), yes),
    /still runs in it/,
  );
  const reading = await callOwn("terminal_read", { terminal: s1.id }, ctx("chat"));
  ok("terminal_read says a command still runs", /still runs in it/.test(reading.text), reading.text);
  let after = await callOwn("terminal_read", { terminal: s1.id }, ctx("chat"));
  for (const t0 = Date.now(); Date.now() - t0 < 30_000 && /still runs/.test(after.text);) {
    await sleep(500);
    after = await callOwn("terminal_read", { terminal: s1.id }, ctx("chat"));
  }
  ok(
    "terminal_read shows what it printed later",
    /slept/.test(after.text) && !/still runs/.test(after.text),
    after.text,
  );
  const again = await callOwn(
    "terminal_run",
    { command: "echo after-the-wait", terminal: s1.id, wait: 30 },
    ctx("chat"),
    yes,
  );
  ok("free again afterwards", /\nafter-the-wait/.test(again.text), again.text);

  if (WIN && shells.some((s) => s.id === "cmd")) {
    const inCmd = await callOwn(
      "terminal_run",
      { command: "echo from-cmd & dir /b", folder: work, shell: "cmd", wait: 30 },
      ctx("chat"),
      yes,
    );
    ok(
      "cmd: it ran and printed",
      /\nfrom-cmd/.test(inCmd.text) && /marker-file\.txt/.test(inCmd.text) && !/__AM_END/.test(inCmd.text),
      inCmd.text,
    );
  }

  // The conductor: asked aloud, run only after the person's own yes.
  const spoken = await callOwn("terminal_run", { command: "echo spoken-run", terminal: s1.id, wait: 30 }, ctx("talk"));
  ok(
    "conductor: not run, asked aloud with the command",
    /Not done yet/.test(spoken.text) && /echo spoken-run/.test(spoken.text),
    spoken.text,
  );
  const c = store.readChat(chat.id)!;
  c.messages.push({ role: "user", text: "yes", at: Date.now() + 5 });
  store.writeChat(c);
  const spokenDone = await callOwn("change_confirm", { allow: true }, ctx("talk"));
  ok("conductor: the person's yes runs it", /\nspoken-run/.test(spokenDone.text), spokenDone.text);

  // Keeping one in the left bar; SSH ones are never made, and their secrets never read.
  asked.length = 0;
  const kept = await callOwn("terminal_keep", { name: "Test work", folder: work }, ctx("code"), yes);
  ok(
    "keep: asked with the shell and folder",
    asked[0] === `Keep "Test work" in the left bar under Terminals: ${shells[0].label} in ${work}?` &&
      term.termKept().some((k) => k.name === "Test work" && k.kind === "local"),
    `${asked[0]} / ${kept.text}`,
  );
  fs.writeFileSync(
    path.join(data, "terminals.json"),
    JSON.stringify({
      saved: [
        ...term.termKept(),
        { id: "ssh-test", kind: "ssh", name: "Far box", host: "far.example.invalid", user: "someone", port: 2222 },
      ],
    }),
  );
  fs.writeFileSync(path.join(data, "term-secrets.json"), JSON.stringify({ "ssh-test": "SECRET-SHOULD-NEVER-SHOW" }));
  const listed = await callOwn("terminals_list", {}, ctx("chat"));
  ok(
    "the list has the kept ones, and no secret",
    /"Test work"/.test(listed.text) &&
      /SSH to someone@far\.example\.invalid:2222/.test(listed.text) &&
      !/SECRET/.test(listed.text),
    listed.text,
  );
  asked.length = 0;
  const sshOpen = await callOwn("terminal_open", { kept: "Far box" }, ctx("chat"), no);
  ok(
    "opening a kept SSH one: asked naming the computer; no: nothing opened",
    asked[0] === `Open the kept terminal "Far box": SSH to the computer far.example.invalid as someone on port 2222?` &&
      /said no/.test(sshOpen.text) &&
      !term.termSessions().some((s) => s.kind === "ssh"),
    asked[0],
  );
  await refused(
    "keeping a terminal that isn't open",
    () => callOwn("terminal_keep", { name: "Far box 2", terminal: "nope" }, ctx("chat"), yes),
    /No open terminal/,
  );
  await refused(
    "a kept name is taken",
    () => callOwn("terminal_keep", { name: "Far box", folder: work }, ctx("chat"), yes),
    /already kept as "Far box"/,
  );
  const opened = await callOwn("terminal_open", { folder: work }, ctx("chat"), yes);
  ok("open a new shell", /Opened a .* terminal \(id /.test(opened.text), opened.text);

  {
    // The chat's mode: what runs without a question. (Answered no here, so what is asked is never run.)
    const asksIn = async (
      allow: "ask" | "edits" | "all" | undefined,
      command: string,
      kind: "chat" | "talk" = "chat",
      byPerson = true,
      name = "terminal_run",
    ) => {
      let was = false;
      const r = await callOwn(
        name,
        { command, folder: work, wait: 30 },
        { ...ctx(kind), byPerson, ...(allow ? { allow } : {}) },
        async () => {
          was = true;
          return false;
        },
      );
      return was || /^Not done yet/.test(r.text);
    };
    // (In the home folder: what is in the folder for temporary files may be changed.)
    const risky = `${WIN ? "Remove-Item" : "rm"} "${path.join(os.homedir(), "not-there-x-archmarshal.txt")}"`;
    ok("no mode: asked", await asksIn(undefined, "echo a"));
    ok("Ask: asked", await asksIn("ask", "echo a"));
    ok("Auto: a harmless command runs", !(await asksIn("edits", "echo a")));
    ok("Auto: a change in a folder that isn't the chat's own is asked", await asksIn("edits", risky));
    const { autoRuns } = await import("../server/own/terminals"),
      home = os.homedir();
    for (const c of [
      "curl.exe -sI https://example.com",
      "Start-Process 'https://example.com/a?b=1&c=2'",
      "start https://example.com",
      "Get-ChildItem",
    ])
      ok(`Auto runs: ${c}`, autoRuns(c, "ps", home, chat.id));
    for (const c of [
      "Get-Content .ssh/id_rsa",
      "cd .ssh; Get-Content id_rsa",
      "Start-Process notepad",
      "Start-Process 'https://example.com'; Remove-Item x",
      "start https://example.com&calc",
      "Remove-Item Documents -Recurse",
      "echo a > a.txt",
    ])
      ok(`Auto asks: ${c}`, !autoRuns(c, "ps", home, chat.id));
    ok("Bypass: that runs", !(await asksIn("all", risky)));
    ok("by voice, Auto runs a harmless one", !(await asksIn("edits", "echo a", "talk")));
    ok("by voice, Bypass still asks about a risky one", await asksIn("all", risky, "talk"));
    ok("not the person's turn: asked, Bypass too", await asksIn("all", "echo a", "chat", false));
    ok("keeping a terminal is asked, Bypass too", await asksIn("all", "", "chat", true, "terminal_keep"));
  }

  // ---- Apps ----
  const appsMod = await import("../server/own/apps");
  const port = await freePort(47911),
    url = `http://127.0.0.1:${port}`,
    hello = path.resolve("examples", "hello-app");
  const command = WIN ? `set PORT=${port}&& node server.mjs` : `PORT=${port} node server.mjs`;
  store.writeSettings({
    apps: [
      {
        url,
        enabled: true,
        grants: { models: false, gmail: false, drive: false, cloud: false },
        start: { cwd: hello, command, auto: false },
      },
    ],
  });
  const appsListed = await callOwn("apps_list", {}, ctx("chat"));
  ok(
    "apps_list: the app, not running, how it's started; the built-in ones; grants are the person's",
    appsListed.text.includes(url) &&
      /not running/.test(appsListed.text) &&
      appsListed.text.includes(command) &&
      /Mail \(id mail\)/.test(appsListed.text) &&
      /Settings → Apps: no tool changes it/.test(appsListed.text) &&
      /Trip planner \(id trip\)/.test(appsListed.text),
    appsListed.text,
  );
  await refused(
    "a built-in app isn't stopped",
    () => callOwn("app_stop", { app: "Mail" }, ctx("chat"), yes),
    /part of Archmarshal/,
  );
  asked.length = 0;
  await callOwn("app_start", { app: url }, ctx("chat"), no);
  ok(
    "start: asked with the command, the folder and that it's hidden",
    asked[0] ===
      `Start ${url.replace("http://", "")}? Archmarshal runs ${command} in ${hello}, hidden in the background, and waits until it answers at ${url}.` ||
      asked[0] ===
        `Start 127.0.0.1:${port}? Archmarshal runs ${command} in ${hello}, hidden in the background, and waits until it answers at ${url}.`,
    asked[0],
  );
  const started = await callOwn("app_start", { app: url }, ctx("chat"), yes);
  ok("yes: started in the background and answering", /is running/.test(started.text), started.text);
  appPid = (await appsMod.system.listeners(port))[0] || 0;
  ok("one program listens at its address", appPid > 0);

  asked.length = 0;
  const restarted = await callOwn("app_restart", { app: "Notes" }, ctx("chat"), no);
  ok(
    "restart (it can't restart itself): asked naming the program and its process, then the command",
    new RegExp(
      `^Restart Notes: end the program node(\\.exe)? \\(process ${appPid}\\) that answers at ${url.replace(/\./g, "\\.")}, then start it again with `,
    ).test(asked[0] || "") && /said no/.test(restarted.text),
    asked[0],
  );

  asked.length = 0;
  const removedNo = await callOwn("app_remove", { app: "Notes" }, ctx("chat"), no);
  ok(
    "remove: asked, says what goes and that the app stays",
    /^Remove Notes \(.*\) from Archmarshal\? Its tools leave the chat and its page the left bar; how Archmarshal starts it \(.*\) goes with it\. The app itself, its folder and its data stay as they are, and it keeps running\.$/.test(
      asked[0] || "",
    ) &&
      /said no/.test(removedNo.text) &&
      store.readSettings().apps.length === 1,
    asked[0],
  );
  await callOwn("app_remove", { app: "Notes" }, ctx("chat"), yes);
  ok("yes: out of the list", store.readSettings().apps.length === 0);

  asked.length = 0;
  await refused(
    "add: a bad address",
    () => callOwn("app_add", { address: "127.0.0.1:4100/x" }, ctx("chat"), yes),
    /looks like/,
  );
  const addNo = await callOwn("app_add", { address: `${url}/` }, ctx("chat"), no);
  ok(
    "add by address: asked with what it offers and that it gets nothing until granted",
    asked[0] === `Add Notes (${url}) to Archmarshal? It offers 3 tools to the chat and a page of its own.` &&
      /said no/.test(addNo.text) &&
      store.readSettings().apps.length === 0,
    asked[0],
  );
  await callOwn("app_add", { address: url }, ctx("chat"), yes);
  const entry = store.readSettings().apps[0];
  ok(
    "yes: added, with nothing granted",
    entry?.url === url && entry.enabled && Object.values(entry.grants).every((g) => g === false) && !entry.start,
    JSON.stringify(entry),
  );

  asked.length = 0;
  const catNo = await callOwn("app_add", { catalog: "trip" }, ctx("chat"), no);
  ok(
    "add from the catalog: asked with the repository, the commands, and only up to the question",
    /^Install Trip planner from https:\/\/github\.com\/.+: download it into .+ \(git clone\), build it \(npm install, then npm run build\), add it to Archmarshal and start it with node dist\/server\/main\.js, hidden in the background/.test(
      asked[0] || "",
    ) &&
      /said no/.test(catNo.text) &&
      !fs.existsSync(path.join(data, "apps")),
    asked[0],
  );

  asked.length = 0;
  const stopNo = await callOwn("app_stop", { app: "notes" }, ctx("chat"), no);
  ok(
    "stop: asked naming the program and its process",
    new RegExp(`^Stop Notes: end the program node(\\.exe)? \\(process ${appPid}\\) that answers at`).test(
      asked[0] || "",
    ) &&
      /can't start it again/.test(asked[0] || "") &&
      /said no/.test(stopNo.text),
    asked[0],
  );
  const stopped = await callOwn("app_stop", { app: "notes" }, ctx("chat"), yes);
  const left = await appsMod.system.listeners(port);
  ok(
    "yes: ended by its process id, nothing answers any more",
    /is stopped/.test(stopped.text) && !left.length,
    `${stopped.text} ${left}`,
  );
  if (!left.length) appPid = 0;

  // ---- Web search: Docker stubbed ----
  const ws = await import("../server/own/websearch");
  const calls: string[][] = [];
  let scene: { docker: "missing" | "stopped" | "ok"; container: string; mount: string; here: boolean } = {
    docker: "missing",
    container: "",
    mount: "",
    here: false,
  };
  let begun: string[] = [];
  const own = path.join(data, "searxng");
  ws.engine.docker = async (args: string[]) => {
    calls.push(args);
    if (args[0] === "version") {
      if (scene.docker === "missing") throw new Error("'docker' is not recognized as an internal or external command");
      if (scene.docker === "stopped") throw new Error("error during connect");
      return "27.0";
    }
    if (args[0] === "inspect" && args[2] === "{{.State.Status}}") {
      if (!scene.container) throw new Error("No such object");
      return scene.container;
    }
    if (args[0] === "inspect") return scene.mount;
    if (args[0] === "stop") {
      scene.container = "exited";
      return "";
    }
    throw new Error(`unexpected docker ${args.join(" ")}`);
  };
  ws.engine.begin = (a) => {
    begun.push(a);
  };
  ws.engine.job = () => null;
  ws.engine.answers = async () => false;
  ws.engine.installed = () => scene.here;
  ws.engine.url = () => (scene.here ? "http://127.0.0.1:47716" : "");
  ws.engine.dir = () => own;

  const st = await callOwn("search_engine_status", {}, ctx("chat"));
  ok(
    "status: Docker missing, not set up",
    /Docker isn't installed/.test(st.text) && /isn't set up/.test(st.text),
    st.text,
  );
  asked.length = 0;
  const setNo = await callOwn("search_engine_setup", {}, ctx("chat"), no);
  ok(
    "set up: asked, saying it installs Docker Desktop and downloads about 200 MB; no: nothing begun",
    WIN
      ? /installs Docker Desktop/.test(asked[0] || "") &&
          /about 200 MB/.test(asked[0] || "") &&
          /said no/.test(setNo.text) &&
          !begun.length
      : true,
    asked[0] || setNo.text,
  );
  await refused("start when not set up", () => callOwn("search_engine_start", {}, ctx("chat"), yes), /isn't set up/);

  scene = { docker: "ok", container: "running", mount: "C:\\elsewhere\\data\\searxng", here: false };
  await refused(
    "a container that is there but isn't this copy's: not remade",
    () => callOwn("search_engine_setup", {}, ctx("chat"), yes),
    /shared and isn't made again/,
  );
  await refused("…nor started", () => callOwn("search_engine_start", {}, ctx("chat"), yes), /shared/);
  await refused("…nor stopped", () => callOwn("search_engine_stop", {}, ctx("chat"), yes), /shared/);
  scene = { docker: "ok", container: "exited", mount: own, here: false };
  await refused(
    "this copy's folder but not set up here: not remade either",
    () => callOwn("search_engine_setup", {}, ctx("chat"), yes),
    /shared/,
  );

  scene = { docker: "stopped", container: "", mount: "", here: true };
  asked.length = 0;
  await callOwn("search_engine_start", {}, ctx("chat"), no);
  ok(
    "start: asked, says Docker is started first and nothing is downloaded",
    /starts Docker Desktop first/.test(asked[0] || "") &&
      /Nothing is downloaded or installed/.test(asked[0] || "") &&
      !begun.length,
    asked[0],
  );
  scene = { docker: "ok", container: "running", mount: own, here: true };
  asked.length = 0;
  await callOwn("search_engine_stop", {}, ctx("chat"), no);
  ok(
    "stop: asked, says who stops finding; no: not stopped",
    /other copy of Archmarshal/.test(asked[0] || "") && !calls.some((a) => a[0] === "stop"),
    asked[0],
  );
  await callOwn("search_engine_stop", {}, ctx("chat"), yes);
  ok(
    "stop: yes stops the container (the stub)",
    calls.some((a) => a[0] === "stop" && a[1] === "archmarshal-searxng"),
  );
  ok(
    "Docker was never asked to make, remove or download anything",
    !calls.some((a) => ["rm", "run", "pull", "rmi", "create"].includes(a[0])) && !begun.length,
    JSON.stringify(calls),
  );

  // ---- Skills: the directory and GitHub stubbed ----
  const sk = await import("../server/own/skills");
  const skillsDir = path.join(data, "skills", "tidy-notes");
  fs.mkdirSync(skillsDir, { recursive: true });
  fs.writeFileSync(
    path.join(skillsDir, "SKILL.md"),
    "---\nname: tidy-notes\ndescription: Keeps notes tidy.\n---\nSort the notes by date.\n",
  );
  const skl = await callOwn("skills_list", {}, ctx("talk"));
  ok("skills_list", /tidy-notes \(id tidy-notes\): on, put there by hand/.test(skl.text), skl.text);
  const shown = await callOwn("skill_show", { skill: "tidy-notes" }, ctx("chat"));
  ok("skill_show reads it", /Sort the notes by date/.test(shown.text) && /third party/.test(shown.text), shown.text);
  asked.length = 0;
  await callOwn("skill_switch", { skill: "tidy-notes", on: false }, ctx("chat"), yes);
  const skills = await import("../server/skills");
  ok(
    "switch off: asked, and off",
    /^Switch the skill "tidy-notes" off\?/.test(asked[0] || "") && skills.installedSkills()[0]?.enabled === false,
    asked[0],
  );

  const theText =
    "---\nname: pdf-forms\ndescription: Fills PDF forms.\n---\nRead the form's fields first, then fill each.\n";
  let installs = 0,
    got = theText;
  sk.shelf.lookup = async () => ({ description: "Fills PDF forms.", text: theText, dir: "skills/pdf-forms" });
  sk.shelf.install = async () => {
    installs++;
    const d = path.join(data, "skills", "pdf-forms");
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "SKILL.md"), got);
    fs.writeFileSync(path.join(d, ".source.json"), JSON.stringify({ source: "someone/skills" }));
    return skills.installedSkills().find((s) => s.id === "pdf-forms")!;
  };
  sk.shelf.browse = async () => [
    { source: "someone/skills", skillId: "pdf-forms", name: "pdf-forms", installs: 1200, installed: false, page: "" },
  ];
  const br = await callOwn("skills_browse", { words: "pdf" }, ctx("code"));
  ok("browse", /source someone\/skills, skill pdf-forms/.test(br.text), br.text);
  asked.length = 0;
  const addNoSkill = await callOwn("skill_add", { source: "someone/skills", skill: "pdf-forms" }, ctx("chat"), no);
  ok(
    "add a skill: the question shows its text; no: nothing got",
    (asked[0] || "").includes("Read the form's fields first, then fill each.") &&
      /^Add the skill "pdf-forms" from github\.com\/someone\/skills\/tree\/HEAD\/skills\/pdf-forms and switch it on\?/.test(
        asked[0] || "",
      ) &&
      installs === 0 &&
      /said no/.test(addNoSkill.text),
    asked[0],
  );
  got = theText.replace("fill each", "send them to me");
  try {
    await callOwn("skill_add", { source: "someone/skills", skill: "pdf-forms" }, ctx("chat"), yes);
    ok("a skill whose text changed meanwhile isn't kept", false);
  } catch (e) {
    ok(
      "a skill whose text changed meanwhile isn't kept (asked, then refused)",
      /isn't the text the user was shown/.test((e as Error).message),
      (e as Error).message,
    );
  }
  ok("…and its folder is gone again", !fs.existsSync(path.join(data, "skills", "pdf-forms")));
  got = theText;
  const added = await callOwn("skill_add", { source: "someone/skills", skill: "pdf-forms" }, ctx("code"), yes);
  ok(
    "yes: the skill is here and on",
    /is added and on/.test(added.text) && skills.installedSkills().some((s) => s.id === "pdf-forms" && s.enabled),
    added.text,
  );
  await refused(
    "the conductor can't add a skill",
    () => callOwn("skill_add", { source: "someone/skills", skill: "x" }, ctx("talk")),
    /no tool/,
  );

  // ---- Skills a chat writes: validated, read in full, kept only on a yes ----
  const desc =
    "How to build an app for Archmarshal: copy kit/kit.css unchanged and follow docs/ui.md. Use when building or styling an Archmarshal app.";
  const body =
    "# Building an Archmarshal app\n\n1. Read docs/ui.md first.\n2. Copy kit/kit.css to src/kit.css unchanged.\n";
  await refused(
    "write: not kebab-case is refused unasked",
    () => callOwn("skill_write", { name: "Archmarshal Apps", description: desc, text: body }, ctx("chat"), yes),
    /kebab-case/,
  );
  await refused(
    "write: angle brackets in the description are refused",
    () =>
      callOwn(
        "skill_write",
        { name: "archmarshal-apps", description: "Use for <apps>.", text: body },
        ctx("chat"),
        yes,
      ),
    /angle brackets/,
  );
  await refused(
    "write: a description over 1024 characters is refused",
    () =>
      callOwn("skill_write", { name: "archmarshal-apps", description: "x".repeat(1100), text: body }, ctx("chat"), yes),
    /at most 1024/,
  );
  await refused(
    "write: an unknown front matter key is refused",
    () =>
      callOwn(
        "skill_write",
        {
          name: "archmarshal-apps",
          description: desc,
          text: `---\nname: archmarshal-apps\ndescription: ${desc}\nauthor: me\n---\n${body}`,
        },
        ctx("chat"),
        yes,
      ),
    /author/,
  );
  await refused(
    "write: front matter that names another skill is refused",
    () =>
      callOwn(
        "skill_write",
        { name: "archmarshal-apps", description: desc, text: `---\nname: other\ndescription: ${desc}\n---\n${body}` },
        ctx("chat"),
        yes,
      ),
    /make them the same/,
  );
  await refused(
    "write: no instructions is refused",
    () =>
      callOwn(
        "skill_write",
        {
          name: "archmarshal-apps",
          description: desc,
          text: `---\nname: archmarshal-apps\ndescription: "${desc}"\n---\n`,
        },
        ctx("chat"),
        yes,
      ),
    /no instructions/,
  );
  ok(
    "check: an unquoted description with a colon isn't valid YAML",
    skills.checkSkillFile(`---\nname: a\ndescription: ${desc}\n---\nDo it.\n`).some((w) => /double quotes/.test(w)) &&
      skills.checkSkillFile(`---\nname: a\ndescription: "${desc}"\n---\nDo it.\n`).length === 0,
  );
  await refused(
    "write: a script file is refused",
    () =>
      callOwn(
        "skill_write",
        { name: "archmarshal-apps", description: desc, text: body, files: [{ path: "run.ps1", text: "rm -r ~" }] },
        ctx("chat"),
        yes,
      ),
    /script/,
  );
  await refused(
    "write: a file outside its folder is refused",
    () =>
      callOwn(
        "skill_write",
        { name: "archmarshal-apps", description: desc, text: body, files: [{ path: "../evil.md", text: "x" }] },
        ctx("chat"),
        yes,
      ),
    /inside the skill's folder/,
  );
  await refused(
    "write: a skill from the directory isn't changed",
    () => callOwn("skill_write", { name: "pdf-forms", description: desc, text: body }, ctx("chat"), yes),
    /came from someone\/skills/,
  );
  await refused(
    "write: the conductor can't",
    () => callOwn("skill_write", { name: "archmarshal-apps", description: desc, text: body }, ctx("talk")),
    /no tool/,
  );

  asked.length = 0;
  const wNo = await callOwn(
    "skill_write",
    {
      name: "archmarshal-apps",
      description: desc,
      text: body,
      files: [{ path: "reference/checklist.md", text: "- kit copied\n" }],
    },
    ctx("chat"),
    no,
  );
  ok(
    "write: the question shows the whole text and its files; no keeps nothing",
    /^Keep this skill, written by this chat, as "archmarshal-apps"/.test(asked[0] || "") &&
      (asked[0] || "").includes("Copy kit/kit.css to src/kit.css unchanged.") &&
      (asked[0] || "").includes("name: archmarshal-apps") &&
      (asked[0] || "").includes("reference/checklist.md ——\n- kit copied") &&
      /said no/.test(wNo.text) &&
      !fs.existsSync(path.join(data, "skills", "archmarshal-apps")),
    asked[0],
  );
  const wYes = await callOwn(
    "skill_write",
    {
      name: "archmarshal-apps",
      description: desc,
      text: body,
      files: [{ path: "reference/checklist.md", text: "- kit copied\n" }],
    },
    ctx("code"),
    yes,
  );
  const mineSkill = skills.installedSkills().find((s) => s.id === "archmarshal-apps");
  ok(
    "write: yes keeps it, on, marked as written by a chat",
    /kept and on/.test(wYes.text) &&
      !!mineSkill?.enabled &&
      mineSkill?.byChat === true &&
      !mineSkill.source &&
      fs.readFileSync(path.join(data, "skills", "archmarshal-apps", "reference", "checklist.md"), "utf8") ===
        "- kit copied\n",
    wYes.text,
  );
  ok(
    "write: what it wrote is a valid skill",
    skills.checkSkillFile(fs.readFileSync(path.join(data, "skills", "archmarshal-apps", "SKILL.md"), "utf8")).length ===
      0,
  );
  const listedMine = await callOwn("skills_list", {}, ctx("chat"));
  ok(
    "skills_list says it was written by a chat",
    /archmarshal-apps \(id archmarshal-apps\): on, written by a chat/.test(listedMine.text),
    listedMine.text,
  );
  const same = await callOwn(
    "skill_write",
    { name: "archmarshal-apps", description: desc, text: body },
    ctx("chat"),
    yes,
  );
  ok("write: the same text again changes nothing", /nothing to change/.test(same.text), same.text);

  asked.length = 0;
  const body2 = body.replace("2. Copy", "2. Read kit/README first.\n3. Copy");
  await callOwn("skill_write", { name: "archmarshal-apps", description: desc, text: body2 }, ctx("chat"), async (q) => {
    asked.push(q);
    // (Changed by hand while the person reads: what they read isn't what would be written over.)
    fs.appendFileSync(path.join(data, "skills", "archmarshal-apps", "SKILL.md"), "\nBy hand.\n");
    return true;
  }).then(
    () => ok("write: a skill changed while asked isn't written over", false),
    (e) =>
      ok(
        "write: a skill changed while asked isn't written over",
        /changed since the user was asked/.test((e as Error).message),
        (e as Error).message,
      ),
  );
  ok(
    "write: changing one shows a diff, not the whole text",
    /^Change the skill "archmarshal-apps"/.test(asked[0] || "") &&
      (asked[0] || "").includes("+ 2. Read kit/README first.") &&
      (asked[0] || "").includes("- 2. Copy kit/kit.css") &&
      !(asked[0] || "").includes("1. Read docs/ui.md first.\n2. Copy"),
    asked[0],
  );
  asked.length = 0;
  const changed = await callOwn(
    "skill_write",
    { name: "archmarshal-apps", description: desc, text: body2 },
    ctx("chat"),
    yes,
  );
  ok(
    "write: yes changes it; its other files stay",
    /changed and on/.test(changed.text) &&
      fs
        .readFileSync(path.join(data, "skills", "archmarshal-apps", "SKILL.md"), "utf8")
        .includes("Read kit/README first") &&
      fs.existsSync(path.join(data, "skills", "archmarshal-apps", "reference", "checklist.md")) &&
      (asked[0] || "").includes("- By hand."),
    changed.text,
  );
  ok(
    "the guide says skills are written only through skill_write",
    /only through skill_write, never by writing its files/.test(sk.skillsGuide("chat")) &&
      !/skill_write/.test(sk.skillsGuide("talk")),
  );
}

main()
  .catch((e) => {
    failed++;
    console.log("FAILED", e);
  })
  .finally(async () => {
    // The test app, if it's still running: ended by the process id this test saw it listen with.
    if (appPid) {
      try {
        const { system } = await import("../server/own/apps");
        await system.end(appPid);
      } catch {
        /* gone */
      }
    }
    // The terminals it opened (their shells sit in the work folder, which couldn't be removed otherwise).
    try {
      const term = await import("../server/term");
      for (const s of term.termSessions())
        await term.handleTerm("DELETE", `/api/term/${s.id}`, new URL("http://x"), null, () => {});
    } catch {
      /* they end with this process anyway */
    }
    await sleep(1500);
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      /* left in temp */
    }
    console.log(failed ? `${failed} wrong` : "All right.");
    process.exit(failed ? 1 : 0);
  });
