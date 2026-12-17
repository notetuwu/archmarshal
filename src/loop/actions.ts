// What the person does to a loop (pause, go on, stop, change its list, a note, start one) and sharpening a message,
// each told to the server and its answer put in the store.
import i18n from "i18next";
import type { LoopItem, LoopStart, LoopState } from "../../shared/loop";
import { api, post } from "../api";
import { askLoop, setLoop } from "./store";

const took = (chatId: string) => (l: LoopState) => {
  setLoop(chatId, l);
  return l;
};
const at = (chatId: string) => `/api/loop/${encodeURIComponent(chatId)}`;
/** Pause (the running step finishes first), go on (also after a limit or a failure, with more rounds or time), stop. */
export const loopDo = (
  chatId: string,
  what: "pause" | "resume" | "stop",
  more?: { maxRounds?: number; maxMinutes?: number },
) => post<LoopState>(`${at(chatId)}/${what}`, more || {}).then(took(chatId));
/** The checklist as the person changed it, or other limits. */
export const loopChange = (
  chatId: string,
  change: Partial<
    Pick<LoopState, "items" | "maxRounds" | "maxMinutes" | "judgeEvery" | "judge" | "finalJudge" | "quiet">
  >,
) => api<LoopState>(at(chatId), { method: "PATCH", body: JSON.stringify(change) }).then(took(chatId));
/** A note for the builder's next round. */
export const loopSay = (chatId: string, text: string) => post<{ ok: boolean }>(`${at(chatId)}/say`, { text });
/** A screenshot of a round. */
export const shotUrl = (chatId: string, name: string) => `${at(chatId)}/shot/${encodeURIComponent(name)}`;
/** Starts one: the new chat, or why there can't be one here (`cant`, the server's words: the project's folder can't
 *  have a separate copy, the model can't work in a folder). */
export async function loopStart(b: LoopStart): Promise<{ chatId: string } | { cant: string }> {
  const res = await fetch("/api/loop/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(b),
  });
  const d = await res.json().catch(() => null);
  if (res.status === 400) return { cant: String(d?.error || "") };
  if (res.status === 404 && !d?.error) throw new Error(i18n.t("projects:loop.noServer"));
  if (!res.ok || !d?.chatId) throw new Error(d?.error || `${res.status} ${res.statusText}`);
  askLoop(d.chatId, true);
  return { chatId: d.chatId };
}
/** Sharpen: a rough message made into a clear ask. */
export const sharpenText = (b: { text: string; model: string; folder?: string; project?: string }) =>
  post<{ text: string }>("/api/sharpen", b).then((r) => String(r?.text || "").trim());

/** A new item of the person's for the list. */
export const ownItem = (text: string): LoopItem => ({
  id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
  text,
  state: "open",
  by: "person",
  own: true,
});
