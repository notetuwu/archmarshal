// Skills: folders of instructions for one kind of task (a SKILL.md with a name and a description on top, and
// whatever files it refers to), in the open "Agent Skills" form. They are got from GitHub repositories that hold them
// (github.com/anthropics/skills to begin with; the person can add others), kept in data/skills, and switched on or off
// in Settings → Skills. The chat is told the names and descriptions of the ones that are on, and reads a skill's text
// when a request matches it (apps/skills.ts).
//
// What a skill is NOT here: a program. Many skills come with scripts for a model that can run code; the chat can't
// run anything, so those are instructions only, and the list says so.
//
//   GET  /api/skills                       the ones here, and the places to get more from
//   GET  /api/skills/catalog?source=…      what one place offers (?fresh=1 asks GitHub again)
//   GET  /api/skills/browse?q=…            the public directory (skills.sh): skills for some words, or the most installed
//   GET  /api/skills/describe?source=&id=  what one of those says it is for
//   POST /api/skills/install {source, path} | {source, skillId}
//   POST /api/skills/remove {id}           POST /api/skills/enable {id, on}
//   POST /api/skills/sources {add} | {remove}
import fs from "node:fs";
import path from "node:path";
import { DATA } from "./store";

const DIR = path.join(DATA, "skills"),
  STATE_FILE = path.join(DIR, "skills.json");
const DEFAULT_SOURCE = "anthropics/skills";
/** Limits for one skill: an instruction folder is small; anything past these isn't one. */
const MAX_FILES = 250,
  MAX_BYTES = 20e6,
  MAX_FILE = 6e6;

interface State {
  sources: string[];
  off: string[];
}
function readState(): State {
  let s: any = null;
  try {
    s = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    /* none yet */
  }
  const sources = (Array.isArray(s?.sources) ? s.sources : []).filter(
    (x: unknown): x is string => typeof x === "string" && !!parseSource(x),
  );
  return {
    sources: [...new Set([DEFAULT_SOURCE, ...sources])],
    off: (Array.isArray(s?.off) ? s.off : []).filter((x: unknown) => typeof x === "string"),
  };
}
function writeState(s: State) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

/** "owner/repo", as typed or pasted as a GitHub address. */
function parseSource(text: string): { owner: string; repo: string } | null {
  const m = text
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "")
    .match(/^([\w.-]{1,60})\/([\w.-]{1,100})(?:\/tree\/[^/]+)?$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

// ---- A SKILL.md ------------------------------------------------------------------------------------------------------

/** The name and description on top of a SKILL.md (its YAML front matter: plain, quoted, or a folded block), and the
 *  text under them. */
export function readSkillFile(text: string): { name: string; description: string; license: string; body: string } {
  const m = text.replace(/^﻿/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const fields: Record<string, string> = {};
  if (m) {
    const lines = m[1].split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const kv = lines[i].match(/^([A-Za-z][\w-]*):\s*(.*)$/);
      if (!kv) continue;
      let value = kv[2].trim();
      // A block (`>` or `|`, or nothing after the colon): the indented lines that follow.
      if (/^[>|][+-]?$/.test(value) || !value) {
        const block: string[] = [];
        while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || !lines[i + 1].trim()))
          block.push(lines[++i].trim());
        value = block.join(" ").replace(/\s+/g, " ").trim();
      } else if (/^".*"$/.test(value) || /^'.*'$/.test(value)) value = value.slice(1, -1).replace(/\\"/g, '"');
      fields[kv[1].toLowerCase()] = value;
    }
  }
  return {
    name: (fields.name || "").slice(0, 80),
    description: (fields.description || "").slice(0, 1200),
    license: (fields.license || "").slice(0, 120),
    body: (m ? m[2] : text).trim(),
  };
}

// ---- The ones here ---------------------------------------------------------------------------------------------------

