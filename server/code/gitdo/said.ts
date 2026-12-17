// What git said, in plain words: why a doing failed (a known reason, or git's own words shortened).
import { Bad, type Ran } from "./run";

/** Files named in what git said ("CONFLICT (content): Merge conflict in a.txt", or a list indented under "would be
 *  overwritten"), for saying which. */
function namedIn(said: string, after: RegExp): string[] {
  const m = after.exec(said);
  if (!m) return [];
  const list: string[] = [];
  for (const line of said
    .slice(m.index + m[0].length)
    .split(/\r?\n/)
    .slice(1)) {
    if (!/^\s+\S/.test(line)) break;
    list.push(line.trim());
  }
  return list;
}
export const some = (list: string[]) =>
  list.length > 4 ? `${list.slice(0, 4).join(", ")} and ${list.length - 4} more` : list.join(", ");

/** Why git didn't do it, in plain words where the reason is a known one; else what git (or a hook) said itself. */
export function why(r: Ran, doing: string): Bad {
  const said = `${r.err}\n${r.out}`;
  if (r.missing) return new Bad(400, "Git isn't installed on this computer (or isn't on the PATH).");
  if (r.late)
    return new Bad(
      400,
      `${doing} took too long and was stopped. If it was waiting to be signed in, sign in to the remote once in a terminal (for example with git fetch), then try again.`,
    );
  if (
    /terminal prompts disabled|could not read (Username|Password)|Authentication failed|cannot prompt|GCM_INTERACTIVE|Permission denied \(publickey|Host key verification failed|passphrase|denied to |returned error: 40[13]/i.test(
      said,
    )
  )
    return new Bad(
      400,
      `${doing} needs you to be signed in to the remote, and git can't ask for that here. Sign in once outside the app (in a terminal: git fetch, or with your Git Credential Manager), then try again. Git says: ${tail(said)}`,
    );
  if (
    /Could not resolve host|unable to access|Could not read from remote repository|Connection (timed out|refused)|does not appear to be a git repository|repository .* not found/i.test(
      said,
    )
  )
    return new Bad(400, `${doing} couldn't reach the remote. Git says: ${tail(said)}`);
  if (/tell me who you are|empty ident|unable to auto-detect email/i.test(said))
    return new Bad(
      400,
      'Git doesn\'t know who you are yet. In a terminal: git config --global user.name "Your name", then git config --global user.email you@example.com. Then try again.',
    );
  if (/index\.lock/.test(said))
    return new Bad(
      400,
      "Git is busy in this repository (another git is at work, or one was cut off and left .git/index.lock). Try again in a moment.",
    );
  if (/\[rejected\].*\((fetch first|non-fast-forward)\)|Updates were rejected/i.test(said))
    return new Bad(
      409,
      "The remote has commits this branch doesn't have yet, so pushing was refused (nothing is ever forced from here). Pull or Sync first, then push.",
    );
  const over = namedIn(said, /Your local changes to the following files would be overwritten by \w+:/i);
  if (over.length)
    return new Bad(
      409,
      `${doing} would overwrite changes you haven't committed, in ${some(over)}. Commit them or stash them first (the ⋯ menu has Stash), then try again.`,
    );
  const lost = namedIn(said, /The following untracked working tree files would be (overwritten|removed) by \w+:/i);
  if (lost.length)
    return new Bad(
      409,
      `${doing} would overwrite files git doesn't track yet: ${some(lost)}. Move them away, or commit them, then try again.`,
    );
  const conflicts = [
    ...said.matchAll(
      /CONFLICT \([^)]*\): .*?(?:Merge conflict in |deleted in \S+ and modified in \S+\. Version \S+ of )(.+?)(?: left in tree\.)?$/gm,
    ),
  ].map((m) => m[1].trim());
  if (conflicts.length || /Automatic merge failed|fix conflicts/i.test(said))
    return new Bad(
      409,
      `${doing} stopped at conflicts${conflicts.length ? ` in ${some(conflicts)}` : ""}. Settle each file (they're under Merge changes), stage it, then commit. Or abort it from the ⋯ menu.`,
    );
  if (/not a git repository/i.test(said)) return new Bad(400, "This folder isn't a git repository.");
  const text = tail(said);
  return new Bad(
    400,
    text ? `${doing} didn't work. Git says: ${text}` : `${doing} didn't work, and git didn't say why.`,
  );
}
/** What git said, without its notes about line endings and its hints, shortened from the front when long. */
function tail(said: string): string {
  const text = said
    .split("\n")
    .filter((l) => !/^warning: .*\b(LF|CRLF) will be replaced\b/.test(l) && !/^hint:/.test(l))
    .join("\n")
    .trim();
  return text.length > 700 ? `…${text.slice(-700)}` : text;
}
