// Code colours of the person's own (Settings → Code editor → Code colours → Make your own): one of the themes as a
// start, with the colour and style of each kind of code (keywords, strings, comments…) and the editor's own colours
// changed as they like. A theme for VS Code has hundreds of rules, one per shade of meaning ("keyword.control.flow",
// "storage.type.function"); here each rule is said to be of one kind, by the name of what it colours, and a kind's
// colour is put on every rule of that kind. So one colour changes every keyword, whatever the theme called it, and
// what isn't changed stays exactly as the theme it started from has it.
import type { ThemeData, ThemeRule, ThemeUi } from "./match";
import { KINDS } from "./own-kinds";
import type { OwnToken } from "./own-sample";

export { KINDS, type Kind } from "./own-kinds";
export { OWN_SAMPLE, type OwnToken } from "./own-sample";
import { ts } from "./ts-scopes";

/** The editor's own colours that can be changed. */
export type UiKey = "bg" | "fg" | "selection" | "line" | "number" | "numberActive" | "cursor";
/** `name` and `about` are keys of the codeTools texts (the theme editor shows them). */
export const UI_PARTS: { key: UiKey; name: string; about?: string }[] = [
  { key: "bg", name: "themeEditor.ui.bg" },
  { key: "fg", name: "themeEditor.ui.fg", about: "themeEditor.ui.fgHint" },
  { key: "selection", name: "themeEditor.ui.selection" },
  { key: "line", name: "themeEditor.ui.line", about: "themeEditor.ui.lineHint" },
  { key: "number", name: "themeEditor.ui.number" },
  { key: "numberActive", name: "themeEditor.ui.numberActive" },
  { key: "cursor", name: "themeEditor.ui.cursor" },
];

export interface OwnLook {
  color?: string;
  /** 1 italic, 2 bold (bits); unset: as the theme it started from has it. */ style?: number;
}
export interface OwnTheme {
  id: string;
  name: string;
  /** The theme it started from (an id of data.ts): what isn't changed is as there. */
  base: string;
  kinds: Record<string, OwnLook>;
  ui: Partial<Record<UiKey, string>>;
}

const BY_SCOPE: [string, string][] = KINDS.flatMap((k) => k.scopes.map((s): [string, string] => [s, k.id])).sort(
  (a, b) => b[0].length - a[0].length,
);

/** The kind a name in a theme's rule is of ("keyword.control.flow.ts" is a keyword), "" when it's none of them. For
 *  "a b" (b inside a) it's what b is. */
export function kindOf(selector: string): string {
  const name = selector.trim().split(/\s+/).pop() || "";
  for (const [scope, kind] of BY_SCOPE) if (name === scope || name.startsWith(`${scope}.`)) return kind;
  return "";
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** A colour as typed, when it is one ("#abc", "#aabbcc", with or without how see-through it is): in full, upper case. */
export function hex(raw: unknown): string {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!HEX.test(v)) return "";
  const d = v.slice(1);
  return `#${d.length <= 4 ? [...d].map((c) => c + c).join("") : d}`.toUpperCase();
}
/** Whether a background is a dark one (so the theme is a dark theme). */
export function isDark(bg: string): boolean {
  const h = hex(bg).slice(1, 7);
  if (!h) return true;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
}

/** A saved theme as it may be, or null when it's none. */
export function cleanOwn(v: any, bases: string[]): OwnTheme | null {
  if (!v || typeof v.id !== "string" || !/^own-[\w-]{1,40}$/.test(v.id) || !bases.includes(v.base)) return null;
  const kinds: OwnTheme["kinds"] = {},
    ui: OwnTheme["ui"] = {};
  for (const k of KINDS) {
    const o = v.kinds?.[k.id],
      color = hex(o?.color),
      style = Number.isInteger(o?.style) && o.style >= 0 && o.style <= 3 ? o.style : undefined;
    if (color || style !== undefined)
      kinds[k.id] = { ...(color ? { color } : {}), ...(style !== undefined ? { style } : {}) };
  }
  for (const p of UI_PARTS) {
    const c = hex(v.ui?.[p.key]);
    if (c) ui[p.key] = c;
  }
  // (Its name as it's typed, spaces and all, even none: what's shown for a theme without a name is the store's matter.)
  return {
    id: v.id,
    name: String(v.name ?? "")
      .replace(/\s+/g, " ")
      .slice(0, 40),
    base: v.base,
    kinds,
    ui,
  };
}

/** The theme as the editor reads it: the one it started from, each of its rules given its kind's own colour and
 *  style where one was chosen. A kind the theme has no rule for gets one, before the theme's own (so a narrower rule
 *  of the theme still wins where it's of another kind). */
export function buildOwn(base: ThemeData, own: OwnTheme): ThemeData {
  const rules: ThemeRule[] = [];
  for (const k of KINDS) {
    const o = own.kinds[k.id];
    if (o && (o.color || o.style !== undefined))
      rules.push(o.style !== undefined ? [k.roots, o.color || "", o.style] : [k.roots, o.color || ""]);
  }
  for (const [scopes, color, style] of base.rules) {
    // (A rule for several things is taken apart, since they may be of different kinds.)
    for (const one of scopes.split(",")) {
      const o = own.kinds[kindOf(one)];
      const c = o?.color || color,
        s = o?.style !== undefined ? o.style : style;
      rules.push(s === undefined ? [one.trim(), c] : [one.trim(), c, s]);
    }
  }
  const ui: ThemeUi = { ...base.ui, ...own.ui };
  return { name: own.name, kind: isDark(ui.bg) ? "dark" : "light", source: `${base.name}, changed`, ui, rules };
}

/** A piece of the sample as a theme reads it, and the kind it is. */
export const ownStack = (t: OwnToken) => t[2] || (t[1] ? ts(t[1]) : "source.ts");
export const ownKindOf = (t: OwnToken) => kindOf((t[2] || t[1] || "").replace(/\.(html|ts)$/, ""));
