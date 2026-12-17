// The island's news of every chat: what each chat is doing (Keep going's loops counted in), turned into notices as
// it changes; a desktop notification while the window isn't in front; and notices of chats that came into view gone.
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChatRun } from "../../shared/projects";
import type { ChatSummary } from "../../shared/types";
import { desktopAlerts, useChatAlerts } from "../chatAlerts";
import { loopRun, useLoops } from "../loop/loop";
import { Projects } from "../projects/runs";
import { talkingChats } from "../voice/Talk";
import { away, onScreen, sentence, waiting, type Notice } from "./notices";

export function useNotices(chats: ChatSummary[]) {
  const { t } = useTranslation("common");
  const { runs, byChat, projects, openChat } = useContext(Projects);
  const loops = useLoops(),
    mode = useChatAlerts();
  const [notices, setNotices] = useState<Record<string, Notice>>({});
  const names = (chatId: string) => {
    const c = byChat.get(chatId),
      p = c && projects.find((x) => x.id === c.project);
    return {
      title: c?.title || chats.find((x) => x.id === chatId)?.title || t("sidebar.newChat"),
      project: p?.name || "",
    };
  };
  const now = useRef({ names, openChat, loops });
  now.current = { names, openChat, loops };

  // What each chat is doing, a loop between two turns counted as working (so its turns don't each say "finished").
  const merged = useMemo(() => {
    const out: Record<string, ChatRun> = {};
    for (const id of new Set([...Object.keys(runs), ...Object.keys(loops)])) {
      const r = loopRun(id, runs[id], loops[id]);
      if (r) out[id] = r;
    }
    return out;
  }, [runs, loops]);

  // A chat's state changed: what it said before is over (answered, allowed, started again), and what it is now may be
  // news. A chat first seen waiting is news too (the page was opened, or loaded again, while it waited).
  const was = useRef(new Map<string, string>());
  useEffect(() => {
    const add: Notice[] = [],
      over = new Set<string>();
    for (const [id, r] of Object.entries(merged)) {
      const state = r.state === "waiting" ? `waiting\n${r.doing || ""}` : r.state,
        before = was.current.get(id);
      was.current.set(id, state);
      if (state === before) continue;
      over.add(id);
      const prev = before?.split("\n")[0],
        loop = now.current.loops[id];
      const n: Notice | null =
        r.state === "waiting"
          ? waiting(id, r.doing || "")
          : r.state === "error" && before !== undefined
            ? { chatId: id, kind: "failed", at: Date.now(), detail: r.doing || "" }
            : r.state === "idle" && (prev === "working" || prev === "waiting")
              ? loop?.status === "failed"
                ? { chatId: id, kind: "failed", at: Date.now(), detail: loop.why || "" }
                : { chatId: id, kind: "done", at: Date.now(), detail: "" }
              : null;
      if (!n || mode === "off") continue;
      // (A task of the conversation: it says the news itself, and lists the task.)
      if (r.startedBy && talkingChats().has(r.startedBy)) continue;
      // (A chat that keeps going tells the desktop by itself: loop/loop.ts.)
      if (away() && desktopAlerts() && !loop) desktop(n);
      if (!onScreen(id)) add.push(n);
    }
    if (add.length || over.size)
      setNotices((ns) => {
        const next = { ...ns };
        for (const id of over) delete next[id];
        for (const n of add) next[n.chatId] = n;
        return next;
      });
  }, [merged]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (mode === "off") setNotices({});
  }, [mode]);

  const desktop = (n: Notice) => {
    const who = now.current.names(n.chatId);
    try {
      const shown = new Notification(who.project ? `${who.project} · ${who.title}` : who.title, {
        body: sentence(n),
        tag: `portal-chat-${n.chatId}`,
      });
      shown.onclick = () => {
        window.focus();
        now.current.openChat(n.chatId);
        shown.close();
      };
    } catch {
      /* the browser wouldn't */
    }
  };

  const list = Object.values(notices).sort((a, b) => b.at - a.at),
    top = list[0];
  const drop = (chatId: string, at?: number) =>
    setNotices((ns) => {
      if (!ns[chatId] || (at && ns[chatId].at !== at)) return ns;
      const { [chatId]: _gone, ...rest } = ns;
      return rest;
    });

  // A chat that came into view by another way (the left bar, a tab) has been seen.
  useEffect(() => {
    if (!list.length) return;
    const t = window.setInterval(() => {
      if (away()) return;
      const seen = list.filter((n) => onScreen(n.chatId));
      if (seen.length)
        setNotices((ns) => {
          const next = { ...ns };
          for (const n of seen) if (next[n.chatId]?.at === n.at) delete next[n.chatId];
          return next;
        });
    }, 700);
    return () => window.clearInterval(t);
  }, [notices]); // eslint-disable-line react-hooks/exhaustive-deps
  return { names, now, notices, setNotices, list, top, drop };
}
