// Keep going as the page knows it (shared/loop.ts): every chat's loop, kept up to date by the server (GET
// /api/loop/watch), the words for how one is going, what the person can do to it, and telling them when one is done or
// needs them while they're elsewhere.
import { type Events, sharedEvents } from "../sharedEvents";
import { useEffect, useRef, useSyncExternalStore } from "react";
import i18n from "i18next";
import { LOOP_DEFAULTS, type LoopItem, type LoopStart, type LoopState, type LoopStatus } from "../../shared/loop";
import type { ChatRun } from "../../shared/projects";
import type { ModelList } from "../../shared/types";
import { api, post } from "../api";
import { chatAlerts } from "../chatAlerts";

// ---- The loops, by chat ----
let all: Record<string, LoopState> = {};
const subs = new Set<() => void>(),
  asked = new Set<string>();
/** Told of every change: the chat, its loop now, and as it was (for the notifications). */
const changes = new Set<(chatId: string, now: LoopState, was?: LoopState) => void>();

/** A chat's loop, as the server just said it is. */
export function setLoop(chatId: string, loop?: LoopState | null) {
  if (!chatId || !loop || !Array.isArray(loop.items)) return;
  const was = all[chatId];
  all = { ...all, [chatId]: loop };
  asked.add(chatId);
  for (const f of changes) f(chatId, loop, was);
  for (const f of subs) f();
}
/** Asks for a chat's loop once (a chat that has none says so with a 404, and isn't asked again). */
export function askLoop(chatId: string, again?: boolean) {
  if (!chatId || (asked.has(chatId) && !again)) return;
  asked.add(chatId);
  api<LoopState>(`/api/loop/${encodeURIComponent(chatId)}`).then(
    (l) => setLoop(chatId, l),
    () => {},
  );
}

let es: Events | null = null,
  retry = 0;
/** The server says whenever a loop changes; when the line to it breaks (it restarts), it's taken up again, and the
 *  loops known so far are asked for anew. */
function listen() {
  if (es || typeof EventSource === "undefined") return;
  es = sharedEvents("/api/loop/watch");
  es.onmessage = (m) => {
    try {
      const d = JSON.parse(m.data) as { chatId?: string; loop?: LoopState };
      if (d?.chatId) setLoop(d.chatId, d.loop);
    } catch {
      /* not one of ours */
    }
  };
  es.onerror = () => {
    es?.close();
    es = null;
    clearTimeout(retry);
    retry = window.setTimeout(() => {
      listen();
      for (const id of Object.keys(all)) askLoop(id, true);
    }, 8000);
  };
}
const subscribe = (f: () => void) => {
  subs.add(f);
  listen();
  return () => {
    subs.delete(f);
  };
};
/** Every loop the page knows, by its chat. */
export const useLoops = () => useSyncExternalStore(subscribe, () => all);
/** One chat's loop (undefined: it has none, as far as is known). */
export const useLoop = (chatId?: string | null) => useLoops()[chatId || ""] as LoopState | undefined;

// ---- What the person does to one ----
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

// ---- Words ----
/** At work by itself (nothing is wanted of the person). */
const BUSY: LoopStatus[] = ["planning", "building", "checking", "judging", "holding"];
export const loopBusy = (l?: LoopState) => !!l && BUSY.includes(l.status);
/** Not over: at work, waiting for an OK, or paused. */
export const loopOpen = (l?: LoopState) => !!l && (loopBusy(l) || l.status === "waiting" || l.status === "paused");
/** The round it's on (0 before the first). */
export const roundOf = (l: LoopState) => l.rounds.reduce((n, r) => Math.max(n, r.n), 0);
/** How much of the list is met (what was dropped doesn't count). */
export const metOf = (l: LoopState) => {
  const items = l.items.filter((i) => i.state !== "dropped");
  return { done: items.filter((i) => i.state === "done").length, of: items.length };
};
const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
/** How it's going, in a few words; `why` (the rest of the sentence, when there is one: the server's, in English) apart,
 *  so it can be cut. Made where it's shown, in the language shown. */
