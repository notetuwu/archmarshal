// Reading a conversation into Strata ahead of time, so the first answer doesn't wait for it (POST /api/talk/warm).
import { askModel, findModel } from "../ai";
import { talkOf } from "../talk";
import { runStates } from "../runs";
import { newChat, readChat, readSettings, writeChat } from "../store";
import { compactChat, contextUse } from "./context";
import { offer } from "./offer";
import { historyFor, systemFor, talkLevel } from "./prompt";

// ---- Reading a conversation in ahead of time ----
// Strata keeps one conversation in mind. The first answer of a conversation, and the first after anything else used the
// model, would wait until all of it is read: so while conversation mode is on and nobody needs the model, it's read in
// already (the page asks every few seconds, voice/Talk.tsx). The older part is summed up then, too, so that no answer waits for it.

/** What was read last for a conversation: by Strata's own number of the request, so anything asked since shows. */
export const ahead: { chatId: string; request: string; system: string; busy: boolean; summing?: AbortController } = {
  chatId: "",
  request: "",
  system: "",
  busy: false,
};
const strataNews = () =>
  fetch(`${readSettings().ai.strataUrl}/metrics`, { signal: AbortSignal.timeout(1000) }).then(
    (r) => r.json(),
    () => null,
  ) as Promise<any>;
export async function aheadIs(chatId: string, system = "") {
  ahead.chatId = chatId;
  ahead.system = system;
  ahead.request = String((await strataNews())?.requests?.[0]?.id || "");
}

/** POST /api/talk/warm, with what a turn would be sent with. What it did, for the tests. */
export async function readAhead(b: any): Promise<{ did: "read" | "summed" | "" }> {
  const talk = talkOf(b),
    found = findModel(String(b?.model || "")),
    id = typeof b?.chatId === "string" ? b.chatId : "";
  if (!talk || !found || found.provider.id !== "strata" || ahead.busy) return { did: "" };
  // (Never while any chat works: one that codes with this model would lose its own place between two of its steps.)
  const free = () => !runStates().some((r) => r.state === "working" || r.state === "waiting");
  if (!free()) return { did: "" };
  ahead.busy = true;
  try {
    const now = await strataNews(),
      chat = (id && readChat(id)) || newChat();
    // (Not running: it isn't started for this.)
    if (!now?.live || now.live.state !== "idle" || now.live.queued > 0) return { did: "" };
    const o = await offer(chat, found, { talk, tools: true }),
      tools = o.tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
    const use = contextUse(chat, found.provider, talk.most);
    if (id && use.used > use.budget * 0.8 && free()) {
      const was = chat.history.length,
        stop = (ahead.summing = new AbortController());
      const ok = await compactChat(chat, found, stop.signal, 2)
        .catch(() => false)
        .finally(() => {
          ahead.summing = undefined;
        });
      const disk = readChat(id);
      // (The person spoke meanwhile: theirs stands, and it's summed up another time.)
      if (!ok || stop.signal.aborted || !free() || !disk || disk.history.length !== was) return { did: "" };
      Object.assign(disk, { summary: chat.summary, summarized: chat.summarized });
      writeChat(disk);
      return { did: "summed" };
    }
    const system = systemFor(chat, talk, o, ""),
      key = `${system.length}:${JSON.stringify(tools).length}:${talk.think === false}:${!!talk.just}:${readSettings().ai.strataEffort}`;
    if (
      ahead.chatId === id &&
      ahead.request &&
      ahead.request === String(now.requests?.[0]?.id || "") &&
      (!ahead.system || ahead.system === key)
    )
      return { did: "" };
    if (!free()) return { did: "" };
    ahead.chatId = id;
    // (It ends where the person's next message begins: Strata goes back to the end of the last message it read, so a
    // made-up message here would cost thousands of tokens again.)
    await askModel({
      ...found,
      tools,
      most: 1,
      noThink: talk.think === false,
      ...talkLevel(talk),
      signal: AbortSignal.timeout(120_000),
      onText: () => {},
      onThinking: () => {},
      messages: [{ role: "system", content: system }, ...historyFor(chat)],
    });
    await aheadIs(id, key);
    return { did: "read" };
  } catch {
    return { did: "" };
  } finally {
    ahead.busy = false;
  }
}
