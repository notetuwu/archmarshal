// What skill_write checks and shows: the size, scripts, the lines that change, and the whole SKILL.md.
import { readSkillFile } from "../../skills";
import { Refused } from "../where";

// ---- Writing one: the chat drafts it, the person reads all of it, then it's kept --------------------------------------

/** How long a chat's skill may be: small enough that the question shows all of it. */
export const MAX_SKILL = 20_000,
  MAX_EXTRA = 40_000,
  MAX_EXTRA_FILES = 10;
export const isScript = (file: string) => /\.(py|sh|js|mjs|cjs|ts|rb|ps1|psm1|bat|cmd|exe|dll)$/i.test(file);

/** The lines that differ between two texts, with two lines around each change ("- " gone, "+ " new). */
export function lineDiff(before: string, after: string): string {
  const a = before.split("\n"),
    b = after.split("\n"),
    n = a.length,
    m = b.length;
  // (The longest lines in common, from the end: the texts are small, at most a few hundred lines.)
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const rows: { k: " " | "-" | "+"; t: string }[] = [];
  let i = 0,
    j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      rows.push({ k: " ", t: a[i] });
      i++;
      j++;
    } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) rows.push({ k: "+", t: b[j++] });
    else rows.push({ k: "-", t: a[i++] });
  }
  const near = rows.map((_, x) => rows.slice(Math.max(0, x - 2), x + 3).some((r) => r.k !== " "));
  const out: string[] = [];
  rows.forEach((r, x) => {
    if (near[x]) out.push(`${r.k} ${r.t}`);
    else if (near[x - 1]) out.push("  …");
  });
  return out.join("\n");
}

/** The skill's whole SKILL.md: as given when it has front matter (which must say the same name and description), else
 *  front matter made from the name and description over the given instructions. */
export function wholeText(name: string, description: string, given: string): string {
  const t = given.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
  // (Quoted when YAML would read it otherwise: a colon and space, a comment, a leading sign.)
  const said = /:\s|\s#|^[-?:,[\]{}#&*!|>'"%@`]/.test(description)
    ? `"${description.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
    : description;
  if (!t.startsWith("---")) return `---\nname: ${name}\ndescription: ${said}\n---\n\n${t}\n`;
  const head = readSkillFile(t);
  if (head.name && head.name !== name)
    throw new Refused(
      `The text's front matter names the skill "${head.name}", but name is "${name}": make them the same.`,
    );
  if (head.description && head.description.replace(/\s+/g, " ").trim() !== description)
    throw new Refused(
      "The text's front matter has another description than description: make them the same (or leave the front matter out, and it's made from name and description).",
    );
  return `${t}\n`;
}
