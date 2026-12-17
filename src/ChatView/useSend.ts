// Sending: what's in the box (or a message again, for Retry and Edit) becomes a turn, streamed here or run on the
// server and watched; while the chat works it waits in the queue, and between a loop's rounds it's a note for it.
import type { Chat, Picture } from "../../shared/types";
import { api, post, streamChat } from "../api";
import { screenNow } from "../appViews";
import { loopOpen, loopSay } from "../loop/loop";
import { browserSettings } from "../ownSettings";
import { queueSend } from "../projects/Queue";
import { followRun, runsLive } from "../projects/runs";
import type { News } from "../voice/Talk";
import type { C5 } from "./ctx";
import type { Late } from "./late";
import { fileBlock, noAnswer } from "./helpers";
import { startLoop } from "./startLoop";
import type { Attached } from "./types";

export function useSend(c: C5, late: Late) {
  const { t, text, attached, code, id, busy, busyNow, messages, refs, viaRun, setText, setAttached } = c;
  const { setReading, setFileNote, model, talk, inProject, loop, deep, web, apart, setBusy, setDeep } = c;
  const { stick, artAuto, setMessages, stop, following, roundNow, agent, toolsOnce, chatMode, focus } = c;
  const { onChat, edit } = c;
  const { onEvent, ended } = late;
  /** Sends what's in the box; or, with `retryAt`, the message at that place again (the Retry button): the same text
   *  and pictures as a new turn, and the empty or failed answer after it is replaced by the new one, not added to.
   *  With `redo` too (Edit): `what` takes the place of that message, and everything after it goes. */
  async function send(what = text, files = attached, retryAt?: number, redo?: boolean, news?: News) {
    // While it asks a question, what's sent is the answer to it, not a new message. (A retry never is.)
    if (retryAt == null && what === text && code.submit()) return;
    // One of the chat's own commands ("/compact", "/context"): done here, nothing is sent.
    if (retryAt == null && what === text && late.slash.done(what)) return;
    // A retry: only when nothing is being written and the answer it replaces is still the one that never came.
    if (
      retryAt != null &&
      (!id.current || busy || busyNow.current || (redo ? !late.canEdit(retryAt) : !noAnswer(messages[retryAt + 1])))
    )
      return;
    const images = files.flatMap((f) => ("picture" in f ? [f.picture] : []));
    const plain = what.trim() + files.map((f) => ("text" in f ? fileBlock(f.name, f.text) : "")).join("");
    // (The references go along only with what's sent from the box, not with a retry or a suggestion that was clicked.)
    const fromBox = retryAt == null && what === text && files === attached,
      refText = fromBox && !late.slash.forHarness(what) ? refs.text(!!code.body) : "";
    if (!plain && !images.length && !(fromBox && refs.pinned)) return;
    const q = plain + (plain ? refText : refText.replace(/^\n+/, ""));
    // While it works, what's sent waits in the chat's queue, and is picked up when the model is ready for it.
    if (busy) {
      const chat = id.current;
      if (!viaRun.current || !chat) return;
      setText("");
      setAttached([]);
      if (fromBox) refs.clear();
      setReading(null);
      setFileNote("");
      queueSend(chat, q, images).catch((e) => {
        setText((now) => now || what);
        setFileNote(t("queue.error", { error: (e as Error).message }));
      });
      return;
    }
    // (In conversation mode the conversation model answers and never works in the folder: code mode needn't be ready.)
    if (!model || (!code.ready && !talk.on)) return;
    if (code.loop && inProject && !id.current) return startLoop(c, inProject, { what, q, images, fromBox });
    // A chat that keeps going, between two rounds: what's said is a note for its next round, not a turn of its own.
    // (A retry is a turn of its own, though: it replaces the answer that never came.)
    if (retryAt == null && loopOpen(loop) && id.current) {
      if (!what.trim()) return;
      setText("");
      setAttached([]);
      if (fromBox) refs.clear();
      setReading(null);
      loopSay(id.current, q).then(
        () => setFileNote(t("loop.told")),
        (e) => {
          setText((now) => now || what);
          setFileNote(t("loop.tellError", { error: (e as Error).message }));
        },
      );
      return;
    }
    const research = deep && web && !talk.on;
    if (code.on && !talk.on) code.sent();
    busyNow.current = true;
    // (The first message of a new chat of a project: the chat is made now, where it was said to work.)
    if (inProject?.create && !id.current) {
      try {
        id.current = await inProject.create(apart ? "worktree" : "folder", model, code.body?.allow);
      } catch (e) {
        busyNow.current = false;
        setFileNote(t("chatStartError", { error: (e as Error).message }));
        return;
      }
    }
    if (retryAt == null) {
      setText("");
      setAttached([]);
      if (fromBox) refs.clear();
      setReading(null);
      setFileNote("");
    }
    setBusy(true);
    setDeep(false);
    stick.current = true;
    artAuto.current = { opened: new Set(), closed: false };
    // (A retry: the message stands as it is; its empty or failed answer becomes the one being written.)
    setMessages((all) =>
      retryAt != null && !redo
        ? [...all.slice(0, retryAt + 1), { role: "assistant", parts: [], model, at: Date.now(), live: true }]
        : [
            ...(redo ? all.slice(0, retryAt) : all),
            {
              role: "user",
              text: q,
              ...(images.length ? { images } : {}),
              ...(news ? { from: { chatId: news.taskId, title: news.title } } : {}),
              at: Date.now(),
            },
            { role: "assistant", parts: [], model, at: Date.now(), live: true },
          ],
    );
    const ctrl = (stop.current = new AbortController());
    viaRun.current = false;
    following.current = { since: 0, round: roundNow.current, ctrl };
    let whole = true;
    // (In conversation mode the conversation model answers, and the chat's own model does the tasks: talk.turn.)
    const body = {
      chatId: id.current,
      text: q,
      images,
      model,
      tools: agent || toolsOnce.current,
      ...(code.on ? {} : { allow: chatMode.allow }),
      focus,
      research,
      ...(code.body && !talk.on ? { code: code.body } : {}),
      ...(retryAt != null ? (redo ? { redo: retryAt } : { retry: true }) : {}),
      ...(talk.on ? talk.turn(news) : {}),
      browser: browserSettings(),
      screen: screenNow(),
    };
    try {
      // Where turns run on the server by themselves, this one is started there and watched; else it's streamed here.
      if (await runsLive()) {
        const r = await post<{ chatId: string }>("/api/runs", body);
        viaRun.current = true;
        if (!id.current) {
          id.current = r.chatId;
          onChat(r.chatId);
        }
        whole = await followRun(r.chatId, onEvent, ctrl.signal);
      } else await streamChat(body, onEvent, ctrl.signal);
    } catch (e) {
      if (!ctrl.signal.aborted) edit((m) => ({ ...m, error: (e as Error).message }));
    }
    ended();
    // (The stream broke off: what the server kept of the turn is what there is.)
    if (!whole && !ctrl.signal.aborted && id.current)
      api<Chat>(`/api/chats/${id.current}`)
        .then((now) => {
          if (!busyNow.current) setMessages(now.messages);
        })
        .catch(() => {});
  }
  late.send = send;
  return { send };
}
