// One program with what it's given: plan mode's refusals first, then the wrappers, the programs with rules of
// their own (git, shells, the network, ending programs, Docker), the readers, and what reads, writes or runs.
import { block, checkArgs, checkDeletes, isFlag, lower, positionals, programOf, skipValues } from "./args";
import { git } from "./git";
import { fetcher, github } from "./net";
import { docker } from "./packages";
import { isLocalUrl } from "./paths";
import { notALook } from "./plan";
import { reader } from "./readers";
import { runner } from "./runner";
import { killer, own, shell } from "./shells";
import { ask, OK, type Seg, short, type St, type Verdict, type Word } from "./types";
import { ASKED, COPIES, DELETES, DEPLOY, NET, NOOP, READ, RUN, set, SLASH, SYSTEM, TEXT, WRITE } from "./words";
import { wrapper } from "./wrappers";

/** One program with what it's given. `seg`: the part of the command it is (null when it came out of a wrapper). */
export function program(first: Word, args: Word[], st: St, seg: Seg | null): Verdict {
  const { name, dir } = programOf(first);
  if (!name) return OK;
  // (Plan mode: a program that isn't a pure reader is refused here; a reader goes on to have its paths checked below.)
  if (st.ctx.readOnly) {
    const no = notALook(name, dir, args, st);
    if (no) return no;
  } else if (st.ctx.trusted?.includes(name)) return checkArgs(args, "write", st) || OK;
  const deeper = { ...st, depth: st.depth + 1 };

  const wrapped = wrapper(name, args, st, deeper);
  if (wrapped) return wrapped;

  if (name === "git") return git(args, st);
  if (set("bash sh zsh dash cmd powershell pwsh").has(name)) return shell(name, args, seg, st);
  if (name === "source" || name === ".") return own(args[0], args.slice(1), st);
  if (
    name === "curl" ||
    name === "wget" ||
    name === "invoke-webrequest" ||
    name === "iwr" ||
    name === "invoke-restmethod" ||
    name === "irm"
  )
    return fetcher(name, args, st);
  if (st.ctx.attended && set("ping nslookup dig tracert traceroute test-netconnection tnc").has(name)) return OK;
  if (st.ctx.attended && name === "gh") return github(args);
  if (name === "ping")
    return args.some((a) => !isFlag(a) && !/^\d+$/.test(a.text) && !isLocalUrl(a.text)) ? ask(`${NET} (ping).`) : OK;
  if (name === "kill" || name === "taskkill" || name === "stop-process" || name === "spps")
    return killer(name, args, st);
  if (name === "docker" || name === "docker-compose")
    return docker(
      name === "docker-compose" ? [{ text: "compose", raw: "compose", quoted: false, vars: [] }, ...args] : args,
      st,
    );
  // Looking up running programs (which one holds a port, what a process id is): reading only, on this computer.
  if (name === "get-ciminstance" || name === "gcim" || name === "get-wmiobject" || name === "gwmi") {
    const lowered = args.map((a) => a.text.toLowerCase());
    if (lowered.some((t) => /^-(computername|cn|cimsession|namespace|credential|query)$/.test(t)))
      return ask("It asks another computer, or in a way that can't be checked (Get-CimInstance).");
    const cls =
      positionals(args, set("-filter -property -classname -class"))[0] ||
      args[lowered.findIndex((t) => t === "-classname" || t === "-class") + 1];
    return cls &&
      /^(win32_process|cim_process|win32_operatingsystem|win32_processor|win32_logicaldisk)$/i.test(cls.text)
      ? OK
      : ask("It asks Windows about more than its running programs (Get-CimInstance).");
  }
  if (
    name === "wmic" &&
    lower(args[0]) === "process" &&
    args.some((a) => a.text.toLowerCase() === "get") &&
    !args.some((a) => /^(call|delete|create|set)$/i.test(a.text) || /^\/(node|user|password)/i.test(a.text))
  )
    return OK;
  if (name === "sc" || (name === "sls" && st.shell !== "ps"))
    return ask(`${name === "sc" ? SYSTEM : DEPLOY} (${name}).`);
  const why = ASKED.get(name);
  if (why) return ask(`${why} (${name}).`);
  if (name === "set" || name === "export" || name === "setlocal") {
    if (!args.length) return ask("It would show every setting of this computer's environment, which can hold keys.");
    if (args.some((a) => /^(path|pathext|comspec)=/i.test(a.text)))
      return ask("It changes where programs are looked for (PATH).");
    return OK;
  }
  if (
    name === "cd" ||
    name === "chdir" ||
    name === "pushd" ||
    name === "set-location" ||
    name === "sl" ||
    name === "push-location" ||
    name === "popd" ||
    name === "pop-location"
  )
    return OK; // (judged where the folder is kept track of)
  if (NOOP.has(name)) return OK;
  if (TEXT.has(name)) {
    for (const a of args)
      if (a.block) {
        const v = block(a, st);
        if (v) return v;
      }
    return OK;
  }

  const read = reader(name, args, st, deeper);
  if (read) return read;

  if (READ.has(name))
    return (
      checkArgs(args, "read", st, {
        slash: (SLASH.has(name) && st.shell !== "bash") || name === "findstr" || name === "tasklist",
      }) || OK
    );
  if (WRITE.has(name)) {
    const slash = SLASH.has(name);
    if (DELETES.has(name)) {
      const v = checkDeletes(
        args.filter((a) => !(slash && !a.quoted && /^\/\/?[a-zA-Z]{1,3}$/.test(a.text) && st.shell !== "bash")),
        st,
      );
      if (v) return v;
    }
    // (Copying: from anywhere in the chat's folders, to the copy.)
    if (COPIES.has(name) && positionals(args).length >= 2)
      return (
        checkArgs(args, "read", st, {
          slash,
          last: "write",
          skip: skipValues(args, set("-value -filter -include -exclude")),
        }) || OK
      );
    return (
      checkArgs(args, "write", st, {
        slash,
        skip: skipValues(args, set("-value -filter -include -exclude -itemtype -type -encoding -name -newname")),
      }) || OK
    );
  }
  if (RUN.has(name)) {
    if (DELETES.has(name)) {
      const v = checkDeletes(args, st);
      if (v) return v;
    }
    return runner(name, args, st);
  }
  // A program of the project itself, named by where it is (./build.sh, node_modules/.bin/x): its own tool.
  if (dir) return own(first, args, st);
  // (Through npx: a package's program, fetched for the project.)
  if (st.loose) return checkArgs(args, "write", st) || OK;
  return ask(
    `"${short(name, 40)}" isn't a program this mode knows, so it asks first.`,
    /^[\w.@+-]+$/.test(name) ? name : undefined,
  );
}
