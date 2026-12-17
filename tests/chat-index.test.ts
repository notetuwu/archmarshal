// The chats' index (server/store/chat-index.ts): what it holds fresh, after writeChat and deleteChat, after a file is
// added, changed or removed by something else, and what the search and the left bar read from it.
// Run: npx tsx tests/chat-index.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Chat } from "../shared/types";

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "chat-index-"));
process.env.PORTAL_DATA = DATA;
const CHATS = path.join(DATA, "chats");
fs.mkdirSync(CHATS, { recursive: true });

let failed = 0;
const same = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failed++;
    console.log(`WRONG ${name}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  }
};
const chat = (id: string, title: string, updatedAt: number, more: Partial<Chat> = {}): Chat => ({
  id,
  title,
  createdAt: 1,
  updatedAt,
  messages: [],
  history: [],
  ...more,
});
const put = (c: Chat) => fs.writeFileSync(path.join(CHATS, `${c.id}.json`), JSON.stringify(c));
const ids = (l: { id: string }[]) => l.map((c) => c.id);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Two chats there before the server starts, and a file that isn't a chat.
put(
  chat("aaaaaa-1", "Apples", 10, {
    project: "p1",
    color: 3,
    messages: [
      { role: "user", text: "tell me about **pears**", at: 5 } as Chat["messages"][number],
      {
        role: "assistant",
        model: "m::one",
        at: 6,
        parts: [
          { type: "text", text: "Pears are green.\n\n```js\ncode()\n```" },
          { type: "code", kind: "agent", tool: "Task", id: "h1", label: "Look", status: "done" },
        ],
      } as unknown as Chat["messages"][number],
    ],
  }),
);
put(chat("bbbbbb-2", "Bananas", 20, { startedBy: "aaaaaa-1", loop: { status: "paused" } as Chat["loop"] }));
fs.writeFileSync(path.join(CHATS, "cccccc-3.json"), "{ not json");

const store = await import("../server/store");
const { CHECK_MS } = await import("../server/store/chat-index");

// ---- Fresh ----
same("fresh: newest first, the broken file skipped", ids(store.chatInfos()), ["bbbbbb-2", "aaaaaa-1"]);
const a = store.chatInfo("aaaaaa-1")!;
same(
  "fresh: what's kept of a chat",
  [a.title, a.project, a.color, a.model, a.writing],
  ["Apples", "p1", 3, "m::one", undefined],
);
same("fresh: its last paragraph, without code", a.last, { text: "Pears are green.", from: "assistant", at: 6 });
same("fresh: its helpers", a.helpers, [{ id: "h1", name: "Look", at: 6 }]);
same(
  "fresh: a loop's status, who started it",
  [store.chatInfo("bbbbbb-2")?.loop, store.chatInfo("bbbbbb-2")?.startedBy],
  ["paused", "aaaaaa-1"],
);
same("no such chat", store.chatInfo("zzzzzz-9"), null);
same(
  "search: in a message",
  store.listChats("PEARS").map((s) => [s.id, s.snippet]),
  [["aaaaaa-1", "tell me about **pears**"]],
);
same("search: in a title", ids(store.listChats("banana")), ["bbbbbb-2"]);
same("list without words", store.listChats()[0], { id: "bbbbbb-2", title: "Bananas", updatedAt: 20 });

// ---- After writeChat and deleteChat ----
const n = store.newChat();
n.title = "Cherries";
n.updatedAt = 30;
n.messages.push({ role: "assistant", at: 31, writing: true, parts: [] } as unknown as Chat["messages"][number]);
store.writeChat(n);
same("after a write: there, first", ids(store.chatInfos())[0], n.id);
same("after a write: still being written", store.chatInfo(n.id)?.writing, true);
const apples = store.readChat("aaaaaa-1")!;
apples.title = "Green apples";
apples.updatedAt = 40;
apples.messages.push({ role: "user", text: "and plums?", at: 41 } as Chat["messages"][number]);
store.writeChat(apples);
same(
  "after a write: changed",
  [store.chatInfo("aaaaaa-1")?.title, ids(store.chatInfos())[0]],
  ["Green apples", "aaaaaa-1"],
);
same("after a write: searched anew", ids(store.listChats("plums")), ["aaaaaa-1"]);
store.deleteChat("bbbbbb-2");
same("after a delete: gone", [store.chatInfo("bbbbbb-2"), ids(store.chatInfos()).includes("bbbbbb-2")], [null, false]);

// ---- Changed outside this server ----
put(chat("dddddd-4", "Dates", 50));
same("outside: a new file is found when asked for", store.chatInfo("dddddd-4")?.title, "Dates");
await wait(CHECK_MS + 50);
put(chat("cccccc-3", "Coconuts, mended", 60));
put(chat("dddddd-4", "Dried dates", 55));
fs.rmSync(path.join(CHATS, `${n.id}.json`));
await wait(CHECK_MS + 50);
same("outside: added, changed and removed files", ids(store.chatInfos()), ["cccccc-3", "dddddd-4", "aaaaaa-1"]);
same("outside: changed", store.chatInfo("dddddd-4")?.title, "Dried dates");
same("outside: removed", store.chatInfo(n.id), null);

fs.rmSync(DATA, { recursive: true, force: true });
console.log(failed ? `${failed} FAILED` : "chat-index: all good");
process.exit(failed ? 1 : 0);
