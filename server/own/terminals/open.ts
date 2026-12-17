// Seeing the terminals (terminals_list), opening one (terminal_open) and keeping a shell in the left bar (terminal_keep).
import path from "node:path";
import type { SavedTerm } from "../../../shared/term";
import { termKeep, termKept, termOpen, termSessions, termShells } from "../../term";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { sshOf, text, str } from "./helpers";
import { whereOf, kept, folderOr, shellPick, folderPick, session } from "./pick";
import { running } from "./run";

// ---- The tools ---------------------------------------------------------------------------------------------------------

export const list: OwnTool = {
  name: "terminals_list",
  label: ["Look at the terminals", "Looking at the terminals", "Looked at the terminals"],
  kinds: ["chat", "code", "talk"],
  risk: "reads",
  description:
    "Archmarshal's terminals: the ones kept in the left bar (a shell in a folder, or SSH to another computer), the ones open in the terminal drawer at the bottom of the page (each with its id, its shell, where it started, and whether a command of a chat still runs in it), and the shells found on this computer.",
  parameters: { type: "object", properties: {} },
  run: async () => {
    const keptList = termKept().map(
      (k) =>
        `- "${k.name}" (id ${k.id}): ${k.kind === "ssh" ? `SSH to ${sshOf(k)}` : `${termShells().find((s) => s.id === k.shell)?.label || "the first shell"} in ${k.folder || "the home folder"}`}`,
    );
    const open = termSessions().map(
      (s) =>
        `- "${s.title}" (id ${s.id}): ${s.kind === "ssh" ? `SSH ${whereOf(s).replace(/^on /, "to ")}` : `${termShells().find((x) => x.id === s.shell)?.label || "a shell"}, started in ${s.folder}`}${s.alive ? (running.has(s.id) ? ", a command of a chat runs in it" : "") : `, ended${s.exitCode !== undefined ? ` (exit code ${s.exitCode})` : ""}`}`,
    );
    return {
      text: `Kept in the left bar:\n${keptList.join("\n") || "(none)"}\n\nOpen in the terminal drawer:\n${open.join("\n") || "(none)"}\n\nShells on this computer: ${
        termShells()
          .map((s) => `${s.label} (${s.id})`)
          .join(", ") || "none found"
      }.`,
    };
  },
};

export const open: OwnTool = {
  name: "terminal_open",
  label: ["Open a terminal", "Opening a terminal", "Opened a terminal"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  about: (a) => text(a.kept) || text(a.folder, 300),
  description:
    "Opens a terminal in the drawer at the bottom of the page: a kept one (by its name; an SSH one connects to its computer, and the user types its password there themselves), or a new shell in a folder. The user is asked first. It doesn't open the drawer for them: say it's there (Ctrl+` opens it).",
  parameters: {
    type: "object",
    properties: {
      kept: str("The name of a terminal kept in the left bar (terminals_list). Left out: a new shell."),
      folder: str(
        "For a new shell: the folder it starts in, as a full path. Left out: this chat's folder, or the home folder; don't ask the user for one.",
      ),
      shell: str(
        "For a new shell: which one (powershell, pwsh, gitbash, cmd; terminals_list lists them). Left out: the first found, PowerShell on Windows.",
      ),
    },
  },
  run: async (a, ctx): Promise<Proposal> => {
    if (text(a.kept)) {
      const k = kept(a.kept);
      return {
        ...(k.kind === "ssh" ? {} : { free: "edits" as const }),
        ask:
          k.kind === "ssh"
            ? `Open the kept terminal "${k.name}": SSH to the computer ${k.host} as ${k.user}${k.port ? ` on port ${k.port}` : ""}?`
            : `Open the kept terminal "${k.name}" (${termShells().find((s) => s.id === k.shell)?.label || "the first shell"} in ${k.folder || "the home folder"})?`,
        go: async () => {
          const now = termKept().find((x) => x.id === k.id);
          if (!now || JSON.stringify(now) !== JSON.stringify(k))
            throw new Refused(
              "That kept terminal changed or is gone since the user was asked: nothing was opened. Ask again.",
            );
          const s = termOpen({ savedId: k.id });
          return {
            text: `Opened "${s.title}" (id ${s.id}) in the terminal drawer at the bottom of the page${k.kind === "ssh" ? `, connecting to ${k.host}: if it asks for a password, the user types it there (or presses Enter if one is kept), never you` : ""}. Tell the user it's there (Ctrl+\` opens the drawer); don't open it for them.`,
          };
        },
      };
    }
    const folder = folderOr(a.folder, ctx.chatId),
      sh = shellPick(a.shell);
    return {
      free: "edits",
      ask: `Open a new ${sh.label} terminal in ${folder}?`,
      go: async () => {
        const s = termOpen({ shell: sh.id, folder: folderPick(folder) });
        return {
          text: `Opened a ${sh.label} terminal (id ${s.id}) in ${s.folder}, in the terminal drawer at the bottom of the page. Tell the user it's there (Ctrl+\` opens the drawer); don't open it for them.`,
        };
      },
    };
  },
};

export const keep: OwnTool = {
  name: "terminal_keep",
  label: ["Keep a terminal in the left bar", "Keeping a terminal in the left bar", "Kept a terminal in the left bar"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.name) || text(a.folder, 300),
  description:
    "Keeps a shell in a folder in the left bar under Terminals, to open with a click from any page: a new entry (folder, shell, name), or an open terminal of this computer as it is (terminal). The user is asked first. SSH terminals aren't kept this way: the user adds those themselves (the + of Terminals in the left bar).",
  parameters: {
    type: "object",
    properties: {
      name: str("Its name in the left bar. Left out: the shell's name."),
      folder: str("The folder it starts in, as a full path."),
      shell: str("Which shell (powershell, pwsh, gitbash, cmd; terminals_list lists them). Left out: the first found."),
      terminal: str("Or: an open terminal's id (terminals_list), kept with its shell and folder."),
    },
  },
  run: async (a): Promise<OwnResult | Proposal> => {
    let shell: { id: string; label: string }, folder: string;
    if (text(a.terminal)) {
      const s = session(a.terminal);
      if (s.kind === "ssh")
        throw new Refused(
          "An SSH terminal isn't kept by a chat: the user adds one themselves (the + of Terminals in the left bar).",
        );
      shell = shellPick(s.shell);
      folder = folderPick(s.folder);
    } else {
      folder = folderPick(a.folder);
      shell = shellPick(a.shell);
    }
    const name = text(a.name, 60) || shell.label;
    const same = termKept().find((k) => k.name === name);
    if (same) {
      if (
        same.kind === "local" &&
        same.shell === shell.id &&
        same.folder &&
        path.resolve(same.folder).toLowerCase() === folder.toLowerCase()
      )
        return { text: `It's kept already, as "${name}" in the left bar.` };
      throw new Refused(`A terminal is already kept as "${name}": give it another name.`);
    }
    return {
      ask: `Keep "${name}" in the left bar under Terminals: ${shell.label} in ${folder}?`,
      go: async () => {
        let k: SavedTerm;
        try {
          k = termKeep({ name, shell: shell.id, folder });
        } catch (e) {
          throw new Refused(`${(e as Error).message} Nothing was kept.`);
        }
        return {
          text: `"${k.name}" is kept in the left bar under Terminals (${shell.label} in ${folder}); a click opens it from any page. Tell the user in a sentence.`,
        };
      },
    };
  },
};
