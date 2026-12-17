// Git: what stays on this computer and in this copy goes; what reaches a server, throws away work or rewrites
// history is asked. And plan mode's reading of git, where only its looks run.
import { checkArgs, lower, positionals } from "./args";
import { judgeWords } from "./judge-text";
import { ask, changes, OK, short, type St, unsure, type Verdict, type Word } from "./types";
import { GIT_KEYS, GIT_NET, GIT_READ, GIT_TEXT, GIT_WRITE, set } from "./words";

export function git(args: Word[], st: St): Verdict {
  let i = 0;
  const pre: Word[] = [];
  for (; i < args.length; i++) {
    const t = args[i].text;
    if (!t.startsWith("-") || args[i].quoted) break;
    if (t === "-c") {
      const kv = args[++i]?.text || "";
      if (GIT_KEYS.test(kv))
        return ask(`It sets a git option that can run a program or reach a server (${short(kv, 40)}).`);
    } else if (t === "-C" || t === "--git-dir" || t === "--work-tree" || t === "--namespace") {
      if (args[i + 1]) pre.push(args[++i]);
    } else if (/^--(git-dir|work-tree)=/.test(t)) pre.push({ ...args[i], text: t.replace(/^[^=]+=/, "") });
    else if (t.startsWith("--exec-path") && t.includes("=")) return ask("It points git at other programs.");
  }
  const sub = lower(args[i]),
    rest = args.slice(i + 1),
    words = positionals(rest),
    first = lower(words[0]);
  if (!sub) return OK;
  const loose = !!st.ctx.attended,
    has = (re: RegExp) => rest.some((a) => !a.quoted && re.test(a.text));
  // (Attended: fetching is reading; sending is asked.)
  const fetches = loose && set("fetch pull clone ls-remote").has(sub);
  if (GIT_NET.has(sub) && !fetches)
    return ask(
      sub === "push"
        ? `It sends the work to a server (git push${has(/^(-f|--force|--force-with-lease|--mirror|--delete|-d)/) ? ", and overwrites or deletes what's there" : ""}).`
        : `It reaches a server (git ${sub}): nothing leaves this computer without your OK.`,
    );
  if (loose) {
    // What throws away work that isn't committed, in a folder the person works in too.
    const all = words.some((w) => /^(\.|\*|:\/|\.\/)$/.test(w.text));
    if (sub === "reset" && has(/^--(hard|merge|keep)$/))
      return ask("It throws away the changes that aren't committed (git reset --hard).");
    if (sub === "clean" && !has(/^(-n|--dry-run)$/) && !has(/^-[a-zA-Z]*n/))
      return ask("It deletes the files git doesn't know yet (git clean).");
    if (
      (sub === "checkout" || sub === "restore") &&
      (all || has(/^(-f|--force)$/)) &&
      !(sub === "restore" && has(/^(--staged|-S)$/) && !has(/^(--worktree|-W)$/))
    )
      return ask(`It throws away the changes that aren't committed (git ${sub} ${all ? "." : "--force"}).`);
    if (sub === "switch" && has(/^(-f|--force|--discard-changes)$/))
      return ask("It throws away the changes that aren't committed (git switch --force).");
    if (sub === "stash" && first === "clear") return ask("It throws away all stashed work.");
    if (sub === "branch" && has(/^(-D|-[a-zA-Z]*f|--force)$/))
      return ask("It deletes or moves a branch by force, with what's only on it.");
    if (sub === "worktree" && set("remove prune move").has(first))
      return ask("It removes or moves a copy of the project (git worktree).");
    if (
      sub === "filter-branch" ||
      sub === "gc" ||
      sub === "prune" ||
      (sub === "reflog" && (first === "expire" || first === "delete")) ||
      (sub === "update-ref" && has(/^-d$/))
    )
      return ask("It rewrites or throws away history.");
  }
  const read = GIT_READ.has(sub) || (fetches && sub === "ls-remote");
  if (fetches) return checkArgs(pre, "read", st) || checkArgs(rest, "write", st) || OK;
  if (!read && !GIT_WRITE.has(sub)) return ask(`"git ${sub}" isn't a git command this mode knows, so it asks first.`);
  if (sub === "remote" && words.length && first !== "get-url" && !(loose && (first === "show" || first === "-v")))
    return ask("It changes or asks the servers this project is tied to (git remote).");
  if (
    sub === "submodule" &&
    first !== "status" &&
    first !== "" &&
    !(loose && set("update init sync summary").has(first))
  )
    return ask("It fetches or changes other repositories (git submodule).");
  if (sub === "config") {
    if (has(/^--(global|system|file|edit)$|^-e$|^-f$/)) return ask("It changes git's settings for the whole computer.");
    if (words.some((w) => GIT_KEYS.test(w.text)))
      return ask(
        `It sets a git option that can run a program or reach a server (${short(words.find((w) => GIT_KEYS.test(w.text))!.text, 40)}).`,
      );
    return OK;
  }
  // (The copy shares its history with the project itself: what's there besides its own work is the person's.)
  if (!loose && sub === "branch" && has(/^(-[dDmMfc]+|--delete|--move|--force|--copy)$/))
    return ask("It deletes, moves or renames a branch, and the project's own branches are shared with this copy.");
  if (sub === "tag" && has(/^(-d|--delete|-f|--force)$/)) return ask("It deletes or moves a tag of the project.");
  if (!loose && sub === "stash" && (first === "clear" || first === "drop"))
    return ask("It throws away stashed work, and the stash is shared with the project itself.");
  if (!loose && sub === "worktree" && first !== "list")
    return ask("It adds or removes copies of the project (git worktree).");
  if (sub === "reflog" && (first === "expire" || first === "delete"))
    return ask("It throws away history the project shares with this copy.");
  if (sub === "symbolic-ref" && words.length > 1) return ask("It moves what a branch name points at.");
  if (sub === "bisect" && first === "run") return judgeWords(words.slice(1), st);
  if ((sub === "rebase" || sub === "am") && has(/^(-x|--exec)/))
    return ask("It runs a command at every step of a rebase, which can't be checked.");
  const skip = new Set<number>();
  rest.forEach((a, n) => {
    if (!a.quoted && GIT_TEXT.has(a.text)) skip.add(n + 1);
  });
  if (sub === "grep" || sub === "log" || sub === "commit" || sub === "tag" || sub === "stash")
    rest.forEach((a, n) => {
      if (a.quoted && /\s/.test(a.text)) skip.add(n);
    });
  return checkArgs(pre, read ? "read" : "write", st) || checkArgs(rest, read ? "read" : "write", st, { skip }) || OK;
}

