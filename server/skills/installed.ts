// The skills here: each one's folder, what it says it is, its files, and switching one on or off.
import fs from "node:fs";
import path from "node:path";
import { readSkillFile } from "./skill-file";
import { DIR, readState, writeState } from "./state";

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
export const isScript = (file: string) => /\.(py|sh|js|mjs|ts|rb|ps1|bat)$/i.test(file);
export function walk(dir: string, rel = ""): { file: string; bytes: number }[] {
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
export function skillDir(id: string): string | null {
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

export function switchSkill(id: string, on: boolean) {
  const s = readState();
  if (!skillDir(id)) throw new Error("No such skill.");
  writeState({ ...s, off: on ? s.off.filter((x) => x !== id) : [...new Set([...s.off, id])] });
}
