// What the tasks a conversation started are doing, and their news: a task that finished, failed or waits for the
// person is told to the conversation at a quiet moment (not while anyone talks, nor while a reply is written or said).
import { useContext, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { Projects } from "../../projects/runs";
import { isSpeaking } from "../talkSpeech";
import type { TalkCore } from "./core";
import type { Task, VoiceLike } from "./types";

/** A task's news waits this long once everything is quiet, so it doesn't cut in the moment a reply has ended. */
const SETTLE_MS = 800;

export function useTaskNews(
  c: TalkCore,
  {
    on,
    active,
    busy,
    voice,
    speaking,
    phase,
    wrapping,
    chatId,
  }: {
    on: boolean;
    active: boolean;
    busy: boolean;
    voice: VoiceLike;
    speaking: boolean;
    phase: string;
    wrapping: boolean;
    chatId: string | null;
  },
) {
  const { now, seen, lastSent } = c;
  const { runs, openChat } = useContext(Projects);
  const ours = chatId ? Object.values(runs).filter((r) => r?.startedBy === chatId) : [];
  const mineKey = ours
    .map((r) => `${r.chatId}:${r.state}:${r.doing || ""}`)
    .sort()
    .join("|");
  const [tasks, setTasks] = useState<Task[]>([]);
  /** Tasks that changed while the mode was on (finished ones stay listed). */
  const touched = useRef(new Set<string>());
  useEffect(() => {
    if (!on || !chatId) return;
    const t = window.setTimeout(
      () =>
        api<Task[]>(`/api/talk/${chatId}/tasks`)
          .then((l) => {
            if (Array.isArray(l)) setTasks(l);
          })
          .catch(() => {}),
      250,
    );
    return () => window.clearTimeout(t);
  }, [on, chatId, mineKey]);
  // A change worth telling: finished, failed, or waiting for the person (each new thing it waits for). What they
  // were doing when the mode came on isn't news.
  const [news, setNews] = useState<string[]>([]);
  useEffect(() => {
    if (!on) return;
    const first = !seen.current,
      was = seen.current || new Map<string, string>(),
      add: string[] = [];
    for (const r of ours) {
      const key = r.state === "waiting" ? `waiting\n${r.doing || ""}` : r.state,
        before = was.get(r.chatId);
      was.set(r.chatId, key);
      if (first || key === before) continue;
      touched.current.add(r.chatId);
      if (
        r.state === "waiting" ||
        r.state === "error" ||
        (r.state === "idle" && before !== undefined && before !== "idle")
      )
        add.push(r.chatId);
    }
    seen.current = was;
    if (add.length) setNews((n) => [...n.filter((x) => !add.includes(x)), ...add]);
  }, [on, mineKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Told at a quiet moment: nothing being said, heard, written or spoken, for a little while.
  const quiet = on && active && !busy && voice.state === "idle" && !speaking && !phase && !wrapping;
  useEffect(() => {
    if (!quiet || !news.length || !chatId) return;
    const t = window.setTimeout(async () => {
      const n = now.current;
      if (!n.on || n.busy || n.voice.state !== "idle" || isSpeaking() || n.chatId !== chatId) return;
      const task = news[0];
      setNews((l) => l.filter((x) => x !== task));
      const said = await api<{ text: string; title: string }>(`/api/talk/${chatId}/news/${task}`).catch(() => null);
      if (said?.text && now.current.on && !now.current.busy) {
        lastSent.current = null;
        now.current.send(said.text, { taskId: task, title: said.title });
      }
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [quiet, news, chatId]);
  return { tasks, touched, setNews, openChat };
}
