// The chats' group of Archmarshal's own tools (server/own/chats/), with their asking, without a page: the functions
// are called with what a model might send, and the person's answer is a stub. Run: npx tsx tests/own-chats.test.ts
// Everything it makes is under a new folder in the system's temp folder (or OWN_TEST_DIR), removed again at the end.
// With OWN_TEST_MODEL (a model id, e.g. claude-code::haiku) it also starts, messages and stops real chats: a few
// short turns of that model. Without it, only what needs no model is checked.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = fs.mkdtempSync(path.join(process.env.OWN_TEST_DIR || os.tmpdir(), "own-chats-"));
const data = path.join(base, "data"),
  code = path.join(base, "code");
fs.mkdirSync(data);
fs.mkdirSync(code);
process.env.PORTAL_DATA = data;
const MODEL = process.env.OWN_TEST_MODEL || "";

let failed = 0;
const ok = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said}` : ""}`);
  }
};

async function main() {
  const store = await import("../server/store");
  const projects = await import("../server/projects");
  const runs = await import("../server/runs");
  const { callOwn, ownTools } = await import("../server/own/tools");
  const asked: string[] = [];
  const yes = async (q: string) => {
      asked.push(q);
      return true;
    },
    no = async (q: string) => {
      asked.push(q);
      return false;
    };
  const refused = async (name: string, call: () => Promise<unknown>, expect: RegExp) => {
    try {
      const r = await call();
      ok(name, false, `allowed: ${JSON.stringify(r).slice(0, 300)}`);
    } catch (e) {
      ok(name, expect.test((e as Error).message), (e as Error).message);
    }
  };
  const chat = (title: string, more: object = {}) => {
    const c = store.newChat();
    Object.assign(c, { title, ...more });
    store.writeChat(c);
    return store.readChat(c.id)!;
  };

  // A project with two chats, a plain chat with a conversation, and the chat that asks.
  const alpha = path.join(code, "alpha");
  fs.mkdirSync(alpha);
  fs.writeFileSync(path.join(alpha, "readme.md"), "# alpha");
  const pa = projects.makeProject(alpha, "[TEST] Alpha");
  const w1 = await projects.newProjectChat(pa.id, { title: "[TEST] alpha worker", allow: "edits" });
  const asker = chat("[TEST] the asker");
  const talky = chat("[TEST] invoices talk", {
    messages: [
      { role: "user", text: "How much do I owe for the invoices?", at: 1 },
      { role: "assistant", parts: [{ type: "text", text: "You owe 120 euros in total." }], model: "nope::x", at: 2 },
      { role: "user", text: "And the oldest one?", at: 3 },
      {
        role: "assistant",
        parts: [{ type: "text", text: "The oldest is from March, 40 euros. ".repeat(80) }],
        model: "nope::x",
        at: 4,
      },
    ],
  });
  const ctx = (kind: "chat" | "code" | "talk", chatId = asker.id, byPerson = true) => ({ chatId, kind, byPerson });

  // ---- Which kinds get which ----
  const names = (k: "chat" | "code" | "talk") => ownTools(k).map((t) => t.name);
  ok(
    "a plain chat gets them all",
    [
      "chats_list",
      "chat_read",
      "chat_start",
      "chat_send",
      "chat_stop",
      "chat_rename",
      "chat_to_project",
      "go_to",
    ].every((n) => names("chat").includes(n)),
    names("chat").join(),
  );
  ok(
    "the conductor has no chat_start (tasks_start is its)",
    !names("talk").includes("chat_start") && names("talk").includes("chat_send"),
    names("talk").join(),
  );
  ok(
    "no tool deletes a chat",
    !names("chat")
      .filter((n) => /^(chats?_|go_)/.test(n))
      .some((n) => /delete|remove/.test(n)),
  );
  const uniq = new Set(ownTools("code").map((t) => t.name));
  ok("one name, one tool", uniq.size === ownTools("code").length);

  // ---- Finding and reading ----
  const all = await callOwn("chats_list", {}, ctx("chat"));
  ok(
    "the list has the chats",
    all.text.includes(talky.id) && all.text.includes(w1) && all.text.includes("(this chat)"),
    all.text,
  );
  const byWords = await callOwn("chats_list", { words: "oldest" }, ctx("chat"));
  ok(
    "by words in a message, with the line",
    byWords.text.includes(talky.id) && !byWords.text.includes(w1) && /oldest/i.test(byWords.text),
    byWords.text,
  );
  const byProject = await callOwn("chats_list", { project: "[TEST] Alpha" }, ctx("chat"));
  ok("by project", byProject.text.includes(w1) && !byProject.text.includes(talky.id), byProject.text);
  const none = await callOwn("chats_list", { project: "none" }, ctx("chat"));
  ok("not in a project", none.text.includes(talky.id) && !none.text.includes(w1), none.text);
  const working = await callOwn("chats_list", { state: "working" }, ctx("chat"));
  ok("by state: none working", /^No chats/.test(working.text), working.text);
  const inCode = await callOwn("chats_list", {}, ctx("code", w1));
  ok(
    "a project's code chat: its project by default",
    inCode.text.includes(w1) && !inCode.text.includes(talky.id) && inCode.text.includes("(this chat)"),
    inCode.text,
  );
  await refused(
    "a project that isn't there",
    () => callOwn("chats_list", { project: "zzz nothing" }, ctx("chat")),
    /no project/,
  );

  const last = await callOwn("chat_read", { chat: "invoices talk" }, ctx("chat"));
  ok(
    "reads the last answer, by words of its title",
    last.text.includes("The oldest is from March") && last.text.includes("finished") && last.text.length < 7000,
    last.text.slice(0, 200),
  );
  const msgs = await callOwn("chat_read", { chat: talky.id, messages: 3 }, ctx("talk"));
  ok(
    "its last messages, cut",
    /Its last 3 messages/.test(msgs.text) &&
      msgs.text.includes("The user") &&
      msgs.text.includes("…") &&
      !msgs.text.includes("How much do I owe"),
    msgs.text.slice(0, 400),
  );
  await refused(
    "a chat that isn't there",
    () => callOwn("chat_read", { chat: "no such thing at all" }, ctx("chat")),
    /no chat/,
  );
  chat("[TEST] twin one");
  chat("[TEST] twin two");
  await refused("words that fit two chats", () => callOwn("chat_read", { chat: "twin" }, ctx("chat")), /More than one/);

  // ---- Renaming ----
  asked.length = 0;
  const kept = await callOwn("chat_rename", { chat: talky.id, name: "[TEST] Invoices" }, ctx("chat"), no);
  ok(
    "rename: asked, no keeps it",
    asked[0] === `Rename the chat "[TEST] invoices talk" to "[TEST] Invoices"?` &&
      store.readChat(talky.id)?.title === "[TEST] invoices talk" &&
      /said no/.test(kept.text),
    asked[0],
  );
  await callOwn("chat_rename", { chat: talky.id, name: "[TEST] Invoices" }, ctx("code"), yes);
  ok("rename: yes renames", store.readChat(talky.id)?.title === "[TEST] Invoices");
  const aloud = await callOwn("chat_rename", { chat: "this", name: "[TEST] voice" }, ctx("talk"));
  ok(
    "rename in the conductor: asked aloud first",
    /Not done yet/.test(aloud.text) &&
      aloud.text.includes(`Rename this chat ("[TEST] the asker") to "[TEST] voice"?`) &&
      store.readChat(asker.id)?.title === "[TEST] the asker",
    aloud.text,
  );

  // ---- Starting: what's refused before anything is asked ----
  asked.length = 0;
  await refused(
    "Bypass isn't offered",
    () =>
      callOwn(
        "chat_start",
        { message: "hi", project: "[TEST] Alpha", model: "claude-code::haiku", mode: "all" },
        ctx("chat"),
        yes,
      ),
    /Bypass/,
  );
  await refused(
    "a plain chat can't start one in edits",
    () =>
      callOwn(
        "chat_start",
        { message: "hi", project: "[TEST] Alpha", model: "claude-code::haiku", mode: "edits" },
        ctx("chat"),
        yes,
      ),
    /plan or ask mode at most/,
  );
  await refused(
    "a model that isn't there",
    () => callOwn("chat_start", { message: "hi", model: "nope::x" }, ctx("chat"), yes),
    /no model/,
  );
  await refused("nothing to say", () => callOwn("chat_start", { message: " " }, ctx("chat"), yes), /message/);
  const deep = chat("[TEST] deep", { startedBy: chat("[TEST] mid", { startedBy: asker.id }).id });
  await refused(
    "three levels deep",
    () => callOwn("chat_start", { message: "hi", model: "claude-code::haiku" }, ctx("chat", deep.id), yes),
    /can't start more/,
  );
  ok("nothing asked for what's refused", asked.length === 0, asked.join(" | "));
  const before = store.chatInfos().length;
  const notStarted = await callOwn(
    "chat_start",
    { message: "Say OK.", project: "[TEST] Alpha", model: "claude-code::haiku", title: "[TEST] would be" },
    ctx("chat"),
    no,
  );
  ok(
    "start: asked with where, how and what",
    /^Start a new chat "\[TEST\] would be" in the project "\[TEST\] Alpha", where it asks before it changes anything, with haiku, and send it: "Say OK\."\?$/.test(
      asked[0] || "",
    ),
    asked[0],
  );
  ok(
    "start: no makes nothing",
    store.chatInfos().length === before && /said no/.test(notStarted.text),
    notStarted.text,
  );

  // ---- Sending and stopping: asked, unless it's this chat's own work ----
  asked.length = 0;
  const sentNo = await callOwn("chat_send", { chat: talky.id, message: "What about April?" }, ctx("chat"), no);
  ok(
    "send: asked which chat and what",
    asked[0] === `Send the chat "[TEST] Invoices" this message: "What about April?"?` && /said no/.test(sentNo.text),
    asked[0],
  );
  ok("send: no sends nothing", store.readChat(talky.id)!.messages.length === 4);
  await refused(
    "send to itself",
    () => callOwn("chat_send", { chat: asker.id, message: "x" }, ctx("chat"), yes),
    /itself/,
  );
  const idle = await callOwn("chat_stop", { chat: talky.id }, ctx("chat"), yes);
  ok("stop: one that isn't working, nothing asked", /isn't working/.test(idle.text) && asked.length === 1, idle.text);
  const busy = chat("[TEST] hops", {
    messages: Array.from({ length: 8 }, (_, i) => ({
      role: "user",
      text: "hi",
      from: { chatId: talky.id, title: "x" },
      at: i,
    })),
  });
  await refused(
    "chats that keep messaging each other are stopped",
    () => callOwn("chat_send", { chat: talky.id, message: "x" }, ctx("chat", busy.id), yes),
    /for a while without the user/,
  );

  // ---- Into a project ----
  const beta = path.join(code, "beta");
  fs.mkdirSync(beta);
  const coder = chat("[TEST] coder", { code: { folder: beta, allow: "ask" } });
  asked.length = 0;
  await callOwn("chat_to_project", { chat: coder.id }, ctx("chat"), no);
  ok(
    "to a project: asked, no leaves it",
    asked[0] === `Make the folder ${beta} a project "beta", with the chat "[TEST] coder" as its first chat?` &&
      !store.readChat(coder.id)?.project,
    asked[0],
  );
  const moved = await callOwn("chat_to_project", { chat: coder.id }, ctx("chat"), yes);
  const pb = projects.projectList().find((p) => p.folder === beta);
  ok(
    "to a project: yes makes it, with the chat",
    !!pb &&
      store.readChat(coder.id)?.project === pb.id &&
      pb.chats.includes(coder.id) &&
      moved.made?.kind === "project",
    moved.text,
  );
  const another = chat("[TEST] another coder", { code: { folder: beta, allow: "ask" } });
  asked.length = 0;
  await callOwn("chat_to_project", { chat: another.id }, ctx("chat"), yes);
  ok(
    "to the project there is",
    asked[0] === `Move the chat "[TEST] another coder" into the project "beta" (it works in its folder, ${beta})?` &&
      store.readChat(another.id)?.project === pb?.id,
    asked[0],
  );
  await refused(
    "already in a project",
    () => callOwn("chat_to_project", { chat: another.id }, ctx("chat"), yes),
    /already/,
  );
  await refused(
    "a chat that isn't in code mode",
    () => callOwn("chat_to_project", { chat: talky.id }, ctx("chat"), yes),
    /doesn't work in a folder/,
  );

  // ---- Going to a place ----
  await refused(
    "go: not on news",
    () => callOwn("go_to", { place: "project", which: "[TEST] Alpha" }, ctx("talk", asker.id, false)),
    /only for when the user asks/,
  );
  await refused(
    "go: a project that isn't there",
    () => callOwn("go_to", { place: "project", which: "zzz nothing" }, ctx("chat")),
    /no project/,
  );
  await refused(
    "go: a file that isn't there",
    () => callOwn("go_to", { place: "project", which: "[TEST] Alpha", file: "nope.md" }, ctx("chat")),
    /no file/,
  );
  await refused(
    "go: a file outside the project",
    () => callOwn("go_to", { place: "project", which: "[TEST] Alpha", file: "..\\beta\\x" }, ctx("chat")),
    /isn't in the project's folder/,
  );
  await refused(
    "go: a chat of another project",
    () => callOwn("go_to", { place: "project", which: "[TEST] Alpha", chat: coder.id }, ctx("chat")),
    /isn't a chat of the project/,
  );
  await refused(
    "go: a settings page that isn't there",
    () => callOwn("go_to", { place: "settings", settings: "colours" }, ctx("chat")),
    /no page/,
  );
  await refused(
    "go: an app that isn't there",
    () => callOwn("go_to", { place: "app", which: "zzz" }, ctx("chat")),
    /no app/,
  );
  await refused(
    "go: Mail without an account",
    () => callOwn("go_to", { place: "mail" }, ctx("chat")),
    /Mail isn't set up/,
  );
  await refused("go: no such place", () => callOwn("go_to", { place: "kitchen" }, ctx("chat")), /no place/);
  const nobody = await callOwn("go_to", { place: "project", which: "[TEST] Alpha", file: "readme.md" }, ctx("chat"));
  ok("go: no page follows this chat, nothing happens", /No window shows this chat/.test(nobody.text), nobody.text);
  ok("go: never asked", asked.length === 1, asked.join(" | "));

  // ---- With a model: a real start, a message, a stop (a few short turns) ----
  if (MODEL) {
    asked.length = 0;
    const started = await callOwn(
      "chat_start",
      { message: "Reply with the single word PEAR and nothing else.", model: MODEL, title: "[TEST] pear", wait: true },
      ctx("chat"),
      yes,
    );
    const pearId = store.chatInfos().find((c) => c.title === "[TEST] pear")?.id,
      pear = pearId ? store.readChat(pearId) : null;
    ok(
      "start (plain, waited for): made, marked as from the asker, answered",
      !!pear &&
        pear.startedBy === asker.id &&
        pear.messages[0]?.from?.chatId === asker.id &&
        /PEAR/i.test(started.text) &&
        started.made?.kind === "chat",
      started.text,
    );
    // (Its own worker: no asking.)
    asked.length = 0;
    const again = await callOwn(
      "chat_send",
      { chat: "[TEST] pear", message: "Now reply with the single word PLUM.", wait: true },
      ctx("talk"),
      yes,
    );
    ok("send to a chat it started: not asked, answered", asked.length === 0 && /PLUM/i.test(again.text), again.text);
    // A chat it didn't start, at work: stopping it is asked.
    const other = chat("[TEST] count");
    await runs.startRun({
      chatId: other.id,
      text: "Count slowly from 1 to 300, one number per line.",
      images: [],
      model: MODEL,
      tools: false,
    });
    asked.length = 0;
    const stopped = await callOwn("chat_stop", { chat: other.id }, ctx("chat"), yes);
    ok(
      "stop one at work: asked, stopped",
      /^Stop the chat "\[TEST\] count", which is working now/.test(asked[0] || "") && /Stopped/.test(stopped.text),
      `${asked[0]} / ${stopped.text}`,
    );
    await runs.runDone(other.id, AbortSignal.timeout(60_000));
  }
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