export interface Skill {
  /** Its folder in data/skills, and the name the model calls it by. */
  id: string;
  name: string;
  description: string;
  license: string;
  enabled: boolean;
  /** Where it was got from ("anthropics/skills"), "" for a folder put there by hand or written by a chat. */
  source: string;
  files: number;
  bytes: number;
  /** Written (or last changed) by a chat with skill_write, after the person read it: not from a directory. */
  byChat?: boolean;
  /** It comes with scripts: the chat can read them but can't run them. */
  scripts: boolean;
}
const isScript = (file: string) => /\.(py|sh|js|mjs|ts|rb|ps1|bat)$/i.test(file);
function walk(dir: string, rel = ""): { file: string; bytes: number }[] {
  const out: { file: string; bytes: number }[] = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const at = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, at));
    else if (e.isFile() && e.name !== ".source.json")
      out.push({ file: at, bytes: fs.statSync(path.join(dir, at)).size });
  }
  return out;
}
export function installedSkills(): Skill[] {
  if (!fs.existsSync(DIR)) return [];
  const off = new Set(readState().off);
  return fs
    .readdirSync(DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .flatMap((e): Skill[] => {
      const dir = path.join(DIR, e.name);
      let head: ReturnType<typeof readSkillFile>;
      try {
        head = readSkillFile(fs.readFileSync(path.join(dir, "SKILL.md"), "utf8"));
      } catch {
        return [];
      }
      let source = "",
        byChat = false;
      try {
        const o = JSON.parse(fs.readFileSync(path.join(dir, ".source.json"), "utf8"));
        source = String(o.source || "");
        byChat = o.by === "chat";
      } catch {
        /* put there by hand */
      }
      const files = walk(dir);
      return [
        {
          id: e.name,
          name: head.name || e.name,
          description: head.description,
          license: head.license,
          enabled: !off.has(e.name),
          source,
          ...(byChat ? { byChat } : {}),
          files: files.length,
          bytes: files.reduce((a, f) => a + f.bytes, 0),
          scripts: files.some((f) => isScript(f.file)),
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A skill's folder, for one that is here (null otherwise): never a path outside data/skills. */
function skillDir(id: string): string | null {
  if (!/^[a-z0-9][a-z0-9._-]{0,60}$/i.test(id)) return null;
  const dir = path.join(DIR, id);
  return fs.existsSync(path.join(dir, "SKILL.md")) ? dir : null;
}
/** What the model reads when it takes a skill up: the instructions, and which other files it could open. */
export function skillText(id: string): { text: string; files: string[] } | null {
  const dir = skillDir(id);
  if (!dir) return null;
  return {
    text: readSkillFile(fs.readFileSync(path.join(dir, "SKILL.md"), "utf8")).body,
    files: walk(dir)
      .map((f) => f.file)
      .filter((f) => f !== "SKILL.md"),
  };
}
/** One of a skill's own files, as text (a file it refers to: a reference, a template, a script to read). */
export function skillFile(id: string, file: string): string | null {
  const dir = skillDir(id);
  if (!dir) return null;
  const full = path.resolve(dir, file);
  if (!full.startsWith(dir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  const data = fs.readFileSync(full);
  // (Something that isn't text: a font, a picture.)
  if (data.subarray(0, 4000).includes(0)) return null;
  return data.toString("utf8");
}

// ---- Getting them: a repository on GitHub -----------------------------------------------------------------------------

/** A skill a place offers. path: its folder in the repository ("" when the repository is one skill). */
interface Offered {
  source: string;
  path: string;
  id: string;
  name: string;
  description: string;
  license: string;
  files: number;
  bytes: number;
  scripts: boolean;
  installed: boolean;
}
type Listed = Omit<Offered, "installed">;
interface Repo {
  at: number;
  key: string;
  src: { owner: string; repo: string };
  files: { path: string; size: number }[];
}
const repos = new Map<string, Repo>(),
  lists = new Map<string, { at: number; skills: Listed[] }>();
const HEADERS = { "User-Agent": "archmarshal", Accept: "application/vnd.github+json" };
const raw = (src: { owner: string; repo: string }, branch: string, file: string) =>
  `https://raw.githubusercontent.com/${src.owner}/${src.repo}/${encodeURIComponent(branch)}/${file.split("/").map(encodeURIComponent).join("/")}`;
const idOf = (dir: string, repo: string) =>
  (dir.split("/").pop() || repo)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 60) || "skill";

/** Runs `work` on each item, a few at a time. */
async function each<T, R>(items: T[], n: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]);
      }
    }),
  );
  return out;
}

/** The files of a repository, asked of GitHub at most every six hours (one request). */
async function repoFiles(source: string, fresh = false): Promise<Repo> {
  const src = parseSource(source);
  if (!src) throw new Error("A place to get skills from is a GitHub repository: owner/name.");
  const key = `${src.owner}/${src.repo}`.toLowerCase(),
    hit = repos.get(key);
  if (hit && !fresh && Date.now() - hit.at < 6 * 3600e3) return hit;
  const res = await fetch(`https://api.github.com/repos/${src.owner}/${src.repo}/git/trees/HEAD?recursive=1`, {
    headers: HEADERS,
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 404) throw new Error(`There is no public repository ${src.owner}/${src.repo} on GitHub.`);
  if (res.status === 403 || res.status === 429)
    throw new Error("GitHub answers only so many of these an hour, and that's used up for now. Try again in a while.");
  if (!res.ok) throw new Error(`GitHub said ${res.status}.`);
  const d: any = await res.json();
  const files = (Array.isArray(d.tree) ? d.tree : [])
    .filter((t: any) => t.type === "blob" && typeof t.path === "string")
    .map((t: any) => ({ path: t.path as string, size: Number(t.size) || 0 }));
  const out: Repo = { at: Date.now(), key, src, files };
  repos.set(key, out);
  return out;
}
/** The folders of a repository that are skills (each has a SKILL.md). */
const skillDirs = (r: Repo) =>
  r.files.filter((f) => /(^|\/)SKILL\.md$/.test(f.path)).map((f) => f.path.replace(/\/?SKILL\.md$/, ""));
/** One skill of a repository, by its folder: its SKILL.md is read for the name and description (null: none there). */
async function offeredAt(r: Repo, dir: string): Promise<Listed | null> {
  if (!r.files.some((f) => f.path === (dir ? `${dir}/SKILL.md` : "SKILL.md"))) return null;
  try {
    const res = await fetch(raw(r.src, "HEAD", dir ? `${dir}/SKILL.md` : "SKILL.md"), {
      headers: { "User-Agent": HEADERS["User-Agent"] },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const head = readSkillFile(await res.text()),
      own = r.files.filter((f) => !dir || f.path.startsWith(`${dir}/`));
    return {
      source: r.key,
      path: dir,
      id: idOf(dir, r.src.repo),
      name: head.name || idOf(dir, r.src.repo),
      description: head.description,
      license: head.license,
      files: own.length,
      bytes: own.reduce((a, f) => a + f.size, 0),
      scripts: own.some((f) => isScript(f.path)),
    };
  } catch {
    return null;
  }
}
/** Every skill of a repository, with its name and description (each SKILL.md is read; kept for six hours). */
async function tree(source: string, fresh = false): Promise<{ skills: Listed[] }> {
  const r = await repoFiles(source, fresh),
    hit = lists.get(r.key);
  if (hit && !fresh && hit.at >= r.at) return hit;
  const skills = (await each(skillDirs(r).slice(0, 300), 8, (dir) => offeredAt(r, dir)))
    .filter((s): s is Listed => !!s)
    .sort((a, b) => a.name.localeCompare(b.name));
  const out = { at: Date.now(), skills };
  lists.set(r.key, out);
  return out;
}

// ---- Finding one for a topic -------------------------------------------------------------------------------------------

/** A skill found for a topic. installs: how many people got it through skills.sh (0: found in the person's own places). */
export interface Found extends Offered {
  installs: number;
  link: string;
}
const searches = new Map<string, { at: number; found: Found[] }>();

/** Skills that fit a topic: from skills.sh (a public directory of skills in GitHub repositories, which is asked with
 *  the topic's words and nothing else), and from the places the person lists in Settings → Skills. Each is looked up
 *  in its repository, so it can be installed from here; one whose repository can't be read is left out. Kept for an
 *  hour, so the list a button was on can be shown again. */
export async function findSkills(query: string): Promise<Found[]> {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80),
    hit = searches.get(q);
  if (!q) return [];
  if (hit && Date.now() - hit.at < 3600e3) return withInstalled(hit.found);
  const words = q.split(" ").filter((w) => w.length > 1);
  const found: Found[] = [];
  const add = (s: Listed, installs: number) => {
    if (!found.some((x) => x.source === s.source && x.path === s.path))
      found.push({ ...s, installed: false, installs, link: `https://github.com/${s.source}/tree/HEAD/${s.path}` });
  };
  // The directory: what it knows by that name, most installed first.
  try {
    const res = await fetch(`https://skills.sh/api/search?q=${encodeURIComponent(q)}`, {
      headers: { "User-Agent": HEADERS["User-Agent"], Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    const d: any = res.ok ? await res.json() : null;
    const hits: { source: string; skillId: string; name: string; installs: number }[] = (
      Array.isArray(d?.skills) ? d.skills : []
    )
      .filter((x: any) => typeof x?.source === "string" && parseSource(x.source) && typeof x.skillId === "string")
      .slice(0, 10)
      .map((x: any) => ({
        source: x.source,
        skillId: x.skillId,
        name: String(x.name || x.skillId),
        installs: Number(x.installs) || 0,
      }));
    // (At most five repositories are opened for one search: each costs one of GitHub's hourly requests.)
    const sources = [...new Set(hits.map((h) => h.source))].slice(0, 5);
    await each(sources, 3, async (source) => {
      try {
        const r = await repoFiles(source),
          dirs = skillDirs(r);
        for (const h of hits.filter((x) => x.source === source)) {
          const dir =
            dirs.find((d2) => (d2.split("/").pop() || "").toLowerCase() === h.skillId.toLowerCase()) ??
            dirs.find((d2) => idOf(d2, r.src.repo) === h.skillId.toLowerCase());
          const s = dir === undefined ? null : await offeredAt(r, dir);
          if (s) add(s, h.installs);
        }
      } catch {
        /* that repository can't be read now: its skills are left out */
      }
    });
  } catch {
    /* the directory doesn't answer: the person's own places are still looked through */
  }
  // The person's own places: what matches every word of the topic.
  for (const source of readState().sources) {
    try {
      for (const s of (await tree(source)).skills)
        if (words.every((w) => `${s.name} ${s.description}`.toLowerCase().includes(w))) add(s, 0);
    } catch {
      /* not readable now */
    }
  }
  found.sort((x, y) => y.installs - x.installs);
  const out = found.slice(0, 8);
  searches.set(q, { at: Date.now(), found: out });
  return withInstalled(out);
}
function withInstalled(found: Found[]): Found[] {
  const have = new Set(installedSkills().map((s) => s.id));
  return found.map((s) => ({ ...s, installed: have.has(s.id) }));
}

async function catalog(
  source: string,
  fresh: boolean,
): Promise<{ source: string; skills: Offered[]; truncated: boolean }> {
  const t = await tree(source, fresh),
    have = new Set(installedSkills().map((s) => s.id));
  return { source, skills: t.skills.map((s) => ({ ...s, installed: have.has(s.id) })), truncated: false };
}

/** Downloads one skill's folder into data/skills. A file that would land outside it, or a folder past the limits,
 *  stops it, and nothing half-written is left. */
export async function install(source: string, dir: string): Promise<Skill> {
  const src = parseSource(source);
  if (!src) throw new Error("No such place.");
  const t = await repoFiles(source),
    offered = await offeredAt(t, dir);
  if (!offered) throw new Error("That skill isn't there any more. Look again.");
  const own = t.files.filter((f) => !dir || f.path.startsWith(`${dir}/`));
  if (own.length > MAX_FILES || own.reduce((a, f) => a + f.size, 0) > MAX_BYTES)
    throw new Error(`${offered.name} is too large to be a skill (${own.length} files): not installed.`);
  const target = path.join(DIR, offered.id),
    tmp = `${target}.getting`;
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    await each(own, 6, async (f) => {
      const rel = dir ? f.path.slice(dir.length + 1) : f.path,
        full = path.resolve(tmp, rel);
      if (!full.startsWith(tmp + path.sep) || f.size > MAX_FILE) return;
      const r = await fetch(raw(src, "HEAD", f.path), {
        headers: { "User-Agent": HEADERS["User-Agent"] },
        signal: AbortSignal.timeout(60_000),
      });
      if (!r.ok) throw new Error(`${rel} couldn't be downloaded (GitHub said ${r.status}).`);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, Buffer.from(await r.arrayBuffer()));
    });
    if (!fs.existsSync(path.join(tmp, "SKILL.md"))) throw new Error("The download has no SKILL.md.");
    fs.writeFileSync(
      path.join(tmp, ".source.json"),
      JSON.stringify({ source: `${src.owner}/${src.repo}`, path: dir, at: new Date().toISOString() }),
    );
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(tmp, target);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  // (Got again after being switched off: it's on.)
  const s = readState();
  writeState({ ...s, off: s.off.filter((x) => x !== offered.id) });
  return installedSkills().find((x) => x.id === offered.id)!;
}

// ---- The directory, to browse ------------------------------------------------------------------------------------------
// skills.sh lists skills of many GitHub repositories with how often each was installed through it (the nearest thing
// to a rating there is). Browsing asks only the directory (fast, no GitHub requests); what a skill says about itself
// is read from its repository when its row is shown, and its files are listed only when it's installed, because
// GitHub answers no more than 60 listings an hour.

/** A skill as the directory lists it. page: where the directory shows it. */
interface Listing {
  source: string;
  skillId: string;
  name: string;
  installs: number;
  installed: boolean;
  page: string;
}
const listings = new Map<string, { at: number; list: Omit<Listing, "installed">[] }>();
/** What's asked when nothing is typed: a few broad words, merged, the most installed first. */
const POPULAR = ["skill", "code", "design", "write", "test", "docs", "data"];

async function directory(q: string, limit: number): Promise<Omit<Listing, "installed">[]> {
  const res = await fetch(`https://skills.sh/api/search?q=${encodeURIComponent(q)}&limit=${limit}`, {
    headers: { "User-Agent": HEADERS["User-Agent"], Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`The skills directory (skills.sh) said ${res.status}.`);
  const d: any = await res.json();
  return (Array.isArray(d?.skills) ? d.skills : [])
    .filter(
      (x: any) =>
        typeof x?.source === "string" &&
        parseSource(x.source) &&
        typeof x.skillId === "string" &&
        x.skillId.length <= 80,
    )
    .map((x: any) => ({
      source: x.source as string,
      skillId: x.skillId as string,
      name: String(x.name || x.skillId).slice(0, 80),
      installs: Number(x.installs) || 0,
      page: `https://skills.sh/${x.source}/${encodeURIComponent(x.skillId)}`,
    }));
}
/** The directory's skills for some words, or its most installed ones when none are given. Kept for an hour. */
async function browse(query: string): Promise<Listing[]> {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60),
    hit = listings.get(q);
  let list = hit && Date.now() - hit.at < 3600e3 ? hit.list : null;
  if (!list) {
    if (q.length === 1) throw new Error("Type at least two letters.");
    const got = q
      ? await directory(q, 40)
      : (await Promise.all(POPULAR.map((w) => directory(w, 30).catch(() => [])))).flat();
    const seen = new Set<string>();
    list = got.filter((s) => {
      const k = `${s.source}/${s.skillId}`.toLowerCase();
      return seen.has(k) ? false : (seen.add(k), true);
    });
    // (A search keeps the directory's own order, which is by how well it fits; the popular list goes by installs.)
    if (!q) list = list.sort((a, b) => b.installs - a.installs).slice(0, 40);
    if (list.length) listings.set(q, { at: Date.now(), list });
  }
  const have = new Set(installedSkills().map((s) => s.id));
  return list.map((s) => ({ ...s, installed: have.has(s.skillId.toLowerCase()) }));
}

/** What a skill says it is for, read straight from its repository without listing it: its SKILL.md is looked for
 *  where skills usually are. Kept for a day ("" when it isn't in any of those places). */
const descriptions = new Map<string, { at: number; description: string; text: string; dir: string }>();
const describe = (source: string, skillId: string) => lookup(source, skillId).then((d) => d.description);
/** A listed skill's SKILL.md: its description, its whole text (to read before installing), and its folder in the
 *  repository. */
async function lookup(source: string, skillId: string): Promise<{ description: string; text: string; dir: string }> {
  const src = parseSource(source);
  if (!src || !/^[\w.\- ]{1,80}$/.test(skillId)) return { description: "", text: "", dir: "" };
  const key = `${src.owner}/${src.repo}/${skillId}`.toLowerCase(),
    hit = descriptions.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600e3) return hit;
  let description = "",
    text = "",
    at = "";
  for (const dir of [`skills/${skillId}`, skillId, `.claude/skills/${skillId}`, `.agents/skills/${skillId}`, ""]) {
    try {
      const res = await fetch(raw(src, "HEAD", dir ? `${dir}/SKILL.md` : "SKILL.md"), {
        headers: { "User-Agent": HEADERS["User-Agent"] },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const whole = await res.text(),
        head = readSkillFile(whole);
      // (The repository's own SKILL.md at its top is this skill only if it carries its name.)
      if (!dir && head.name.toLowerCase() !== skillId.toLowerCase()) continue;
      description = head.description;
      text = whole;
      at = dir;
      break;
    } catch {
      /* not there, or not now */
    }
  }
  // Not in a usual place (a repository that sorts its skills into folders): its files are listed to find it. A listing
  // is kept for six hours and covers every skill of that repository; new ones are held to 20 an hour, so browsing
  // leaves GitHub's hourly allowance for installing.
  if (!text) {
    const rk = `${src.owner}/${src.repo}`.toLowerCase(),
      known = repos.get(rk);
    const recent = [...repos.values()].filter((r) => Date.now() - r.at < 3600e3).length;
    if (known || recent < 20) {
      try {
        const r = await repoFiles(source),
          want = skillId.toLowerCase();
        const dir = skillDirs(r).find((d) => (d.split("/").pop() || "").toLowerCase() === want);
        if (dir !== undefined) {
          const res = await fetch(raw(r.src, "HEAD", dir ? `${dir}/SKILL.md` : "SKILL.md"), {
            headers: { "User-Agent": HEADERS["User-Agent"] },
            signal: AbortSignal.timeout(15_000),
          });
          if (res.ok) {
            text = await res.text();
            description = readSkillFile(text).description;
            at = dir;
          }
        }
      } catch {
        /* GitHub doesn't answer now: shown without its description */
      }
    }
  }
  const out = { at: Date.now(), description, text, dir: at };
  descriptions.set(key, out);
  return out;
}

/** Installs a skill the directory lists: its folder is found in its repository (one listing from GitHub), then got. */
async function installListed(source: string, skillId: string): Promise<Skill> {
  const r = await repoFiles(source),
    dirs = skillDirs(r),
    want = skillId.toLowerCase();
  const dir =
    dirs.find((d) => (d.split("/").pop() || "").toLowerCase() === want) ??
    dirs.find((d) => idOf(d, r.src.repo) === want);
  if (dir === undefined)
    throw new Error(
      `${skillId} wasn't found in ${source} (it may have been moved or renamed). Its page in the directory says where it is now.`,
    );
  return install(source, dir);
}

// ---- Written by a chat ----------------------------------------------------------------------------------------------
// A chat drafts a skill with skill_write (server/own/skills.ts); it's kept only after the person read the whole text.
// What a valid SKILL.md is follows Anthropic's skill-creator (its scripts/quick_validate.py): YAML front matter with
// a kebab-case name of at most 64 characters and a description of at most 1024, without angle brackets.

const ALLOWED_KEYS = new Set(["name", "description", "license", "allowed-tools", "metadata", "compatibility"]);
/** What's wrong with a SKILL.md, in words a model can fix it by ([] when nothing). */
export function checkSkillFile(text: string): string[] {
  const t = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n"),
    wrong: string[] = [];
  const m = t.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!m)
    return [
      "It has no front matter: it must start with a line ---, then name: and description: lines, then a line ---.",
    ];
  const keys = m[1]
    .split("\n")
    .map((l) => l.match(/^([A-Za-z][\w-]*):/)?.[1])
    .filter((k): k is string => !!k);
  const odd = keys.filter((k) => !ALLOWED_KEYS.has(k));
  if (odd.length)
    wrong.push(
      `Its front matter has key(s) a skill can't have: ${odd.join(", ")}. Allowed: ${[...ALLOWED_KEYS].join(", ")}.`,
    );
  const head = readSkillFile(t);
  if (!keys.includes("name") || !head.name) wrong.push("Its front matter has no name.");
  else {
    if (!/^[a-z0-9-]+$/.test(head.name))
      wrong.push(`Its name "${head.name}" must be kebab-case: lowercase letters, digits and hyphens.`);
    if (/^-|-$|--/.test(head.name))
      wrong.push(`Its name "${head.name}" can't start or end with a hyphen or have two in a row.`);
    if (head.name.length > 64) wrong.push(`Its name is ${head.name.length} characters long; at most 64.`);
  }
  // (Measured on the front matter itself: readSkillFile cuts what it returns.)
  const raw = (m[1].match(/^description:[ \t]*(.*(?:\n[ \t]+.*)*)/m)?.[1] || "")
    .replace(/^[>|][+-]?\s*/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(["'])([\s\S]*)\1$/, "$2");
  if (!keys.includes("description") || !raw)
    wrong.push("Its front matter has no description (what the skill does and when to use it).");
  else {
    if (/[<>]/.test(raw)) wrong.push("Its description can't contain angle brackets (< or >).");
    if (raw.length > 1024) wrong.push(`Its description is ${raw.length} characters long; at most 1024.`);
  }
  // (A YAML reader, as skill-creator's, can't read a plain value with ": " or " #" in it: it must be quoted.)
  for (const l of m[1].split("\n")) {
    const kv = l.match(/^(name|description):[ \t]*(.+)$/);
    if (kv && !/^["'>|]/.test(kv[2].trim()) && /:\s|\s#/.test(kv[2]))
      wrong.push(`Its ${kv[1]} has ": " or " #" in it: put it in double quotes.`);
  }
  if (!head.body.trim()) wrong.push("It has no instructions under the front matter.");
  return wrong;
}

/** A skill's own files as they are now (SKILL.md and the text ones beside it), to compare with a new version. */
export function skillFiles(id: string): Map<string, string> | null {
  const dir = skillDir(id);
  if (!dir) return null;
  const out = new Map<string, string>();
  for (const f of walk(dir)) {
    const t = skillFile(id, f.file);
    if (t !== null) out.set(f.file, t);
  }
  return out;
}

/** Keeps a skill a chat wrote (the person said yes to this very text): a new folder, or a skill here changed (its
 *  other files stay unless given anew). Nothing half-written is left; it's marked as written by a chat, and on. */
export function writeChatSkill(
  id: string,
  skillMd: string,
  files: { path: string; text: string }[],
  chatId: string,
): Skill {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error("No such skill name.");
  const target = path.join(DIR, id),
    tmp = `${target}.writing`;
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    if (fs.existsSync(target)) fs.cpSync(target, tmp, { recursive: true });
    else fs.mkdirSync(tmp, { recursive: true });
    fs.writeFileSync(path.join(tmp, "SKILL.md"), skillMd);
    for (const f of files) {
      const full = path.resolve(tmp, f.path);
      if (!full.startsWith(tmp + path.sep)) throw new Error(`${f.path} would land outside the skill's folder.`);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, f.text);
    }
    fs.writeFileSync(
      path.join(tmp, ".source.json"),
      JSON.stringify({ by: "chat", chat: chatId, at: new Date().toISOString() }),
    );
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(tmp, target);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  const s = readState();
  writeState({ ...s, off: s.off.filter((x) => x !== id) });
  return installedSkills().find((x) => x.id === id)!;
}

/** For a chat's own tools (server/own/skills.ts): the directory as Settings → Skills browses it, a listed skill's
 *  SKILL.md as it would be got, getting one, switching one on or off, and where one is kept. */
export const browseSkills = browse;
export const lookupSkill = lookup;
export const installListedSkill = installListed;
export const skillFolder = skillDir;
export function switchSkill(id: string, on: boolean) {
  const s = readState();
  if (!skillDir(id)) throw new Error("No such skill.");
  writeState({ ...s, off: on ? s.off.filter((x) => x !== id) : [...new Set([...s.off, id])] });
}

type Send = (status: number, body: unknown) => void;
export async function handleSkills(method: string, p: string, query: URLSearchParams, body: any, send: Send) {
  const view = () => ({ skills: installedSkills(), sources: readState().sources, defaultSource: DEFAULT_SOURCE });
  try {
    if (method === "GET" && p === "/api/skills") return send(200, view());
    if (method === "GET" && p === "/api/skills/catalog")
      return send(200, await catalog(query.get("source") || DEFAULT_SOURCE, query.has("fresh")));
    // The directory: its skills for some words (none: the most installed), and what one says it is for.
    if (method === "GET" && p === "/api/skills/browse")
      return send(200, { skills: await browse(query.get("q") || "") });
    // Reading one, before or after getting it: an installed skill's SKILL.md or another of its files (?id=, ?file=);
    // a listed one's SKILL.md, from its repository (?source= with ?skillId= or ?path=).
    if (method === "GET" && p === "/api/skills/read") {
      const id = query.get("id") || "",
        file = query.get("file") || "SKILL.md";
      if (id) {
        const got = skillText(id),
          text = skillFile(id, file);
        if (!got || text === null)
          return send(404, { error: "That file can't be read here (it may be a picture or a font)." });
        return send(200, { text: text.slice(0, 400_000), file, files: ["SKILL.md", ...got.files] });
      }
      const source = query.get("source") || "",
        src = parseSource(source);
      if (!src) return send(400, { error: "No such place." });
      let text = "",
        dir = query.get("path");
      if (dir !== null) {
        const res = await fetch(raw(src, "HEAD", dir ? `${dir}/SKILL.md` : "SKILL.md"), {
          headers: { "User-Agent": HEADERS["User-Agent"] },
          signal: AbortSignal.timeout(15_000),
        });
        text = res.ok ? await res.text() : "";
      } else {
        const found = await lookup(source, query.get("skillId") || "");
        text = found.text;
        dir = found.dir;
      }
      if (!text)
        return send(404, { error: "Its SKILL.md couldn't be read from its repository right now. Its page shows it." });
      return send(200, {
        text: text.slice(0, 400_000),
        file: "SKILL.md",
        files: ["SKILL.md"],
        link: `https://github.com/${src.owner}/${src.repo}/tree/HEAD/${dir}`,
      });
    }
    if (method === "GET" && p === "/api/skills/describe")
      return send(200, { description: await describe(query.get("source") || "", query.get("id") || "") });
    if (method === "POST" && p === "/api/skills/install") {
      // (From the directory: by its name there. From a repository's own list: by its folder.)
      if (typeof body?.skillId === "string") await installListed(String(body?.source || ""), body.skillId);
      else await install(String(body?.source || ""), String(body?.path || ""));
      return send(200, view());
    }
    if (method === "POST" && p === "/api/skills/remove") {
      const dir = skillDir(String(body?.id || ""));
      if (!dir) return send(404, { error: "No such skill." });
      fs.rmSync(dir, { recursive: true, force: true });
      return send(200, view());
    }
    if (method === "POST" && p === "/api/skills/enable") {
      const id = String(body?.id || ""),
        s = readState();
      if (!skillDir(id)) return send(404, { error: "No such skill." });
      writeState({ ...s, off: body?.on === false ? [...new Set([...s.off, id])] : s.off.filter((x) => x !== id) });
      return send(200, view());
    }
    if (method === "POST" && p === "/api/skills/sources") {
      const s = readState();
      if (typeof body?.add === "string") {
        const src = parseSource(body.add);
        if (!src) return send(400, { error: "Give a GitHub repository: owner/name, or its address." });
        const key = `${src.owner}/${src.repo}`;
        // (Asked now, so a place with no skills, or that doesn't exist, isn't added.)
        const found = await tree(key, true);
        if (!found.skills.length) return send(400, { error: `${key} has no skills (no folder with a SKILL.md).` });
        writeState({ ...s, sources: [...new Set([...s.sources, key])] });
      } else if (typeof body?.remove === "string" && body.remove !== DEFAULT_SOURCE)
        writeState({ ...s, sources: s.sources.filter((x) => x !== body.remove) });
      return send(200, view());
    }
    send(404, { error: "Not found" });
  } catch (e) {
    send(502, { error: (e as Error).message });
  }
}
