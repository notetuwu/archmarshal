// The public skills directory: browsing it (skills_browse) and adding a skill from it (skill_add).
import fs from "node:fs";
import path from "node:path";
import { installedSkills, readSkillFile, skillFolder } from "../../skills";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str, shelf, sourceOf, flat, SHOWN } from "./helpers";

export const browse: OwnTool = {
  name: "skills_browse",
  label: ["Browse the skills directory", "Browsing the skills directory", "Browsed the skills directory"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.words, 60),
  description:
    "The public skills directory (skills.sh), as Settings → Skills browses it: the skills for some words, or the most installed ones; each with its GitHub repository (source), its id there, how often it was installed, and whether it's here already. Only the words are sent, so no names or private details.",
  parameters: {
    type: "object",
    properties: {
      words: str(
        'What the skills should be about, in one to three plain words ("pdf forms"). Left out: the most installed ones.',
      ),
    },
  },
  run: async (a) => {
    const q = text(a.words, 60);
    let found: Awaited<ReturnType<typeof shelf.browse>>;
    try {
      found = await shelf.browse(q);
    } catch (e) {
      throw new Refused(`The directory can't be read right now: ${(e as Error).message}`);
    }
    if (!found.length) return { text: `The directory has nothing for "${q}". Try other words.` };
    return {
      text: `${q ? `Skills for "${q}"` : "The most installed skills"} in the directory:\n${found
        .slice(0, 25)
        .map(
          (s) =>
            `- ${s.name}: source ${s.source}, skill ${s.skillId}, ${s.installs} installs${s.installed ? ", here already" : ""}`,
        )
        .join(
          "\n",
        )}\n\nskill_show (source and skill) reads one; skill_add adds one (the user is asked, and sees its text).`,
    };
  },
};

export const add: OwnTool = {
  name: "skill_add",
  label: ["Add a skill", "Adding a skill", "Added a skill"],
  kinds: ["chat", "code"],
  risk: "changes Archmarshal",
  about: (a) => text(a.skill),
  description:
    "Adds a skill of the public directory (from its GitHub repository) and switches it on, as Settings → Skills does. The user is asked first, and the question shows the skill's text (its SKILL.md): they decide having read it. A skill whose text changed on GitHub meanwhile isn't kept.",
  parameters: {
    type: "object",
    properties: {
      source: str("Its GitHub repository, owner/name (skills_browse)."),
      skill: str("Its id there (skills_browse)."),
    },
    required: ["source", "skill"],
  },
  run: async (a): Promise<OwnResult | Proposal> => {
    const source = sourceOf(a.source),
      id = text(a.skill, 80);
    if (!/^[\w.-]{1,60}\/[\w.-]{1,100}$/.test(source))
      throw new Refused("Give the repository as owner/name (skills_browse lists it as source).");
    if (!/^[\w.\- ]{1,80}$/.test(id))
      throw new Refused("Give the skill's id in the directory (skills_browse lists it as skill).");
    const here = installedSkills().find((s) => s.id.toLowerCase() === id.toLowerCase());
    if (here)
      return {
        text: `A skill ${here.name} (id ${here.id}) is here already${here.enabled ? "" : ", switched off (skill_switch switches it on)"}.`,
      };
    const got = await shelf.lookup(source, id);
    if (!got.text)
      throw new Refused(
        `The SKILL.md of ${id} in ${source} couldn't be read, so it isn't added: the user sees a skill's text before it's added. Try again later, or the user adds it in Settings → Skills.`,
      );
    const t = flat(got.text),
      head = readSkillFile(t),
      where = `github.com/${source}${got.dir ? `/tree/HEAD/${got.dir}` : ""}`;
    return {
      ask: `Add the skill "${head.name || id}" from ${where} and switch it on? The chat follows its text for requests it fits. Its text${t.length > SHOWN ? ` (the first ${SHOWN} characters)` : ""}:\n\n${t.slice(0, SHOWN)}${t.length > SHOWN ? `\n\n(…${t.length - SHOWN} more characters, at ${where})` : ""}`,
      go: async () => {
        let s;
        try {
          s = await shelf.install(source, id);
        } catch (e) {
          throw new Refused(`It couldn't be added: ${(e as Error).message}`);
        }
        // (What was got is what the user read: otherwise it goes again.)
        const dir = skillFolder(s.id);
        let now = "";
        try {
          now = dir ? fs.readFileSync(path.join(dir, "SKILL.md"), "utf8") : "";
        } catch {
          /* gone */
        }
        if (flat(now) !== t) {
          if (dir) fs.rmSync(dir, { recursive: true, force: true });
          throw new Refused(
            "The skill's text on GitHub isn't the text the user was shown (it changed meanwhile): it wasn't kept. Ask again.",
          );
        }
        return {
          text: `The skill ${s.name} (id ${s.id}) is added and on: the chat is offered it from the next message.${s.scripts ? " It comes with scripts, which a plain chat can't run: it follows the instructions only." : ""}`,
        };
      },
    };
  },
};
