// Where a chat may make a project (server/own/where.ts), and the project tools with their asking (server/own/tools.ts),
// without a model: the functions are called with what a model might send. Run: npx tsx tests/own-projects.test.ts
// Everything it makes is under a new folder in the system's temp folder (or OWN_TEST_DIR), removed again at the end.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = fs.mkdtempSync(path.join(process.env.OWN_TEST_DIR || os.tmpdir(), "own-projects-"));
const data = path.join(base, "data"),
  code = path.join(base, "code");
fs.mkdirSync(data);
fs.mkdirSync(code);
process.env.PORTAL_DATA = data;

let failed = 0;
const ok = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said}` : ""}`);
  }
};

async function main() {
  const { placeOf, badName, Refused } = await import("../server/own/where");
  const refused = (name: string, req: object, around: any, expect: RegExp) => {
    try {
      const p = placeOf(req, around);
      ok(name, false, `allowed: ${JSON.stringify(p)}`);
    } catch (e) {
      ok(name, e instanceof Refused && expect.test((e as Error).message), (e as Error).message);
    }
  };
  const WIN = process.platform === "win32";
  const home = path.join(base, "home"),
    sys = path.join(base, "sys");
  fs.mkdirSync(home);
  fs.mkdirSync(sys);
  const alpha = path.join(code, "alpha"),
    beta = path.join(code, "beta");
  fs.mkdirSync(alpha);
  fs.mkdirSync(path.join(alpha, "src"));
  fs.mkdirSync(beta);
  fs.writeFileSync(path.join(code, "notes.txt"), "a file");
  const around = { projects: [{ id: "p-alpha", name: "Alpha", folder: alpha }], data, home, system: [sys] };

  // ---- The guards ----
  refused("relative path", { folder: "code/x" }, around, /full path/);
  refused("relative parent", { parent: "code", name: "x" }, around, /full path/);
  refused("nothing said", {}, around, /Say which folder/);
  refused("drive root", { folder: path.parse(base).root }, around, /top of a drive/);
  if (WIN) refused("drive without backslash", { folder: "C:x" }, around, /full path/);
  if (WIN) refused("network path", { folder: "\\\\server\\share\\x" }, around, /network/);
  if (WIN) refused("device path", { folder: "\\\\?\\C:\\x" }, around, /network or device/);
  refused("system folder itself", { folder: sys }, around, /system/);
  refused("inside a system folder", { parent: sys, name: "x" }, around, /system/);
  refused("Windows itself", { folder: "C:\\Windows\\x" }, { ...around, system: undefined }, WIN ? /system/ : /./);
  refused("the profile folder", { folder: home }, around, /profile/);
  refused("above the profile folder", { folder: base }, around, /profile|holds/);
  refused("the data folder", { folder: data }, around, /data folder/);
  refused("inside the data folder", { parent: data, name: "projects2" }, around, /data folder/);
  refused("inside a project", { parent: alpha, name: "sub" }, around, /inside the folder of the project "Alpha"/);
  refused(
    "an existing folder inside a project",
    { folder: path.join(alpha, "src") },
    around,
    /inside the folder of the project "Alpha"/,
  );
  refused("holds a project", { folder: code }, around, /holds the folder of the project "Alpha"/);
  refused("a file", { folder: path.join(code, "notes.txt") }, around, /is a file/);
  refused("dot dot out to the data folder", { folder: path.join(code, "..", "data") }, around, /data folder/);
  refused("parent missing", { folder: path.join(code, "nope", "deeper") }, around, /doesn't exist/);
  for (const bad of ["con", "NUL.txt", "a:b", "trail.", "a|b", "what?", "x*", "a\\b", "a/b", "..", "COM1", "lpt9.log"])
    refused(
      `bad name ${JSON.stringify(bad)}`,
      { parent: code, name: bad },
      around,
      /name|isn't a folder|can't be|keeps/,
    );
  refused("bad name in a full path", { folder: path.join(code, "aux") }, around, /keeps for itself/);
  ok("a good name passes", badName("invoices 2027") === "" && badName("trail ") !== "");
  ok(
    "spaces around a name are dropped",
    placeOf({ parent: code, name: " trail " }, around).folder === path.join(code, "trail"),
  );

  const same = placeOf({ folder: alpha + path.sep }, around);
  ok("an existing project's folder answers with it", same.project?.id === "p-alpha", JSON.stringify(same));
  if (WIN)
    ok(
      "an existing project's folder in other capitals",
      placeOf({ folder: alpha.toUpperCase() }, around).project?.id === "p-alpha",
    );
  const fresh = placeOf({ parent: code, name: "invoices" }, around);
  ok(
    "a new folder in the code folder",
    !fresh.exists && fresh.folder === path.join(code, "invoices"),
    JSON.stringify(fresh),
  );
  const dots = placeOf({ folder: path.join(code, "alpha", "..", "gamma") }, around);
  ok("made plain first", dots.folder === path.join(code, "gamma"), dots.folder);
  const there = placeOf({ folder: beta }, around);
  ok("an existing folder that isn't a project", there.exists && !there.project, JSON.stringify(there));

  // ---- The tools, with their asking ----
  const store = await import("../server/store");
  const projects = await import("../server/projects");
  const { callOwn } = await import("../server/own/tools");
  const seed = projects.makeProject(alpha, "Alpha");
  const chat = store.newChat();
  chat.title = "[TEST] own tools";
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

  const listed = await callOwn("projects_list", {}, ctx("chat"));
  ok("the list names the project", listed.text.includes(`"Alpha"`) && listed.text.includes(alpha), listed.text);
  ok(
    "the list offers the code folder first",
    listed.text.split("Where a new one would naturally go:\n")[1]?.startsWith(`- ${code} (1 project there)`),
    listed.text,
  );

  const said = await callOwn("project_make", { parent: code, name: "invoices" }, ctx("chat"), no);
  ok(
    "asked with the exact folder and name",
    asked[0] === `Make the folder ${path.join(code, "invoices")} and a project "invoices" on it?`,
    asked[0],
  );
  ok("no: nothing made", !fs.existsSync(path.join(code, "invoices")) && /said no/.test(said.text), said.text);

  const made = await callOwn("project_make", { parent: code, name: "invoices" }, ctx("code"), yes);
  ok(
    "yes: the folder is there, empty",
    fs.existsSync(path.join(code, "invoices")) && fs.readdirSync(path.join(code, "invoices")).length === 0,
  );
  const inv = projects.projectList().find((p) => p.name === "invoices");
  ok(
    "yes: the project is there",
    !!inv && inv.folder === path.join(code, "invoices") && made.made?.id === inv.id,
    made.text,
  );

  asked.length = 0;
  const again = await callOwn("project_make", { folder: path.join(code, "invoices") }, ctx("chat"), yes);
  ok(
    "a folder that is a project: that one, nothing asked",
    again.made?.id === inv?.id && asked.length === 0,
    again.text,
  );

  const onBeta = await callOwn("project_make", { folder: beta, name: "Beta things" }, ctx("chat"), yes);
  ok(
    "an existing folder: asked as such",
    asked[0] === `Make a project "Beta things" on the folder ${beta}?` && onBeta.made?.name === "Beta things",
    asked[0],
  );

  try {
    await callOwn("project_make", { parent: alpha, name: "nested" }, ctx("chat"), yes);
    ok("nested refused", false);
  } catch (e) {
    ok(
      "nested refused before asking",
      /inside the folder of the project "Alpha"/.test((e as Error).message) &&
        !fs.existsSync(path.join(alpha, "nested")),
      (e as Error).message,
    );
  }
  try {
    await callOwn("project_make", { parent: code, name: "x" }, ctx("chat"));
    ok("no way to ask: refused", false);
  } catch (e) {
    ok(
      "no way to ask: refused, nothing made",
      /can't be asked/.test((e as Error).message) && !fs.existsSync(path.join(code, "x")),
      (e as Error).message,
    );
  }

  asked.length = 0;
  const renamed = await callOwn("project_rename", { project: "invoices", name: "Invoices 2027" }, ctx("chat"), yes);
  ok(
    "rename asks and renames",
    asked[0] === `Rename the project "invoices" to "Invoices 2027"?` &&
      projects.readProject(inv!.id)?.name === "Invoices 2027",
    renamed.text,
  );
  const chats = await callOwn("project_chats", { project: "Alpha" }, ctx("chat"));
  ok("a project's chats", /has 0 chats/.test(chats.text), chats.text);

  // The conductor: proposed, asked aloud, confirmed only in a later message of the person's.
  const talked = await callOwn("project_make", { parent: code, name: "spoken" }, ctx("talk"));
  ok(
    "conductor: not done, asks aloud",
    /Not done yet/.test(talked.text) &&
      talked.text.includes(path.join(code, "spoken")) &&
      !fs.existsSync(path.join(code, "spoken")),
    talked.text,
  );
  try {
    await callOwn("change_confirm", { allow: true }, ctx("talk"));
    ok("conductor: confirm in the same turn refused", false);
  } catch (e) {
    ok(
      "conductor: confirm before the person answered is refused",
      /hasn't answered/.test((e as Error).message) && !fs.existsSync(path.join(code, "spoken")),
      (e as Error).message,
    );
  }
  const c = store.readChat(chat.id)!;
  c.messages.push({ role: "user", text: "yes", at: Date.now() + 5 });
  store.writeChat(c);
  try {
    await callOwn("change_confirm", { allow: true }, ctx("talk", false));
    ok("conductor: confirm in a turn of news refused", false);
  } catch (e) {
    ok(
      "conductor: confirm in a turn of news refused",
      /news from a task/.test((e as Error).message),
      (e as Error).message,
    );
  }
  const done = await callOwn("change_confirm", { allow: true }, ctx("talk"));
  ok(
    "conductor: the person's yes makes it",
    fs.existsSync(path.join(code, "spoken")) && done.made?.name === "spoken",
    done.text,
  );
  try {
    await callOwn("change_confirm", { allow: true }, ctx("talk"));
    ok("conductor: once", false);
  } catch (e) {
    ok("conductor: nothing waits after", /Nothing waits/.test((e as Error).message));
  }
  try {
    await callOwn("change_confirm", { allow: true }, ctx("chat"), yes);
    ok("change_confirm only for the conductor", false);
  } catch (e) {
    ok("change_confirm only for the conductor", /no tool/.test((e as Error).message));
  }
  void seed;
}

main()
  .catch((e) => {
    failed++;
    console.log("FAILED", e);
  })
  .finally(() => {
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      /* left in temp */
    }
    console.log(failed ? `${failed} wrong` : "All right.");
    process.exit(failed ? 1 : 0);
  });
