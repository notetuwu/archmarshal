// The finder (Ctrl+P, and the box in the top bar): one field that goes anywhere from anywhere. It finds projects, chats
// (by name, and by what was said in them), apps, the files of the code view that's shown, settings and commands;
// ">" at the start lists only commands. In the palette's box (../CommandPalette.tsx), grouped, the best group first.
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { HardDrive, LayoutGrid, Mail, MessageSquare, Settings, SquareChevronRight } from "lucide-react";
import type { AppInfo, ChatSummary } from "../../shared/types";
import type { ProjectSummary } from "../../shared/projects";
import { ProjectIcon } from "../projects/ProjectIcon";
import { ago, api } from "../api";
import { fit, matchCommands } from "../commandMatch";
import { keysOf, label, pick, repick, run, useCommands, type PickItem } from "../commands";
import { hasPage } from "../Sidebar/parts";
import type { SettingsAt } from "../Settings";
import { placeShown } from "../Settings/at";
import { aiOn } from "../side";
import { filesShown } from "./files";

type Found = PickItem & { go: () => void };
type Setting = { at: SettingsAt; label: string; words: string };
interface Group {
  name: string;
  items: Found[];
  /** How well its best one fits: the lower the better. */
  best: number;
}

export function useFinder(f: {
  projects: ProjectSummary[];
  chats: ChatSummary[];
  apps: AppInfo[];
  openProject: (id: string, chat?: string) => void;
  openChat: (id: string) => void;
  openApp: (id: string) => void;
  openSettings: (at?: SettingsAt) => void;
}) {
  const { t } = useTranslation("common");
  const now = useRef(f);
  now.current = f;
  const settings = useRef<Setting[]>([]);

  const open = () => {
    const files = filesShown();
    /** Chats by what was said in them, as the server finds them: for which words, and the timer that asks. */
    let said = { q: "", hits: [] as ChatSummary[] },
      timer = 0;
    const ask = (q: string) => {
      clearTimeout(timer);
      if (q.length < 3 || said.q === q || !aiOn()) return;
      timer = window.setTimeout(() => {
        api<ChatSummary[]>(`/api/chats?q=${encodeURIComponent(q)}`).then(
          (hits) => {
            said = { q, hits };
            repick();
          },
          () => {},
        );
      }, 180);
    };
    if (!settings.current.length)
      void import("../Settings/search-index").then((m) => {
        settings.current = m.INDEX;
        repick();
      });
    /** The best of a list for what's typed (all in their order when nothing is). */
    const group = <T,>(
      name: string,
      all: T[],
      q: string,
      max: number,
      says: (x: T) => string,
      item: (x: T) => Found,
    ) => {
      const fits = q
        ? all
            .map((x) => ({ x, s: fit(q, says(x)) }))
            .filter((x) => x.s >= 0)
            .sort((a, b) => a.s - b.s)
        : all.map((x) => ({ x, s: 0 }));
      return { name, best: fits[0]?.s ?? 999, items: fits.slice(0, max).map(({ x }) => item(x)) };
    };
    const commands = (q: string, max: number): Group => ({
      name: t("finder.commands"),
      best: 30,
      items: matchCommands(q)
        .filter(({ c }) => c.id !== "find")
        .slice(0, max)
        .map(({ c }) => ({
          label: c.title,
          description: c.category,
          plain: true,
          icon: <SquareChevronRight />,
          note: keysOf(c.id)[0] && label(keysOf(c.id)[0]),
          go: () => run(c.id),
        })),
    });
    const find = (typed: string): PickItem[] => {
      const { projects, chats, apps, openProject, openChat, openApp, openSettings } = now.current;
      if (typed.startsWith(">")) return commands(typed.slice(1).trim(), 200).items;
      const q = typed.trim();
      ask(q);
      const home = new Map(projects.flatMap((p) => p.chats.map((c) => [c.id, p] as const)));
      const chat = (c: ChatSummary, about?: string): Found => ({
        label: c.title,
        description: about || home.get(c.id)?.name,
        note: ago(c.updatedAt),
        plain: true,
        icon: <MessageSquare />,
        go: () => openChat(c.id),
      });
      const listed = new Set<string>();
      const byName = group(
        t("finder.chats"),
        chats,
        q,
        q ? 6 : 5,
        (c) => c.title,
        (c) => (listed.add(c.id), chat(c)),
      );
      const groups: Group[] = [
        group(
          t("finder.projects"),
          projects,
          q,
          6,
          (p) => p.name,
          (p) => ({
            label: p.name,
            description: p.folder,
            plain: true,
            icon: <ProjectIcon p={p} />,
            go: () => openProject(p.id),
          }),
        ),
        byName,
        group(
          t("finder.apps"),
          apps.filter(hasPage),
          q,
          8,
          (a) => a.name,
          (a) => ({
            label: a.name,
            plain: true,
            icon: a.id === "mail" ? <Mail /> : a.id === "drive" ? <HardDrive /> : <LayoutGrid />,
            go: () => openApp(a.id),
          }),
        ),
      ];
      if (files) {
        const items = files.find(typed).slice(0, q ? 8 : 5);
        groups.unshift({
          name: t("finder.files"),
          // (Something with a dot, a slash or a line is a file's name; else what's found by name goes first.)
          best: !q || /[./\\:]/.test(q) ? -1 : 12,
          items: items.map((it) => ({ ...it, go: () => files.open(it) })),
        });
      }
      if (q) {
        const words = (key: string) => t(key, { ns: "settings", defaultValue: "" });
        const set = group(
          t("finder.settings"),
          settings.current.filter((s) => placeShown(s.at.place)),
          q,
          4,
          (s) => words(s.label),
          (s) => ({
            label: words(s.label),
            plain: true,
            icon: <Settings />,
            go: () => openSettings(s.at),
          }),
        );
        const talked = said.q === q ? said.hits.filter((c) => !listed.has(c.id)).slice(0, 6) : [];
        groups.push({ ...set, best: set.best + 8 }, commands(q, 5), {
          name: t("finder.said"),
          best: 60,
          items: talked.map((c) => chat(c, c.snippet)),
        });
        groups.sort((a, b) => a.best - b.best);
      }
      return groups.flatMap((g) => g.items.map((it) => ({ ...it, group: g.name })));
    };
    files?.looking(true);
    void pick(t("finder.placeholder"), [], find).then((it) => {
      clearTimeout(timer);
      files?.looking(false);
      (it as Found | null)?.go();
    });
  };
  useCommands(null, { find: open });
}
