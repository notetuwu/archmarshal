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
//
// The parts: state.ts, skill-file.ts, installed.ts (the ones here), github.ts, find.ts, directory.ts and install.ts
// (getting more), and routes.ts.
export { readSkillFile, checkSkillFile } from "./skill-file";
export { installedSkills, skillText, skillFile, skillFiles, switchSkill } from "./installed";
export type { Skill } from "./installed";
export { findSkills } from "./find";
export type { Found } from "./find";
export { install, writeChatSkill } from "./install";
export { handleSkills } from "./routes";

/** For a chat's own tools (server/own/skills/): the directory as Settings → Skills browses it, a listed skill's
 *  SKILL.md as it would be got, getting one, switching one on or off, and where one is kept. */
export { browse as browseSkills, lookup as lookupSkill } from "./directory";
export { installListed as installListedSkill } from "./install";
export { skillDir as skillFolder } from "./installed";
