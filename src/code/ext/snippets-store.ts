// Which snippets there are for a file: the built-in ones of its language (less those switched off), the person's own
// (kept on the server, edited in Settings → Code editor → Snippets), the folder's own (.vscode/*.code-snippets) and
// those of the snippet packs installed from Open VSX (server/code/snippets.ts keeps only their snippet files). The
// person's, the folder's and the packs' are in VS Code's format, where a snippet may have several prefixes and its
// body may be a list of lines.
import { api, post, put } from "../../api";
import { BUILT_IN, SETS, languageOf, type SnippetDef } from "./snippets-builtin";

/** A snippet as VS Code's files have it. */
export interface RawSnippet {
  prefix: string | string[];
  body: string | string[];
  description?: string;
  scope?: string;
}
export type RawSnippets = Record<string, RawSnippet>;

interface Scoped extends SnippetDef {
  scope: string[];
}
const bodyOf = (b: string | string[]) => (Array.isArray(b) ? b.join("\n") : b);
/** A file's snippets, one for each prefix. `langs`: the languages the whole file is for (a pack's language file). */
function read(list: RawSnippets, from: SnippetDef["from"], langs: string[] = [], pack?: SnippetDef["pack"]): Scoped[] {
  const out: Scoped[] = [];
  for (const [name, s] of Object.entries(list)) {
    const scope = langs.length
      ? langs
      : (s.scope || "")
          .split(",")
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean);
    const prefixes = (Array.isArray(s.prefix) ? s.prefix : [s.prefix]).filter((p) => typeof p === "string" && p.trim());
    for (const prefix of prefixes)
      out.push({
        prefix,
        body: bodyOf(s.body),
        description: s.description || name,
        from,
        name,
        scope,
        prefixes,
        ...(pack ? { pack } : {}),
      });
  }
  return out;
}

// ---- The person's own: asked for once, and again after Settings changed them ----
let own: Scoped[] = [],
  ownRaw: Promise<RawSnippets> | null = null;
export function loadOwn(again = false): Promise<RawSnippets> {
  if (!ownRaw || again) {
    const p = api<{ snippets: RawSnippets }>("/api/code/x/snippets").then((r) => {
      own = read(r.snippets, "yours");
      return r.snippets;
    });
    p.catch(() => {
      if (ownRaw === p) ownRaw = null;
    });
    ownRaw = p;
  }
  return ownRaw;
}
export async function saveOwn(list: RawSnippets): Promise<RawSnippets> {
  const r = await put<{ snippets: RawSnippets }>("/api/code/x/snippets", { snippets: list });
  own = read(r.snippets, "yours");
  ownRaw = Promise.resolve(r.snippets);
  return r.snippets;
}

// ---- What's switched off of the built-in ones, and the packs: asked for once, and again after Settings changed them ----
/** A snippet pack installed from Open VSX, as Settings lists it. */
export interface PackInfo {
  id: string;
  title: string;
  publisher: string;
  version: string;
  description: string;
  on: boolean;
  installedAt: number;
  files: { languages: string[]; count: number }[];
}
export interface Extra {
  off: { sets: string[]; ones: string[] };
  packs: PackInfo[];
}
/** What the server answers with: the packs that are on come with their snippets. */
interface ExtraReply extends Extra {
  snippets: Record<string, { languages: string[]; snippets: RawSnippets }[]>;
}

let extra: Extra = { off: { sets: [], ones: [] }, packs: [] },
  packs: Scoped[] = [],
  extraP: Promise<Extra> | null = null;
const listeners = new Set<() => void>();
function take(r: ExtraReply): Extra {
  extra = { off: r.off, packs: r.packs };
  packs = r.packs
    .filter((p) => p.on)
    .flatMap((p) =>
      (r.snippets[p.id] || []).flatMap((f) => read(f.snippets, "pack", f.languages, { id: p.id, title: p.title })),
    );
  for (const f of listeners) f();
  return extra;
}
export function loadExtra(again = false): Promise<Extra> {
  if (!extraP || again) {
    const p = api<ExtraReply>("/api/code/x/snippets/extra").then(take);
    p.catch(() => {
      if (extraP === p) extraP = null;
    });
    extraP = p;
  }
  return extraP;
}
/** Is told when what's switched off or the packs changed (Settings' lists follow it). */
export function onExtra(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
export const currentExtra = () => extra;
const settle = (p: Promise<ExtraReply>) => {
  const q = p.then(take);
  extraP = q;
  q.catch(() => {
    if (extraP === q) extraP = null;
  });
  return q;
};
/** Switches built-in sets (by id) and single snippets ("js:function") off: the lists given are all that's off. */
export const saveOff = (off: Extra["off"]) => settle(put<ExtraReply>("/api/code/x/snippets/off", off));
export const installPack = (id: string) => settle(post<ExtraReply>("/api/code/x/snippets/packs", { id }));
export const switchPack = (id: string, on: boolean) =>
  settle(put<ExtraReply>("/api/code/x/snippets/packs", { id, on }));
export const removePack = (id: string) =>
  settle(api<ExtraReply>(`/api/code/x/snippets/packs?${new URLSearchParams({ id })}`, { method: "DELETE" }));

// ---- A folder's own: read when a file of it is first completed in, and looked at again every little while ----
const FOLDER_MS = 15_000;
const folders = new Map<string, { list: Scoped[]; at: number; busy: boolean }>();
function folderOf(root: string): Scoped[] {
  let f = folders.get(root);
  if (!f) folders.set(root, (f = { list: [], at: 0, busy: false }));
  const entry = f;
  if (!entry.busy && Date.now() - entry.at > FOLDER_MS) {
    entry.busy = true;
    api<{ files: { file: string; snippets: RawSnippets }[] }>(
      `/api/code/x/snippets/folder?${new URLSearchParams({ root })}`,
    )
      .then(
        (r) => {
          entry.list = r.files.flatMap((x) => read(x.snippets, "folder"));
        },
        () => {
          /* the folder is gone, or the server is: what was read stays */
        },
      )
      .finally(() => {
        entry.busy = false;
        entry.at = Date.now();
      });
  }
  return entry.list;
}

/** The built-in snippets of a language that are on. */
function builtIn(lang: string): SnippetDef[] {
  const { sets, ones } = extra.off;
  if (!sets.length && !ones.length) return BUILT_IN[lang] || [];
  return SETS.filter((s) => s.langs.includes(lang) && !sets.includes(s.id)).flatMap((s) =>
    s.list.filter((d) => !ones.includes(d.id!)),
  );
}

/** The snippets for a file (as the code view names it; `root`: its folder, when it's one on disk). The person's own
 *  come before the folder's, those before the packs' and those before the built-in ones with the same prefix. */
export function snippetsFor(path: string, root: string | null): SnippetDef[] {
  const lang = languageOf(path);
  void loadOwn().catch(() => {});
  void loadExtra().catch(() => {});
  const fits = (s: Scoped) => !s.scope.length || (!!lang && s.scope.includes(lang));
  // (The same snippet twice, in the person's and the folder's say, is offered once.)
  const seen = new Set<string>();
  return [
    ...own.filter(fits),
    ...(root ? folderOf(root).filter(fits) : []),
    ...packs.filter(fits),
    ...builtIn(lang),
  ].filter((s) => {
    const k = `${s.prefix}\0${s.body}`;
    return !seen.has(k) && !!seen.add(k);
  });
}
/** Gets the person's, the packs' and a folder's snippets ready before they're first needed. */
export function warmSnippets(root: string | null) {
  void loadOwn().catch(() => {});
  void loadExtra().catch(() => {});
  if (root) folderOf(root);
}
