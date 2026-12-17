// A chat drafting a skill (skill_write): the person reads all of it, then it's kept.
import { checkSkillFile, installedSkills, skillFiles, writeChatSkill } from "../../skills";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str, flat } from "./helpers";
import { wholeText, MAX_SKILL, isScript, MAX_EXTRA_FILES, MAX_EXTRA, lineDiff } from "./draft";

export const write: OwnTool = {
  name: "skill_write",
  label: ["Write a skill", "Writing a skill", "Wrote a skill"],
  kinds: ["chat", "code"],
  risk: "changes Archmarshal",
  about: (a) => text(a.name, 64),
  description:
    "Drafts a skill (instructions the chat follows for one kind of task) and keeps it, switched on, once the user said yes: the question shows them the whole text (for a skill that's here already, what changes). The only way to write or change a skill: never write its files yourself. Its SKILL.md follows the skill-creator format: front matter with name and description, then the instructions. Extra files are text only (references, templates), no scripts. A skill got from the directory isn't changed here: write one of another name.",
  parameters: {
    type: "object",
    properties: {
      name: str(
        "Its name: kebab-case (lowercase letters, digits, hyphens), at most 64 characters, e.g. building-archmarshal-apps. The name of one here changes that one.",
      ),
      description: str(
        "What it does and when to use it, at most 1024 characters, no angle brackets. This is what the chat sees to decide whether to take it up, so name the situations it fits.",
      ),
      text: str(
        "The whole SKILL.md: the instructions in Markdown. Front matter (--- name: … description: … ---) may lead it, saying the same name and description; left out, it's made from them.",
      ),
      files: {
        type: "array",
        description:
          "Optional: more files of the skill, which SKILL.md refers to (e.g. reference/checklist.md). Text only, no scripts.",
        items: {
          type: "object",
          properties: { path: str("Its path in the skill's folder, with /."), text: str("Its whole text.") },
          required: ["path", "text"],
        },
      },
    },
    required: ["name", "description", "text"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const name = typeof a.name === "string" ? a.name.trim() : "",
      description = text(a.description, 2000);
    if (typeof a.text !== "string" || !a.text.trim()) throw new Refused("Give the skill's text (its SKILL.md).");
    const whole = wholeText(name, description, a.text);
    const wrong = checkSkillFile(whole);
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name) && !wrong.some((w) => /kebab|hyphen|characters long/.test(w)))
      wrong.unshift(`The name "${name}" must be kebab-case: lowercase letters, digits and hyphens.`);
    if (wrong.length) throw new Refused(`Not a valid skill, so nothing was asked or kept:\n- ${wrong.join("\n- ")}`);
    if (whole.length > MAX_SKILL)
      throw new Refused(
        `Its SKILL.md is ${whole.length} characters long; at most ${MAX_SKILL}, so the user can read all of it. Move details into extra files, or shorten it.`,
      );
    const files: { path: string; text: string }[] = [];
    for (const f of Array.isArray(a.files) ? a.files : []) {
      const p =
        typeof f?.path === "string"
          ? f.path
              .trim()
              .replace(/\\/g, "/")
              .replace(/^\.?\//, "")
          : "";
      if (
        !p ||
        p.split("/").some((s: string) => !s || s === "." || s === "..") ||
        /^[a-z]:/i.test(p) ||
        !/^[\w./ -]+$/.test(p)
      )
        throw new Refused(`"${p || f?.path}" isn't a path inside the skill's folder (like reference/notes.md).`);
      if (/^(SKILL\.md|\.source\.json)$/i.test(p))
        throw new Refused(`${p} isn't an extra file: the skill's own text goes in text.`);
      if (isScript(p))
        throw new Refused(
          `${p} is a script: a skill written by a chat is instructions only. Put what it would do into the text as steps.`,
        );
      if (typeof f?.text !== "string") throw new Refused(`Give ${p}'s text.`);
      files.push({ path: p, text: f.text.replace(/\r\n?/g, "\n") });
    }
    if (files.length > MAX_EXTRA_FILES) throw new Refused(`At most ${MAX_EXTRA_FILES} extra files.`);
    if (files.reduce((n, f) => n + f.text.length, 0) > MAX_EXTRA)
      throw new Refused(
        `Its extra files are longer than ${MAX_EXTRA} characters together, more than the user can read in the question. Shorten them.`,
      );

    const here = installedSkills().find((s) => s.id === name || s.name === name);
    if (here?.source)
      throw new Refused(
        `The skill ${here.name} came from ${here.source}: it isn't changed here (a new version from there would replace it). Write one of another name, and tell the user they may switch ${here.name} off.`,
      );
    if (here && here.id !== name)
      throw new Refused(
        `A skill named ${name} is here already, in the folder ${here.id}: it can't be written over from here. Choose another name.`,
      );
    const before = here ? skillFiles(here.id) : null;
    const showFiles = files.map((f) => `\n\n—— ${f.path} ——\n${f.text}`).join("");
    let ask: string;
    if (before) {
      const changed = [{ path: "SKILL.md", text: whole }, ...files].filter(
        (f) => flat(before.get(f.path) ?? "\u0000") !== flat(f.text),
      );
      if (!changed.length) return { text: `The skill ${name} already has exactly this text: nothing to change.` };
      ask = `Change the skill "${name}" (${here!.byChat ? "written by a chat" : "put there by hand"}) as below, and switch it on? The chat follows its text for requests it fits. What it's for: ${description}\n\nWhat changes (- gone, + new):${changed.map((f) => (before.has(f.path) ? `\n\n—— ${f.path} ——\n${lineDiff(flat(before.get(f.path)!), flat(f.text))}` : `\n\n—— ${f.path} (new) ——\n${f.text}`)).join("")}`;
    } else
      ask = `Keep this skill, written by this chat, as "${name}" and switch it on? The chat follows its text for requests it fits. What it's for: ${description}\n\nIts whole text:\n\n—— SKILL.md ——\n${whole}${showFiles}`;
    return {
      ask,
      go: async () => {
        // (Changed meanwhile, by hand or another chat: the user didn't read that. Asked again.)
        const now = installedSkills().find((s) => s.id === name);
        if (
          !!now !== !!before ||
          (before && now && [...(skillFiles(name) || new Map()).entries()].some(([p, t]) => before.get(p) !== t))
        )
          throw new Refused("The skill changed since the user was asked: nothing was kept. Ask again.");
        let s;
        try {
          s = writeChatSkill(name, whole, files, ctx.chatId);
        } catch (e) {
          throw new Refused(`It couldn't be kept: ${(e as Error).message}`);
        }
        return {
          text: `The skill ${s.name} is ${before ? "changed" : "kept"} and on (Settings → Skills marks it as written by a chat): the chat is offered it from the next message. Tell the user in a sentence what it's for and when it's taken up.`,
        };
      },
    };
  },
};
