// The saved terminals (data/terminals.json): read, written whole, and what a new or changed entry is made of, checked.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { SavedTerm } from "../../shared/term";
import { DATA } from "../store";
import { Bad, shells } from "./shells";

const FILE = path.join(DATA, "terminals.json");

// The saved terminals: a JSON file of its own, written whole (a terminal is a small list; this keeps it simple).
export const readSaved = (): SavedTerm[] => {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")).saved || [];
  } catch {
    return [];
  }
};
export function writeSaved(list: SavedTerm[]) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${FILE}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ saved: list }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

/** What a saved entry is made of, checked: an SSH one needs an address and a user; a local one's shell and folder
 *  are kept only when they're real (the shell among the ones found). */
export function savedFrom(b: any, id: string): SavedTerm {
  const kind = b.kind === "ssh" ? "ssh" : "local";
  const out: SavedTerm = { id, kind, name: "" };
  if (kind === "ssh") {
    out.host = String(b.host || "").trim();
    out.user = String(b.user || "").trim();
    const port = Number(b.port) || 22;
    if (!out.host) throw new Bad("An SSH terminal needs the address it goes to.");
    if (!/^[^\s@:]+$/.test(out.host)) throw new Bad("That address doesn't look right (a name or an IP, nothing else).");
    if (!/^[^\s@]+$/.test(out.user)) throw new Bad("An SSH terminal needs the user to go as.");
    if (port < 1 || port > 65535) throw new Bad("That port isn't a port.");
    if (port !== 22) out.port = port;
  } else {
    out.shell = String(b.shell || "");
    if (out.shell && !shells().some((s) => s.id === out.shell)) throw new Bad("That shell isn't on this computer.");
    const folder = String(b.folder || "").trim();
    if (folder && !(fs.existsSync(folder) && fs.statSync(folder).isDirectory()))
      throw new Bad("That folder isn't here.");
    if (folder) out.folder = folder;
  }
  const name = String(b.name ?? "")
    .trim()
    .slice(0, 60);
  out.name =
    name ||
    (kind === "ssh" ? `${out.user}@${out.host}` : shells().find((s) => s.id === out.shell)?.label || "Terminal");
  return out;
}
