// How the window is laid out and how things move in it (Settings → Theme → Layout): the person's, kept when the colours
// change. The server's twin is server/src/shared/theme/layout.rs.

/** What a project shows: only its chats, the chats beside the code, or only the code. */
export type ProjectShows = "chat" | "both" | "code";

export interface Layout {
  /** The left bar: always the same one ("fixed"), or the project's own while you're in it ("project"). */
  side: "fixed" | "project";
  /** With the project's own bar: what a project shows when it's opened ("last": as it was left). */
  opens: ProjectShows | "last";
  /** Beside the code, in a project and in a chat in code mode: the side the chat is on. */
  chatSide: "right" | "left";
  /** Its tabs: the main ones with the name of the chosen one and the rest in a menu, or all of them as icons. */
  tabs: "named" | "all";
  /** Whether the open chats are tabs above the chat too, not only a list in the bar. */
  chatTabs: boolean;
  /** What's chosen is grey and buttons have no frames ("quiet"), or they wear the accent ("colour"). */
  look: "quiet" | "colour";
  /** How strongly the background picture is frosted, in percent (0: as sharp as the picture's own blur leaves it). */
  frost: number;
  /** How an answer's words come in as it's written. */
  words: "fade" | "rise" | "plain";
  /** Whether the text cursor glides to its next place instead of jumping. */
  caret: boolean;
  /** The installed app on Windows: a window of its own with a top bar, not a browser's app window (from its next start). */
  topBar: boolean;
}

const DEFAULT_FROST = 40;
/** (It was only on or off once.) */
const frostOf = (v: unknown) =>
  v === false
    ? 0
    : typeof v === "number" && Number.isFinite(v)
      ? Math.round(Math.min(100, Math.max(0, v)))
      : DEFAULT_FROST;

export const DEFAULT_LAYOUT: Layout = {
  side: "fixed",
  opens: "chat",
  chatSide: "right",
  tabs: "all",
  chatTabs: false,
  look: "quiet",
  frost: DEFAULT_FROST,
  words: "fade",
  caret: true,
  topBar: true,
};

const oneOf = <T extends string>(v: unknown, of: readonly T[], or: T): T => (of.includes(v as T) ? (v as T) : or);
const flag = (v: unknown, or: boolean) => (typeof v === "boolean" ? v : or);

/** A layout with anything missing or odd replaced by the default's. */
export function cleanLayout(l: Partial<Layout> | undefined): Layout {
  const d = DEFAULT_LAYOUT,
    g: Partial<Layout> = l && typeof l === "object" ? l : {};
  return {
    side: oneOf(g.side, ["fixed", "project"] as const, d.side),
    opens: oneOf(g.opens, ["chat", "both", "code", "last"] as const, d.opens),
    chatSide: oneOf(g.chatSide, ["right", "left"] as const, d.chatSide),
    tabs: oneOf(g.tabs, ["named", "all"] as const, d.tabs),
    chatTabs: flag(g.chatTabs, d.chatTabs),
    look: oneOf(g.look, ["quiet", "colour"] as const, d.look),
    frost: frostOf(g.frost),
    words: oneOf(g.words, ["fade", "rise", "plain"] as const, d.words),
    caret: flag(g.caret, d.caret),
    topBar: flag(g.topBar, d.topBar),
  };
}
