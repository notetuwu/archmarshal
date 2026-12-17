// A SKILL.md: its front matter read (name, description, license) and its text; and what's wrong with one a chat wrote,
// by the rules of Anthropic's skill-creator.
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

// ---- Written by a chat ----------------------------------------------------------------------------------------------
// A chat drafts a skill with skill_write (server/own/skills/); it's kept only after the person read the whole text.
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
