// Package managers (npm, pnpm, yarn, bun), what runs a package's program (npx and its like), and Docker: what
// of theirs stays in the project and what publishes, signs in or reaches the computer itself.
import { checkArgs, lower, positionals } from "./args";
import { judgeText } from "./judge-text";
import { program } from "./program";
import { ask, OK, type St, type Verdict, type Word } from "./types";
import { PUBLISHES, set, WINDOW } from "./words";

/** npm, pnpm, yarn, bun. */
export function packageManager(name: string, args: Word[], st: St): Verdict {
  const words = positionals(
      args,
      set("--prefix -C --cwd --dir --filter -F -w --workspace --registry --cache --userconfig"),
    ),
    sub = lower(words[0]),
    second = lower(words[1]);
  if (args.some((a) => /^(-g|--global|--location=global)$/.test(a.text)) || (name === "yarn" && sub === "global"))
    return ask("It installs something for the whole computer, not just the project.");
  if (
    set(
      "publish login logout adduser add-user token owner access unpublish deprecate dist-tag star profile team org hook whoami link unlink upgrade self-update",
    ).has(sub) &&
    !(sub === "upgrade" && name !== "bun")
  )
    return ask(`It publishes, signs in or changes the computer's own setup (${name} ${sub}).`);
  if (set("bugs docs repo home fund").has(sub) && name === "npm") return ask(`${WINDOW} (${name} ${sub}).`);
  if ((sub === "config" || sub === "set" || sub === "c") && !set("get list ls").has(second))
    return ask(`It changes ${name}'s settings for the whole computer.`);
  if (args.some((a) => /^--(registry|userconfig|globalconfig)\b/.test(a.text)))
    return ask(`It points ${name} at another server or settings file.`);
  if (sub === "exec" || sub === "dlx" || sub === "x")
    return runPackage(name, args.slice(args.indexOf(words[0]) + 1), st);
  const script = sub === "run" || sub === "run-script" ? second : sub;
  if (PUBLISHES.test(script)) return ask(`By its name, the project's script "${script}" publishes or deploys.`);
  return checkArgs(args, "write", st) || OK;
}

/** npx and its like: a package's program, fetched if need be. Judged as the program it is. */
export function runPackage(name: string, args: Word[], st: St): Verdict {
  let i = 0;
  for (; i < args.length; i++) {
    const t = args[i].text;
    if (args[i].quoted || !t.startsWith("-")) break;
    if (t === "--") {
      i++;
      break;
    }
    if (t === "-c" || t === "--call")
      return args[i + 1] ? judgeText(args[i + 1].text, { ...st, depth: st.depth + 1 }) : OK;
    if (/^(-p|--package|--from|--with|--python)$/.test(t)) i++;
  }
  if (i >= args.length) return OK;
  const inner = args.slice(i),
    pkg = inner[0].text.replace(/(?!^)@[^/]*$/, "").toLowerCase();
  return program({ ...inner[0], text: pkg }, inner.slice(1), { ...st, loose: true }, null);
}

export function docker(args: Word[], st: St): Verdict {
  const words = positionals(
      args,
      set("-f --file -p --project-name --context -H --host --env-file --project-directory"),
    ),
    sub = lower(words[0]),
    second = lower(words[1]);
  if (args.some((a) => /^(-H|--host|--context)$/.test(a.text))) return ask("It talks to Docker on another computer.");
  if (
    set("push login logout").has(sub) ||
    (sub === "compose" && set("push").has(second)) ||
    (sub === "buildx" && args.some((a) => a.text === "--push"))
  )
    return ask(`It publishes to or signs in at a server (docker ${sub}).`);
  if (sub === "run" || sub === "create" || (sub === "compose" && second === "run")) {
    if (
      args.some(
        (a) =>
          /^(-v|--volume|--mount|--privileged|--cap-add|--device|--pid|--network=host|--net=host|--userns|--security-opt)/.test(
            a.text,
          ) || /^--(network|net)$/.test(a.text),
      )
    )
      return ask("It gives a container this computer's own files or network.");
    return OK;
  }
  if (
    set(
      "ps images logs build compose stop start restart rm rmi inspect version info pull exec top stats port network volume container image system buildx tag",
    ).has(sub) ||
    !sub
  )
    return sub === "system" || (sub === "volume" && second === "prune")
      ? ask("It clears away Docker's data for every project.")
      : checkArgs(args, "write", st) || OK;
  return ask(`"docker ${sub}" isn't a Docker command this mode knows, so it asks first.`);
}
