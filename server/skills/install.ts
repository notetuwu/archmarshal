// Putting a skill into data/skills: one from a repository, one the directory lists, and one a chat wrote.
import fs from "node:fs";
import path from "node:path";
import { HEADERS, raw, idOf, each, repoFiles, skillDirs, offeredAt } from "./github";
import { type Skill, installedSkills } from "./installed";
import { DIR, MAX_FILES, MAX_BYTES, MAX_FILE, readState, writeState, parseSource } from "./state";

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

/** Installs a skill the directory lists: its folder is found in its repository (one listing from GitHub), then got. */
export async function installListed(source: string, skillId: string): Promise<Skill> {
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
