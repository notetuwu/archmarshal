// Cards: what a tool's result shows, described as data and drawn by the portal in the person's theme.

export interface Card {
  /** The small line above the title ("Route", "Money"); the app's name goes before it by itself. */
  kicker?: string;
  /** A name (a person, a sender) drawn as a round badge with its initials beside the title. */
  avatar?: string;
  title: string;
  text?: string;
  chips?: Chip[];
  /** Big numbers side by side. */
  stats?: { label: string; value: string; note?: string; tone?: Tone }[];
  /** Amounts as bars (the longest is the largest value). */
  bars?: { label: string; value: number; text: string }[];
  map?: CardMap;
  /** A list. More than `rowsShown` (default 8): the rest fold away behind "Show all". */
  rows?: Row[];
  rowsShown?: number;
  /** A longer text in a box that scrolls (an email, a document). */
  body?: string;
  /** A quiet line at the bottom, left of the buttons. */
  note?: string;
  /** How it stands, after something was done ("Applied"). */
  status?: Chip;
  actions?: Action[];
}
export type Tone = "ok" | "warn";
export interface Chip {
  text: string;
  tone?: Tone;
}
export interface Row {
  /** A number or letter in a circle before the row ("1", "S"). */
  badge?: string;
  /** In place of a badge: a name (a person, a sender) drawn as a round badge with its initials. */
  avatar?: string;
  title: string;
  /** A web address (http or https) the title links to; it opens in a new tab. */
  link?: string;
  /** The title in normal weight, for a row that needs less attention than the others (a read email among unread). */
  quiet?: boolean;
  /** Right-aligned next to the title (a date, an amount). */
  right?: string;
  /** A second line as readable as the title (an email's subject under its sender); `lines` are greyer. */
  sub?: string;
  lines?: string[];
  chips?: Chip[];
  actions?: Action[];
}
export interface CardMap {
  points: {
    lat: number;
    lng: number;
    label?: string;
    /** "pin": a numbered pin (`n`); "start": a ring; "dot": a small dot. */ kind?: "pin" | "start" | "dot";
    n?: number;
  }[];
  lines?: { points: [number, number][]; dashed?: boolean; /** Thinner and greyer (a side trip). */ quiet?: boolean }[];
}

/** A button, on a card or on one of its rows. */
export type Action = { label: string; primary?: boolean } &
  /** Show the app's page, with `target` handed to it ("portal-open" in Injected). */
  (
    | { do: "open"; target?: unknown }
    /** Pin something as what the chat is about: `label` shows above the message box, `value` comes back in every tool
     *  call's context.focus. */
    | { do: "ask"; focus: { label: string; value: unknown } }
    /** Call one of the app's tools directly, without the model (Apply, Accept). Its result's card replaces this one. */
    | { do: "call"; tool: string; args?: Record<string, unknown>; confirm?: string }
    /** Download from the app: a path on its server. */
    | { do: "download"; path: string }
    /** Send this as the person's next message. */
    | { do: "say"; text: string }
  );