export function loopWords(l: LoopState): { words: string; why: string } {
  const why = (l.why || "").trim().replace(/\.$/, "");
  switch (l.status) {
    case "planning":
      return { words: i18n.t("projects:loop.status.planning"), why: "" };
    case "building":
      return { words: i18n.t("projects:loop.status.building"), why: "" };
    case "checking":
      return { words: i18n.t("projects:loop.status.checking"), why: "" };
    case "judging":
      return { words: i18n.t("projects:loop.status.judging"), why: "" };
    // (The server's own words may start the same way: said once.)
    case "waiting":
      return {
        words: i18n.t("projects:loop.status.waiting"),
        why: why.replace(/^waiting for (your|the person's) ok\s*[:,.]?\s*/i, ""),
      };
    case "holding":
      return { words: i18n.t("projects:loop.status.holding"), why: lower(why) || i18n.t("projects:loop.holdingWhy") };
    case "paused":
      return { words: i18n.t("projects:loop.status.paused"), why: "" };
    case "done":
      return { words: i18n.t("projects:loop.status.done"), why: "" };
    // (Stopped by itself because nothing was left to do: a good end, to be looked at.)
    case "stopped":
      return l.likelyDone
        ? { words: i18n.t("projects:loop.status.likelyDone"), why: i18n.t("projects:loop.likelyWhy") }
        : { words: i18n.t("projects:loop.status.stopped"), why: lower(why) };
    case "failed":
      return { words: i18n.t("projects:loop.status.failed"), why: lower(why) };
  }
}
/** It stopped by itself looking finished (the last rounds changed almost nothing): told as a good end. */
export const loopLikely = (l?: LoopState) => !!l && l.status === "stopped" && !!l.likelyDone;
/** The window is told this with a chat's id when its loop's strip can't find the step that waits ("Show it"): the
 *  chat's view then looks at its turn anew (ChatView.tsx). */
export const CATCH_UP = "portal-loop-catch-up";
/** "42 min", "1 h 20 min". */
export const worked = (min: number) => {
  const m = Math.max(0, Math.round(min));
  return m < 60
    ? i18n.t("projects:loop.minutes", { count: m })
    : m % 60
      ? i18n.t("projects:loop.hoursMinutes", { h: Math.floor(m / 60), m: m % 60 })
      : i18n.t("projects:loop.hours", { count: m / 60 });
};
/** A chat's line in the project's overview: "Keep going · Round 3 of 12 · 5 of 9 done". */
export function loopLine(l: LoopState) {
  const { words, why } = loopWords(l),
    n = roundOf(l),
    met = metOf(l);
  const how =
    l.status === "building"
      ? ""
      : why && l.status !== "waiting"
        ? i18n.t("projects:loop.statusWhy", { status: words, why })
        : words;
  return [
    i18n.t("projects:loop.name"),
    how,
    n ? i18n.t("projects:loop.round", { n, max: l.maxRounds }) : "",
    met.of ? i18n.t("projects:loop.met", { done: met.done, of: met.of }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
/** What a chat is doing, its loop counted in: a loop between two turns is still at work, and one that waits for an OK
 *  waits for the person. (The marks in the left bar, the tabs and the overview are drawn from this.) */
export function loopRun(chatId: string, run?: ChatRun, l?: LoopState): ChatRun | undefined {
  if (!l) return run;
  if (l.status === "waiting")
    return {
      ...(run || { chatId, since: l.startedAt }),
      state: "waiting",
      doing:
        run?.state === "waiting" && run.doing
          ? run.doing
          : l.why
            ? i18n.t("projects:loop.waitingDoingWhy", { why: l.why })
            : i18n.t("projects:loop.waitingDoing"),
    };
  if (loopBusy(l) && run?.state !== "working" && run?.state !== "waiting")
    return { ...(run || { chatId, since: l.startedAt }), state: "working", doing: loopLine(l) };
  return run;
}

// ---- Starting one: what was chosen last ----
export interface LoopOpts {
  /** 0: not picked ("Auto"): the server decides by the size of the task. */ maxRounds: number;
  maxMinutes: number;
  /** Who gives the final verdict: "" the model that builds, "auto" a Claude model when there is one, else a model's id. */ judge: string;
  quiet: boolean;
}
const OPTS = "portal-loop-opts";
export function loopOpts(): LoopOpts {
  let kept: Partial<LoopOpts> = {};
  try {
    kept = JSON.parse(localStorage.getItem(OPTS) || "{}") || {};
  } catch {
    /* as if nothing was kept */
  }
  return {
    maxRounds: Number(kept.maxRounds) || 0,
    maxMinutes: Number(kept.maxMinutes) || LOOP_DEFAULTS.maxMinutes,
    judge: typeof kept.judge === "string" ? kept.judge : "auto",
    quiet: typeof kept.quiet === "boolean" ? kept.quiet : LOOP_DEFAULTS.quiet,
  };
}
export const keepLoopOpts = (o: LoopOpts) => {
  try {
    localStorage.setItem(OPTS, JSON.stringify(o));
  } catch {
    /* storage blocked */
  }
};
/** The model that gives the final verdict, for what was chosen ("": the model that builds). "auto" is a Claude model
 *  of the person's plan when there is one and something else builds. */
export function judgeOf(o: LoopOpts, models: ModelList, builder: string): string {
  const has = (id: string) => models.models.some((m) => m.id === id);
  if (o.judge && o.judge !== "auto") return has(o.judge) && o.judge !== builder ? o.judge : "";
  if (!o.judge || builder.startsWith("claude-code::")) return "";
  return (
    ["claude-code::sonnet", "claude-code::default"].find(has) ||
    models.models.find((m) => m.providerId === "claude-code")?.id ||
    ""
  );
}

// ---- Quiet: showing everything all the same (the page's own, by chat) ----
const LOUD = "portal-quiet-all";
let loud: Record<string, 1> = (() => {
  try {
    return JSON.parse(localStorage.getItem(LOUD) || "{}") || {};
  } catch {
    return {};
  }
})();
const loudSubs = new Set<() => void>();
const loudSub = (f: () => void) => {
  loudSubs.add(f);
  return () => {
    loudSubs.delete(f);
  };
};
/** Whether a quiet chat shows everything it says anyway, and the switch for it. */
export function useLoud(chatId?: string | null): [boolean, () => void] {
  const now = useSyncExternalStore(loudSub, () => loud),
    id = chatId || "";
  return [
    !!now[id],
    () => {
      if (!id) return;
      const { [id]: was, ...rest } = loud;
      loud = was ? rest : { ...rest, [id]: 1 };
      try {
        localStorage.setItem(LOUD, JSON.stringify(loud));
      } catch {
        /* storage blocked */
      }
      for (const f of loudSubs) f();
    },
  ];
}

// ---- Telling the person ----
/** Whether the browser may show notifications: "ask" when it hasn't been asked yet. */
export const alertsState = (): "on" | "off" | "ask" | "none" =>
  typeof Notification === "undefined"
    ? "none"
    : Notification.permission === "granted"
      ? "on"
      : Notification.permission === "denied"
        ? "off"
        : "ask";
export const askAlerts = () =>
  alertsState() === "ask"
    ? Notification.requestPermission().then(
        () => alertsState(),
        () => alertsState(),
      )
    : Promise.resolve(alertsState());
/** A round's message in the conversation, as the loop wrote it (not the person, not another chat). */
export const roundTitle = (from?: { chatId: string; title: string }) =>
  from && !from.chatId && /^Keep going\b/i.test(from.title)
    ? from.title.replace(/^Keep going\s*[·:\-–]?\s*/i, "").trim() || "Keep going"
    : "";

const MARK = "● ";
/** While something waits for the person, the tab's title says so with a mark before it (kept there when the title is
 *  set anew, as the theme does). */
function useTitleMark(on: boolean) {
  useEffect(() => {
    const put = () => {
      const bare = document.title.startsWith(MARK) ? document.title.slice(MARK.length) : document.title,
        want = on ? MARK + bare : bare;
      if (document.title !== want) document.title = want;
    };
    put();
    const el = document.querySelector("title"),
      seen = el ? new MutationObserver(put) : null;
    if (el) seen!.observe(el, { childList: true, characterData: true, subtree: true });
    return () => seen?.disconnect();
  }, [on]);
}

/** A loop that's done, stopped, failed or wants an OK while the person is elsewhere (another window, another chat):
 *  a notification that says which project and what happened; a click on it shows the chat. And the tab's title is
 *  marked while anything waits for them. `names`: a chat's project and title; `waits`: something else waits too. */
export function useLoopAlerts(
  names: (chatId: string) => { project: string; title: string } | undefined,
  open: (chatId: string) => void,
  waits: boolean,
) {
  const loops = useLoops(),
    now = useRef({ names, open });
  now.current = { names, open };
  useEffect(() => {
    const on = (chatId: string, l: LoopState, was?: LoopState) => {
      if (!was || was.status === l.status || !["done", "stopped", "failed", "waiting"].includes(l.status)) return;
      // (In front of them already: the chat's own panel says it.)
      const panel = document.querySelector<HTMLElement>(`[data-loop-chat="${CSS.escape(chatId)}"]`);
      if (document.hasFocus() && panel && panel.offsetParent !== null) return;
      if (alertsState() !== "on" || chatAlerts() === "off") return;
      const who = now.current.names(chatId),
        { words, why } = loopWords(l);
      const body =
        l.status === "done"
          ? i18n.t("projects:loop.alert.done")
          : loopLikely(l)
            ? i18n.t("projects:loop.alert.likely")
            : l.status === "waiting"
              ? why
                ? i18n.t("projects:loop.alert.waitingWhy", { why })
                : i18n.t("projects:loop.alert.waiting")
              : why
                ? i18n.t("projects:loop.alert.otherWhy", { status: words, why })
                : i18n.t("projects:loop.alert.other", { status: words });
      try {
        const shown = new Notification(
          `${who?.project ? `${who.project} · ` : ""}${who?.title || i18n.t("projects:loop.name")}`,
          { body, tag: `portal-loop-${chatId}` },
        );
        shown.onclick = () => {
          window.focus();
          now.current.open(chatId);
          shown.close();
        };
      } catch {
        /* the browser wouldn't */
      }
    };
    changes.add(on);
    return () => {
      changes.delete(on);
    };
  }, []);
  useTitleMark(waits || Object.values(loops).some((l) => l.status === "waiting"));
}

/** A new item of the person's for the list. */
export const ownItem = (text: string): LoopItem => ({
  id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
  text,
  state: "open",
  by: "person",
  own: true,
});
