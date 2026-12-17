// The skills here: listing them (skills_list), reading one (skill_show), switching one on or off (skill_switch).
import { installedSkills, skillFile, skillText, switchSkill } from "../../skills";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, NOTE, str, sourceOf, shelf, flat, pick } from "./helpers";

export const list: OwnTool = {
  name: "skills_list",
  label: ["Look at the skills", "Looking at the skills", "Looked at the skills"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  description:
    "The skills Archmarshal has (Settings → Skills): each one's name and id, whether it's switched on (only those are offered to the chat), where it was got from, whether it comes with scripts, and what it says it's for.",
  parameters: { type: "object", properties: {} },
  run: async () => {
    const all = installedSkills();
    return {
      text: all.length
        ? `Skills:\n${all.map((s) => `- ${s.name} (id ${s.id}): ${s.enabled ? "on" : "off"}${s.source ? `, from ${s.source}` : s.byChat ? ", written by a chat" : ", put there by hand"}${s.scripts ? ", comes with scripts" : ""}. ${s.description.slice(0, 300)}`).join("\n")}\n${NOTE}`
        : "No skills yet. skills_browse looks in the public directory; skill_add adds one (the user is asked, and sees its text).",
    };
  },
};

export const show: OwnTool = {
  name: "skill_show",
  label: ["Read a skill", "Reading a skill", "Read a skill"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  about: (a) => text(a.skill),
  description:
    "A skill's text (its SKILL.md, or another of its files): one that's here (skill: its name or id), or one of the directory before it's added (source and skill, from skills_browse).",
  parameters: {
    type: "object",
    properties: {
      skill: str("The skill's name or id (one here), or its id in the directory (with source)."),
      source: str("For one of the directory: its GitHub repository, owner/name (skills_browse)."),
      file: str('For one here: another of its files ("reference/forms.md"). Left out: SKILL.md.'),
    },
    required: ["skill"],
  },
  run: async (a) => {
    const source = sourceOf(a.source);
    if (source) {
      const id = text(a.skill, 80),
        got = await shelf.lookup(source, id);
      if (!got.text) throw new Refused(`The SKILL.md of ${id} in ${source} couldn't be read right now.`);
      const t = flat(got.text);
      return {
        text: `The skill ${id} of ${source}${got.dir ? ` (folder ${got.dir})` : ""}, not added yet. ${NOTE}\n\n${t.slice(0, 20_000)}${t.length > 20_000 ? "\n\n(Cut here: it's longer.)" : ""}`,
      };
    }
    const s = pick(a.skill),
      file =
        text(a.file, 300)
          .replace(/\\/g, "/")
          .replace(/^\.?\//, "") || "SKILL.md";
    const got = skillFile(s.id, file),
      others = skillText(s.id)?.files || [];
    if (got === null)
      throw new Refused(
        `${s.name} has no readable file "${file}"${others.length ? `. Its files: SKILL.md, ${others.slice(0, 40).join(", ")}` : ""}.`,
      );
    const t = flat(got);
    return {
      text: `${file} of the skill ${s.name} (id ${s.id}, ${s.enabled ? "on" : "off"}). ${NOTE}\n\n${t.slice(0, 20_000)}${t.length > 20_000 ? "\n\n(Cut here: it's longer.)" : ""}${file === "SKILL.md" && others.length ? `\n\nIts other files: ${others.slice(0, 60).join(", ")}` : ""}`,
    };
  },
};

export const switchOne: OwnTool = {
  name: "skill_switch",
  label: ["Switch a skill", "Switching a skill", "Switched a skill"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.skill),
  description:
    "Switches a skill that's here on (the chat is offered it again) or off (it stays, but isn't offered). The user is asked first.",
  parameters: {
    type: "object",
    properties: {
      skill: str("The skill's name or id (skills_list)."),
      on: { type: "boolean", description: "true: on. false: off." },
    },
    required: ["skill", "on"],
  },
  run: async (a): Promise<OwnResult | Proposal> => {
    const s = pick(a.skill),
      on = a.on === true || a.on === "true";
    if (a.on === undefined) throw new Refused("Say whether to switch it on or off (on: true or false).");
    if (s.enabled === on) return { text: `${s.name} is ${on ? "on" : "off"} already.` };
    return {
      ask: on
        ? `Switch the skill "${s.name}" on? The chat is offered it again for requests it fits.`
        : `Switch the skill "${s.name}" off? It stays here, but the chat isn't offered it until it's switched on again.`,
      go: async () => {
        try {
          switchSkill(s.id, on);
        } catch (e) {
          throw new Refused(`${(e as Error).message} Nothing was changed.`);
        }
        return {
          text: `${s.name} is ${on ? "on" : "off"} now${on ? ": the chat is offered it from the next message" : ""}.`,
        };
      },
    };
  },
};
