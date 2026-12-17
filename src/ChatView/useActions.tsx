// What can be done to the messages: Retry, Edit and "Continue in a new chat from here"; and the messages waiting in
// the queue while the chat works.
import { useState } from "react";
import type { Queued } from "../../shared/projects";
import { post } from "../api";
import { queueDrop, QueueStack } from "../projects/Queue";
import type { C6 } from "./ctx";
import type { Late } from "./late";
import { noAnswer, restOf } from "./helpers";

export function useActions(c: C6, late: Late) {
  const { t, messages, send, loaded, busy, run, starting, id, loop, model, side, onChanged } = c;
  const { projectsNow, setFileNote, setText, box } = c;
  /** The Retry button under a message whose answer never came: sends that message again (the same text and pictures),
   *  and the empty or failed answer is replaced by the new one. */
  const retry = (at: number) => {
    const m = messages[at];
    if (!m || m.role !== "user" || m.from || at !== messages.length - 2 || !noAnswer(messages[at + 1])) return;
    void send(
      m.text || "",
      (m.images || []).map((p) => ({ name: "picture", picture: p })),
      at,
    );
  };
  /** Whether a message gets its Retry button: its answer never came, nothing is loading or being written, and it is the
   *  last thing asked (a turn replaces the answer after the last message; an older failed answer stands with the chat
   *  that moved on past it). */
  const canRetry = (i: number) =>
    i === messages.length - 2 &&
    loaded &&
    !busy &&
    !(run && (run.state === "working" || run.state === "waiting")) &&
    !messages[i]?.from &&
    noAnswer(messages[i + 1]);
  /** The actions on a message (Edit on theirs, "Continue in a new chat from here" on an answer): only in a saved chat
   *  that is through, and never in one that keeps going (its rounds are its own). */
  const still =
    loaded &&
    !busy &&
    !starting &&
    !!id.current &&
    !loop &&
    !(run && (run.state === "working" || run.state === "waiting"));
  const canEdit = (i: number) => still && !!model && messages[i]?.role === "user" && !messages[i].from;
  const canFork = (i: number) =>
    still && !side && messages[i]?.role === "assistant" && !messages[i].live && !noAnswer(messages[i]);
  /** The message of theirs being changed in place (Edit), by its place in the chat. */
  const [editing, setEditing] = useState<number | null>(null);
  /** Edit's Send: the changed text takes the place of that message (with its pictures, files and references), what came
   *  after it goes, and it's answered anew. */
  const resend = (at: number, said: string) => {
    const m = messages[at],
      rest = restOf(m?.text || "");
    if (!m || !canEdit(at) || (!said.trim() && !rest.trim() && !m.images?.length)) return;
    setEditing(null);
    void send(
      said.trim() + rest,
      (m.images || []).map((p) => ({ name: "picture", picture: p })),
      at,
      true,
    );
  };
  /** "Continue in a new chat from here": the chat up to and including this answer becomes a new chat (in the project,
   *  when this one is in one), which is opened. */
  const [forking, setForking] = useState(false);
  const forkAt = async (at: number) => {
    if (!canFork(at) || forking) return;
    setForking(true);
    try {
      const r = await post<{ chatId: string; project?: string }>(`/api/chats/${id.current}/fork`, { at });
      onChanged();
      // (A chat of a project is shown in its project, once the page's list of projects has it.)
      if (r.project) {
        projectsNow.current.refresh();
        for (let i = 0; i < 40 && !projectsNow.current.byChat.has(r.chatId); i++)
          await new Promise((ok) => setTimeout(ok, 150));
      }
      projectsNow.current.openChat(r.chatId);
    } catch (e) {
      setFileNote(t("fork.error", { error: (e as Error).message }));
    }
    setForking(false);
  };
  // What was sent while it works and isn't picked up yet (the server says, so it's the same in every window).
  const picked_up = new Set(
    (messages[messages.length - 1]?.parts || []).flatMap((p) => (p.type === "queued" ? [p.id] : [])),
  );
  const queue = (run?.queue || []).filter((q) => !picked_up.has(q.id));
  /** A queued message comes back into the message box, to be changed (and sent again). */
  const unqueue = (q: Queued) => {
    if (!id.current) return;
    queueDrop(id.current, q.id).then(
      () => {
        setText((now) => (now ? `${q.text}\n${now}` : q.text));
        box.current?.focus();
      },
      (e) => setFileNote(t("queue.pickedUp", { error: (e as Error).message })),
    );
  };
  const queued = id.current && queue.length > 0 && (
    <QueueStack chatId={id.current} queue={queue} onEdit={unqueue} onError={(why) => setFileNote(why)} />
  );
  late.canEdit = canEdit;
  return { retry, canRetry, canEdit, canFork, editing, setEditing, resend, forking, forkAt, queue, unqueue, queued };
}
