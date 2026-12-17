// Whether a command ends programs it can't know it started (by their name, every one of a group, the system's own):
// refused for a model on this computer in every mode (code/circles).
import { programOf } from "./args";
import { parse } from "./parse";
import { killer } from "./shells";
import type { St } from "./types";
import { BYNAME, KEYWORDS, set } from "./words";

/** Whether a command ends programs it can't know it started: by their name (taskkill /IM, pkill, killall,
 *  Stop-Process -Name, wmic process … delete), every one of a group, or the system's own. Why, in plain words, or null.
 *  Only that is looked at, through wrappers and shells inside the command (cmd /c, powershell -Command, bash -c); a
 *  process id, given as a number or worked out when it runs (kill $!, Stop-Process -Id (…)), is fine. For a model on
 *  this computer it's refused in every mode, Bypass too (code/circles): one such command once closed every window of
 *  the person's browser. */
export function endsOthers(command: string, shellKind: "bash" | "ps" | "cmd" = "bash", depth = 0): string | null {
  if (!command.trim() || depth > 6) return null;
  const segs = parse(command, shellKind, true);
  // (Not readable as a whole: its plain words are enough to tell.)
  if (typeof segs === "string")
    return /\b(pkill|killall)\b|\btaskkill\b[^\n|&;]*[\s/-](im|fi)\b|\bstop-process\b(?![^\n|;]*-id\b)/i.test(command)
      ? `${BYNAME}.`
      : null;
  const st: St = {
    ctx: { cwd: process.cwd(), roots: [], attended: true },
    cwd: process.cwd(),
    shell: shellKind,
    depth,
  };
  for (const seg of segs) {
    let words = seg.words;
    while (words[0] && !words[0].quoted && (KEYWORDS.has(words[0].text) || /^[A-Za-z_]\w*=/.test(words[0].raw)))
      words = words.slice(1);
    // (What only passes its words on to the program after it: sudo, env, nohup, timeout 5 …)
    while (
      words[0] &&
      set(
        "sudo doas gsudo runas nohup exec command nice setsid env cross-env timeout winpty call start-process saps",
      ).has(programOf(words[0]).name)
    ) {
      words = words.slice(1);
      while (
        words[0] &&
        !words[0].quoted &&
        (/^-/.test(words[0].text) ||
          /^\/\/?[a-z]+$/i.test(words[0].text) ||
          /^\d+$/.test(words[0].text) ||
          /^[A-Za-z_]\w*=/.test(words[0].raw))
      )
        words = words.slice(1);
    }
    if (!words.length) continue;
    const { name } = programOf(words[0]),
      args = words.slice(1),
      lowered = args.map((a) => a.text.toLowerCase().replace(/^\/\//, "/"));
    // What's run inside it ($(…), a PowerShell block, a shell's command): looked at as the command it is.
    for (const w of words) {
      for (const sub of w.subs || []) {
        const v = endsOthers(sub, shellKind === "cmd" ? "bash" : shellKind, depth + 1);
        if (v) return v;
      }
      if (w.block) {
        const v = endsOthers(w.text, "ps", depth + 1);
        if (v) return v;
      }
    }
    if (set("bash sh zsh dash cmd powershell pwsh").has(name)) {
      const at =
        name === "cmd"
          ? lowered.findIndex((t) => t === "/c" || t === "/k")
          : lowered.findIndex(
              (t) =>
                /^-(c|co|com|comm|comma|comman|command)$/.test(t) ||
                (name !== "powershell" && name !== "pwsh" && /^-[a-z]*c[a-z]*$/.test(t)),
            );
      const rest =
        at >= 0
          ? args.slice(at + 1)
          : name === "powershell" || name === "pwsh"
            ? args.filter((a, n) => n >= lowered.findIndex((t) => !t.startsWith("-")))
            : [];
      const text = rest.length === 1 ? rest[0].text : rest.map((r) => r.raw).join(" ");
      const v = text
        ? endsOthers(text, name === "cmd" ? "cmd" : name === "powershell" || name === "pwsh" ? "ps" : "bash", depth + 1)
        : null;
      if (v) return v;
      continue;
    }
    if (name === "pkill" || name === "killall") return `${BYNAME} (${name}).`;
    if (
      name === "wmic" &&
      lowered.includes("process") &&
      lowered.some((t) => t === "delete" || t === "terminate") &&
      !args.some((a) => /processid\s*=\s*\d+/i.test(a.text))
    )
      return `${BYNAME} (wmic).`;
    if (name === "kill" || name === "taskkill" || name === "stop-process" || name === "spps") {
      // (A number worked out from a program's name is the name all the same: kill $(pgrep node).)
      if (args.some((a) => (a.subs || []).some((s) => /\b(pgrep|pidof|get-process|gps|tasklist|ps)\b/i.test(s))))
        return `${BYNAME}.`;
      // (Stop-Process -Id (…): the id worked out when it runs, by port say.)
      if ((name === "stop-process" || name === "spps") && lowered.includes("-id")) continue;
      const v = killer(name, args, st);
      if ("ask" in v) return v.ask.endsWith(".") ? v.ask : `${v.ask}.`;
    }
    // (Ending through a program's own handle: Get-Process msedge | ForEach-Object { $_.Kill() }.)
    if (shellKind === "ps" && args.some((a) => a.block && /\.kill\s*\(/i.test(a.text))) return `${BYNAME}.`;
  }
  return null;
}
