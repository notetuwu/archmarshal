// Checks of the settings table and how a value is said to the model.
import { NEVER } from "./never";
import { SETTINGS } from "./settings";
import type { NeverDef, SettingDef } from "./types";

/** Where a forbidden thing is done by the person, said to the model. */
export const neverAnswer = (n: NeverDef) =>
  `That is never done by a chat (${n.why}). The user can do it themselves in Settings → ${n.place}.`;

/** What in Settings (by path) a table entry must never touch: keys, servers, addresses, accounts, mail, apps. */
const FORBIDDEN_PATHS = [
  /^ai\.keys/,
  /^ai\.servers/,
  /^ai\.ollamaUrl/,
  /^ai\.strataUrl/,
  /^ai\.basalt(Url|Dir|Packs|Last)/,
  /^ai\.geminiProject/,
  /^ai\.strataModel/,
  /^mail/,
  /^apps/,
];

/** What's wrong with the table (empty: nothing): an entry that reaches into what NEVER keeps, two with one id. */
export function tableProblems(table: SettingDef[] = SETTINGS): string[] {
  const out: string[] = [],
    seen = new Set<string>();
  for (const s of table) {
    if (seen.has(s.id)) out.push(`${s.id}: twice`);
    seen.add(s.id);
    if (NEVER.some((n) => n.id === s.id)) out.push(`${s.id}: is one of NEVER`);
    if (s.path && FORBIDDEN_PATHS.some((r) => r.test(s.path!)))
      out.push(`${s.id}: reaches ${s.path}, which no model may`);
    if (/key|token|secret|password|sign.?in|account|address|url|grant|approv|kept/i.test(`${s.id} ${s.path || ""}`))
      out.push(`${s.id}: sounds like something no model may`);
    if (s.where === "server" && !s.path) out.push(`${s.id}: kept on the server, but says nowhere`);
    if (s.kind === "choice" && !s.choices?.length) out.push(`${s.id}: a choice of nothing`);
  }
  return out;
}

/** The value as Settings says it ("128k", "On", "Female voice 1"). */
export function sayValue(s: SettingDef, v: unknown): string {
  if (v === undefined || v === null) return "not known";
  if (s.kind === "bool") return v === true ? "On" : v === false ? "Off" : String(v);
  if (s.kind === "installed") return v === true ? "installed" : v === false ? "not installed" : String(v);
  const c = s.choices?.find(([x]) => x === v);
  if (c) return c[1];
  if (s.kind === "text") return v === "" ? "(empty)" : `"${String(v)}"`;
  if (s.kind === "model") return v === "" ? "none picked" : String(v);
  if (s.kind === "number" && typeof v === "number") return `${v.toLocaleString("en")}${s.unit ? ` ${s.unit}` : ""}`;
  return typeof v === "string" ? v : JSON.stringify(v);
}
