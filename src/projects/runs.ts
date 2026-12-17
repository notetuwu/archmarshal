// Projects and runs as the page knows them (shared/projects.ts): the list of projects with their chats, what every
// chat is doing right now (told by the server as it changes), and following a turn that runs on the server.
import { type Events, sharedEvents } from "../sharedEvents";
import { readLines } from "../eventSocket";
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatRun, ProjectSummary } from "../../shared/projects";
import type { ChatEvent } from "../../shared/types";
import { api } from "../api";
import { askLoop, useLoopAlerts } from "../loop/loop";

/** A chat's colour in its project: one of eight (data colours, --pj-1 … --pj-8 in styles.css). */
export const chatColor = (n: number | undefined) => `var(--pj-${((((n ?? 0) % 8) + 8) % 8) + 1})`;

/** Whether turns run on the server by themselves (the runs routes answer): asked until they do. */
let live: Promise<boolean> | null = null;
export const runsLive = () =>
  (live ||= fetch("/api/runs")
    .then(
      (r) => r.ok,
      () => false,
    )
    .then((ok) => {
      if (!ok) live = null;
      return ok;
    }));

/** Follows the turn a chat is running: every event from its start, then as they come, until it's through (or `signal`
 *  stops the watching: the turn itself goes on). When nothing runs, there is just a "done". True: it ended with its
 *  "done" (or an error said why); false: the stream broke off, or went silent while the server says the chat is idle
 *  (the server started again in the middle of the turn), so what's shown may not be all of it. */
/** `since`: when the turn that's followed started, when that's known: once the server says the chat is on another
 *  turn (it started again in the middle, and the chat went on), this one is over, whatever its stream says or doesn't. */
export async function followRun(
  chatId: string,
  onEvent: (ev: ChatEvent) => void,
  signal: AbortSignal,
  since?: number,
): Promise<boolean> {
  const own = new AbortController(),
    stopped = () => own.abort();
  signal.addEventListener("abort", stopped);
  let last = Date.now(),
    ended = false;
  const watch = window.setInterval(async () => {
    if (Date.now() - last < 20_000) return;
    last = Date.now();
    const runs = await api<ChatRun[]>("/api/runs").catch(() => null);
    const now = runs?.find((r) => r.chatId === chatId),
      state = now?.state;
    if (runs && ((state !== "working" && state !== "waiting") || (since && now!.since !== since))) own.abort();
  }, 5000);
  try {
    // (Over the tab's WebSocket, src/eventSocket.ts: a chat being followed doesn't hold one of the browser's six
    // connections to the server, which opening another chat needs.)
    await readLines(
      `/api/runs/${encodeURIComponent(chatId)}/events`,
      (line) => {
        last = Date.now();
        try {
          const ev = JSON.parse(line) as ChatEvent;
          if (ev.type === "done" || ev.type === "error") ended = true;
          onEvent(ev);
        } catch {
          /* a broken line: skipped */
        }
      },
      own.signal,
    );
  } catch (e) {
    if (signal.aborted || !own.signal.aborted) throw e;
  } finally {
    clearInterval(watch);
    signal.removeEventListener("abort", stopped);
  }
  return ended;
}

/** What a chat is in a project, for whoever shows it (a message from it, a step that started it). */
export interface ChatRef {
  id: string;
  title: string;
  color: number;
  project: string;
}
export interface ProjectsValue {
  projects: ProjectSummary[];
  /** What each chat is doing, by its id (none: idle, as far as is known). */
  runs: Record<string, ChatRun>;
  /** The chats of all projects, by id. */
  byChat: Map<string, ChatRef>;
  /** Shows a chat: in its project when it has one. */
  openChat: (chatId: string) => void;
  /** Shows a project (its page, as it was left). */
  openProject: (id: string) => void;
  refresh: () => void;
}
export const Projects = createContext<ProjectsValue>({
  projects: [],
  runs: {},
  byChat: new Map(),
  openChat: () => {},
  openProject: () => {},
  refresh: () => {},
});

/** The projects and the runs, kept up to date: the server says when a chat's state changes, and the list is read again
 *  then (a chat may have been started by another). */
export function useProjects(openChat: (chatId: string, project?: string) => void): ProjectsValue {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [runs, setRuns] = useState<Record<string, ChatRun>>({});
  const refresh = useCallback(() => {
    api<ProjectSummary[]>("/api/projects")
      .then((p) => {
        if (Array.isArray(p)) setProjects(p);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    let over = false,
      es: Events | null = null,
      again = 0,
      soon = 0;
    refresh();
    const listen = () => {
      if (over) return;
      api<ChatRun[]>("/api/runs")
        .then((list) => {
          if (!over && Array.isArray(list)) setRuns(Object.fromEntries(list.map((r) => [r.chatId, r])));
        })
        .catch(() => {});
      es = sharedEvents("/api/runs/watch");
      es.onmessage = (m) => {
        try {
          const r = JSON.parse(m.data) as ChatRun;
          if (!r?.chatId) return;
          setRuns((now) => ({ ...now, [r.chatId]: r }));
          // (A state changed: titles, new chats and where they stand may have too.)
          clearTimeout(soon);
          soon = window.setTimeout(refresh, 400);
        } catch {
          /* not one of ours */
        }
      };
      // The server isn't there (it restarts when its files change), or doesn't have the route yet: asked again later.
      es.onerror = () => {
        es?.close();
        clearTimeout(again);
        again = window.setTimeout(() => {
          refresh();
          listen();
        }, 6000);
      };
    };
    listen();
    return () => {
      over = true;
      es?.close();
      clearTimeout(again);
      clearTimeout(soon);
    };
  }, [refresh]);
  const byChat = useMemo(
    () =>
      new Map(
        projects.flatMap((p) =>
          p.chats.map((c): [string, ChatRef] => [c.id, { id: c.id, title: c.title, color: c.color, project: p.id }]),
        ),
      ),
    [projects],
  );
  // (The list's own word on each chat counts until the server says otherwise.)
  const all = useMemo(
    () => ({ ...Object.fromEntries(projects.flatMap((p) => p.chats.map((c) => [c.id, c.run]))), ...runs }),
    [projects, runs],
  );
  const open = useRef(openChat);
  open.current = openChat;
  const show = useCallback((chatId: string) => open.current(chatId, byChatNow.current.get(chatId)?.project), []);
  const showProject = useCallback((id: string) => open.current("", id), []);
  const byChatNow = useRef(byChat);
  byChatNow.current = byChat;
  // Keep going (loop/loop.ts): a chat that works in a separate copy may be one that keeps going, which is asked once;
  // and the person is told when one is done or needs them, and the tab's title is marked while anything waits.
  const apart = projects.flatMap((p) => p.chats.filter((c) => c.place.kind === "worktree").map((c) => c.id)).join("|");
  useEffect(() => {
    for (const id of apart.split("|")) if (id) askLoop(id);
  }, [apart]);
  const names = useCallback((chatId: string) => {
    const c = byChatNow.current.get(chatId),
      p = c && projectsNow.current.find((x) => x.id === c.project);
    return c ? { project: p?.name || "", title: c.title } : undefined;
  }, []);
  const projectsNow = useRef(projects);
  projectsNow.current = projects;
  useLoopAlerts(
    names,
    show,
    Object.values(all).some((r) => r?.state === "waiting"),
  );
  return useMemo(
    () => ({ projects, runs: all, byChat, openChat: show, openProject: showProject, refresh }),
    [projects, all, byChat, show, showProject, refresh],
  );
}
