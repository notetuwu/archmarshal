// Looking at a snippet pack before it's installed: the extension downloaded and its snippet files read, nothing kept
// on disk (what was looked at lately is kept a while in memory, ready to install).
import path from "node:path";
import { Bad, clean, ID, mb, MAX_FILE, type Snippets } from "./common";
import { parseJsonc } from "./jsonc";
import {
  fetchFrom,
  fetchJson,
  MAX_ENTRY,
  MAX_PACK_FILES,
  MAX_PACK_SNIPPETS,
  MAX_SNIPPET_BYTES,
  MAX_VSIX,
  REGISTRY,
} from "./registry";
import { readState, type PackFile } from "./state";
import { unzip, zipEntries } from "./zip";

/** Older snippet files group their snippets under a scope (".source.go": {…}), as VS Code still reads them: the
 *  groups are opened up. */
export function flatten(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, any>)) {
    const group =
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      !("body" in v) &&
      Object.values(v).some((x: any) => x && typeof x === "object" && "body" in x);
    if (group) {
      for (const [n, x] of Object.entries(v)) if (!(n in out)) out[n] = x;
    } else out[k] = v;
  }
  return out;
}

export interface Look {
  id: string;
  title: string;
  publisher: string;
  description: string;
  version: string;
  downloads: number;
  rating: number | null;
  reviews: number;
  license: string;
  homepage: string;
  files: { languages: string[]; count: number }[];
  total: number;
  sample: { prefix: string; name: string; languages: string[] }[];
  installed: boolean;
}
/** What was looked at lately, ready to install without downloading it again. */
export const looked = new Map<string, { at: number; look: Look; files: PackFile[] }>();
export const LOOK_MS = 15 * 60_000;

/** Downloads an extension and reads its snippet files, keeping nothing on disk. */
export async function lookAt(id: string): Promise<{ look: Look; files: PackFile[] }> {
  if (!ID.test(id)) throw new Bad(400, "That isn't an extension's id (publisher.name).");
  const hit = looked.get(id);
  if (hit && Date.now() - hit.at < LOOK_MS)
    return { look: { ...hit.look, installed: readState().packs.some((p) => p.id === id) }, files: hit.files };
  const [ns, name] = id.split(".");
  const meta = await fetchJson(
    `${REGISTRY}/api/${encodeURIComponent(ns)}/${encodeURIComponent(name)}`,
    "extension's details",
  );
  if (meta?.error || typeof meta?.files?.download !== "string")
    throw new Bad(404, "Open VSX doesn't have that extension (anymore), or it can't be downloaded.");
  const sizes = Object.values(meta.downloadSizes || {}).filter((n): n is number => typeof n === "number");
  if (sizes.length && Math.min(...sizes) > MAX_VSIX)
    throw new Bad(
      413,
      `${meta.displayName || id} is ${mb(Math.min(...sizes))}: more than the ${mb(MAX_VSIX)} a snippet pack may be. It's likely much more than snippets.`,
    );
  const vsix = await fetchFrom(meta.files.download, MAX_VSIX, "extension file");
  const entries = zipEntries(vsix);
  const manifest = entries.get("extension/package.json");
  if (!manifest) throw new Bad(400, "The extension has no package.json, so what's in it can't be told.");
  let pkg: any;
  try {
    pkg = parseJsonc(unzip(vsix, manifest, MAX_FILE).toString("utf8"));
  } catch (e) {
    throw e instanceof Bad ? e : new Bad(400, "The extension's package.json can't be read.");
  }
  const contributed: any[] = Array.isArray(pkg?.contributes?.snippets) ? pkg.contributes.snippets : [];
  // The files it names, each with the languages it's for (one file may be named for several).
  const byFile = new Map<string, Set<string>>();
  for (const c of contributed) {
    if (typeof c?.path !== "string") continue;
    const rel = path.posix.normalize(path.posix.join("extension", c.path.replace(/\\/g, "/")));
    if (!rel.startsWith("extension/") || rel.includes("..")) continue;
    const langs = byFile.get(rel) || new Set<string>();
    for (const l of Array.isArray(c.language) ? c.language : [c.language])
      if (typeof l === "string" && /^[\w.+-]{1,60}$/.test(l)) langs.add(l.toLowerCase());
    byFile.set(rel, langs);
  }
  const files: PackFile[] = [];
  const counts: number[] = [];
  let bytes = 0,
    total = 0;
  for (const [rel, langs] of [...byFile].slice(0, MAX_PACK_FILES)) {
    const e = entries.get(rel);
    if (!e) continue;
    const text = unzip(vsix, e, MAX_ENTRY);
    bytes += text.length;
    if (bytes > MAX_SNIPPET_BYTES)
      throw new Bad(413, `Its snippet files come to more than ${mb(MAX_SNIPPET_BYTES)}: too much for a snippet pack.`);
    let snippets: Snippets;
    try {
      snippets = clean(flatten(parseJsonc(text.toString("utf8"))), false);
    } catch {
      continue; /* a file that isn't snippets as VS Code reads them is left out */
    }
    const n = Object.values(snippets).filter((s) => (Array.isArray(s.prefix) ? s.prefix.length : s.prefix)).length;
    if (!n) continue;
    total += n;
    if (total > MAX_PACK_SNIPPETS)
      throw new Bad(413, `It has more than ${MAX_PACK_SNIPPETS} snippets: too many to offer as you type.`);
    files.push({ file: rel.slice("extension/".length), languages: [...langs], snippets });
    counts.push(n);
  }
  const sample: Look["sample"] = [];
  for (const f of files)
    for (const [n, s] of Object.entries(f.snippets)) {
      if (sample.length >= 60) break;
      const prefix = Array.isArray(s.prefix) ? s.prefix[0] : s.prefix;
      if (prefix) sample.push({ prefix, name: s.description || n, languages: f.languages });
    }
  const look: Look = {
    id,
    title: String(meta.displayName || name),
    publisher: String(meta.namespaceDisplayName || ns),
    description: String(meta.description || ""),
    version: String(meta.version || ""),
    downloads: Number(meta.downloadCount) || 0,
    rating: typeof meta.averageRating === "number" ? meta.averageRating : null,
    reviews: Number(meta.reviewCount) || 0,
    license: typeof meta.license === "string" ? meta.license : "",
    homepage:
      typeof meta.homepage === "string" ? meta.homepage : typeof meta.repository === "string" ? meta.repository : "",
    files: files.map((f, i) => ({ languages: f.languages, count: counts[i] })),
    total,
    sample,
    installed: readState().packs.some((p) => p.id === id),
  };
  // (Only a few are kept, and not for long.)
  for (const [k, v] of looked) if (Date.now() - v.at > LOOK_MS || looked.size > 6) looked.delete(k);
  looked.set(id, { at: Date.now(), look, files });
  return { look, files };
}