/** Plan mode: git's looks (status, log, diff, show, blame, branch and tag lists…). Null: it only reads. */
export function gitLooks(args: Word[]): Verdict | null {
  let i = 0;
  for (; i < args.length; i++) {
    const t = args[i].text;
    if (!t.startsWith("-") || args[i].quoted) break;
    if (t === "-c" || t === "-C" || t === "--git-dir" || t === "--work-tree" || t === "--namespace") i++;
  }
  const sub = lower(args[i]),
    rest = args.slice(i + 1),
    words = positionals(rest),
    first = lower(words[0]);
  const has = (re: RegExp) => rest.some((a) => !a.quoted && re.test(a.text));
  if (!sub) return null;
  const no = changes(`git ${sub} changes the repository or the work in it`);
  if (GIT_NET.has(sub)) return changes(`git ${sub} reaches a server`);
  if (sub === "reflog") return !first || first === "show" || !set("expire delete").has(first) ? null : no;
  if (sub === "help") return has(/^(-w|--web|-m|--man|-i|--info)$/) ? changes("git help opens a window") : null;
  if (GIT_READ.has(sub)) return has(/^--output(=|$)/) ? changes(`git ${sub} --output writes a file`) : null;
  if (sub === "branch")
    return has(
      /^(-[a-zA-Z]*[dDmMcCfu]|--delete|--move|--copy|--force|--set-upstream-to|--unset-upstream|--edit-description|--track|--no-track)/,
    ) ||
      (words.length && !has(/^(-l|--list|--contains|--no-contains|--merged|--no-merged|--points-at)$/))
      ? no
      : null;
  if (sub === "tag")
    return has(/^(-[a-zA-Z]*[dfasmFu]|--delete|--force|--annotate|--sign|--message|--file)/) ||
      (words.length && !has(/^(-l|--list|--contains|--no-contains|--merged|--no-merged|--points-at)$/))
      ? no
      : null;
  if (sub === "remote") return !first || first === "-v" || first === "--verbose" || first === "get-url" ? null : no;
  if (sub === "stash") return first === "list" || first === "show" ? null : no;
  if (sub === "config")
    return has(/^(--get|--get-all|--get-regexp|--list|-l|--show-origin|--show-scope)$/) ||
      first === "get" ||
      first === "list"
      ? has(/^(--add|--unset|--unset-all|--replace-all|--edit|-e|--rename-section|--remove-section)$/)
        ? no
        : null
      : no;
  if (sub === "worktree") return first === "list" ? null : no;
  if (sub === "submodule") return !first || first === "status" || first === "summary" ? null : no;
  if (sub === "notes") return first === "list" || first === "show" ? null : no;
  if (sub === "symbolic-ref") return words.length <= 1 && !has(/^(-d|--delete)$/) ? null : no;
  if (sub === "stripspace" || sub === "check-ref-format" || sub === "hash-object") return has(/^-w$/) ? no : null;
  return GIT_WRITE.has(sub) ? no : unsure(`"git ${sub}" isn't known to only read`);
}
