// Going to a chat of a project: the head's switcher, a tile's list of its tabs, and the command (Alt+C). Each chat as
// an entry of those lists (where it stands, in a word), the open ones and the others in order, and going to one;
// with a chat's title, and giving it a new one.
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { House } from "lucide-react";
import type { ChatRun } from "../../../shared/projects";
import { api } from "../../api";
import { tabsOf, type Space } from "../../code/space";
import { pick as pickOne, useCommands, type PickItem } from "../../commands";
import type { ChatEntry, ChatGroup } from "../ChatMenu";
import { agoWords } from "../Overview";
import { RunMark, shortAgo } from "../parts";
import { HOME, type PChat } from "./types";

export function useChatList({
  pjEl,
  chats,
  runs,
  seenAt,
  leftAt,
  sight,
  space,
  at,
  homeDraft,
  hosts,
  byId,
  chatOf,
  keyOf,
  openChat,
  goHome,
  refresh,
}: {
  pjEl: RefObject<HTMLDivElement | null>;
  chats: PChat[];
  runs: Record<string, ChatRun>;
  seenAt: Record<string, number>;
  leftAt?: number;
  sight: string[];
  space: Space;
  at: string;
  homeDraft: string;
  hosts: Map<string, HTMLDivElement>;
  byId: Map<string, PChat>;
  chatOf: (key: string) => string;
  keyOf: (chat: string) => string;
  openChat: (chat: string) => void;
  goHome: () => void;
  /** Told once a chat's new title is saved. */
  refresh: () => void;
}) {
  const { t } = useTranslation("projects");
  const titleOf = (key: string) =>
    key === HOME ? t("page.overview") : byId.get(chatOf(key))?.title || t("page.newChat");
  const renameChat = (id: string, title: string) => {
    api(`/api/chats/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }).then(refresh, () => {});
  };
  /** A chat's new title (a double click on its tab or in the head). The list and the tabs follow once it's saved. */
  const renameOf = (key: string) => {
    const id = key === HOME ? "" : chatOf(key);
    return id ? (title: string) => renameChat(id, title) : undefined;
  };
  const activeAt = (c: PChat) =>
    Math.max(c.updatedAt, runs[c.id]?.state && runs[c.id].state !== "idle" ? runs[c.id].since : 0);
  /** Where a chat stands, for those lists: `rank` 0 when it wants the person, 1 while it works, else 2; and in a word. */
  const standOf = (c?: PChat) => {
    const r = c ? runs[c.id] : undefined,
      s = r?.state || "idle";
    if (!c) return { rank: 2, kind: "", word: "" };
    if (s === "waiting") return { rank: 0, kind: "waiting", word: t("standing.waiting") };
    if (s === "error") return { rank: 0, kind: "error", word: t("standing.error") };
    if (s === "working") return { rank: 1, kind: "working", word: t("standing.working") };
    if (c.last?.cut) return { rank: 0, kind: "cut", word: t("standing.cut") };
    const seen = seenAt[c.id] ?? leftAt;
    if (r && seen && r.since > seen && !sight.includes(c.id)) return { rank: 2, kind: "new", word: t("standing.new") };
    return { rank: 2, kind: "", word: "" };
  };
  const entryOf = (key: string): ChatEntry => {
    if (key === HOME)
      return {
        key,
        title: t("page.overview"),
        mark: <House className="pj-switch-home" />,
        hint: "",
        front: key === at,
      };
    const c = byId.get(chatOf(key)),
      st = standOf(c),
      run = c ? runs[c.id] : undefined;
    return {
      key,
      title: titleOf(key),
      mark: <RunMark run={run} unread={st.kind === "new"} />,
      kind: st.kind,
      front: key === at,
      hint: st.word || (c ? shortAgo(activeAt(c)) : t("standing.notStarted")),
      hintTitle: st.word
        ? run?.doing || undefined
        : c
          ? t("standing.activeTip", { when: agoWords(activeAt(c)) })
          : t("standing.notStartedTip"),
    };
  };
  /** The chats open as tabs, in any tile (what waits for the person first, then what works, then the last active), and
   *  the project's other chats, the last active first. */
  const openKeys = tabsOf(space)
    .map((t) => t.path)
    .filter((k) => k !== HOME);
  const rankOf = (key: string) => {
    const c = byId.get(chatOf(key));
    return { rank: standOf(c).rank, at: c ? activeAt(c) : 0 };
  };
  const openSorted = openKeys
    .map((k) => ({ k, ...rankOf(k) }))
    .sort((a, b) => a.rank - b.rank || b.at - a.at)
    .map((x) => x.k);
  const openIds = new Set(openKeys.map(chatOf).filter(Boolean));
  const others = chats.filter((c) => !openIds.has(c.id)).sort((a, b) => activeAt(b) - activeAt(a));
  /** Goes to a chat (open, or opened as the Overview opens one) and puts the keyboard into its message box, as a click on its tab does. */
  const goTo = (key: string) => {
    openChat(key);
    // (A chat opened just now is put into its tile, and drawn once it's read, a moment later: for half a second its box
    // gets the keyboard whenever nothing else has it.)
    const k = key === HOME ? homeDraft : keyOf(key);
    let tries = 0;
    const put = () => {
      const box = hosts.get(k)?.querySelector<HTMLTextAreaElement>(".cp-box textarea"),
        now = document.activeElement;
      if (box?.isConnected && box.offsetParent && box !== now && (!now || now === document.body || tries === 0))
        box.focus();
      if (++tries < 30) requestAnimationFrame(put);
    };
    requestAnimationFrame(put);
  };
  const switchGroups = (): ChatGroup[] => [
    { name: t("head.open"), note: String(openSorted.length), entries: openSorted.map(entryOf) },
    { name: t("head.others"), note: String(others.length), entries: others.map((c) => entryOf(c.id)), cap: 12 },
  ];
  useCommands(pjEl, {
    "project.overview": goHome,
    "project.goToChat": () => {
      const list = [
        ...openSorted.map((k) => {
          const e = entryOf(k);
          return {
            key: k,
            label: e.title,
            description: k === at ? t("goTo.openFront", { hint: e.hint }) : t("goTo.open", { hint: e.hint }),
          };
        }),
        ...others.map((c) => {
          const e = entryOf(c.id);
          return { key: c.id, label: e.title, description: e.hint };
        }),
      ];
      const items: PickItem[] = list.map((x) => ({ label: x.label, description: x.description, plain: true }));
      void pickOne(list.length ? t("goTo.placeholder") : t("goTo.empty"), items).then((got) => {
        const i = got ? items.indexOf(got) : -1;
        if (i >= 0) goTo(list[i].key);
      });
    },
  });
  return { titleOf, renameOf, renameChat, entryOf, openKeys, goTo, switchGroups };
}
