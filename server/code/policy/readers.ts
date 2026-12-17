// Programs that read files given by name, and whose other words are patterns or scripts rather than paths: find,
// grep and its like, sed and awk, sort and uniq, tee.
import path from "node:path";
import { checkArgs } from "./args";
import { judgeWords } from "./judge-text";
import { checkPath, toPath } from "./paths";
import { ask, OK, type St, type Verdict, type Word } from "./types";
import { set } from "./words";

/** One of those programs, judged by what it reads and writes. Null: not one of them (or one to be judged further). */
export function reader(name: string, args: Word[], st: St, deeper: St): Verdict | null {
  if (name === "find" && st.shell !== "cmd" && !args.some((a) => /^\/[a-zA-Z]$/.test(a.text) && !a.quoted)) {
    const at = args.findIndex((a) => (!a.quoted ? /^(-|\(|!)/.test(a.text) : a.text === "(" || a.text === "!")),
      paths = at < 0 ? args : args.slice(0, at),
      tests = at < 0 ? [] : args.slice(at);
    const changes = tests.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/.test(a.text));
    const bad = checkArgs(paths, changes ? "write" : "read", st);
    if (bad) return bad;
    if (
      tests.some((a) => a.text === "-delete") &&
      !tests.some((a) => /^-(i?name|i?path|i?regex|type|newer|mtime|size|empty)$/.test(a.text)) &&
      (!paths.length || paths.some((p) => path.relative(path.resolve(st.ctx.cwd), toPath(p.text, st) || "") === ""))
    )
      return ask("It would delete everything in its copy of the project.");
    for (let i = 0; i < tests.length; i++) {
      if (/^-(fprint0?|fprintf|fls)$/.test(tests[i].text) && tests[i + 1]) {
        const v = checkPath(tests[i + 1].text, "write", st);
        if (v) return v;
      }
      if (/^-(exec|execdir|ok|okdir)$/.test(tests[i].text)) {
        const end = tests.findIndex((a, n) => n > i && (a.text === ";" || a.text === "+"));
        const v = judgeWords(tests.slice(i + 1, end < 0 ? undefined : end), deeper);
        if ("ask" in v) return v;
        if (end < 0) break;
        i = end;
      }
    }
    return OK;
  }
  if (set("grep egrep fgrep rg ag ack findstr select-string sls").has(name)) {
    const valued = set(
      "-e -f -A -B -C -m --regexp --file --include --exclude --exclude-dir -g --glob -t -T --type --type-not -r --replace --max-count --context --after-context --before-context -d --max-depth -j --threads --color --colors --sort --sortr -pattern -context -include -exclude -encoding -M --max-columns",
    );
    const skip = new Set<number>();
    let pattern =
      args.some((a) => /^(-e|-f|--regexp|--file|-pattern)$/i.test(a.text) || /^--(regexp|file)=/.test(a.text)) ||
      (name === "findstr" && args.some((a) => /^\/\/?c:/i.test(a.text)));
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!a.quoted && a.text.startsWith("-")) {
        if ((valued.has(a.text) || valued.has(a.text.toLowerCase())) && !(a.text === "-r" && name !== "rg")) {
          if (!/^(-f|--file|-path|-literalpath)$/i.test(a.text)) skip.add(i + 1);
          i++;
        }
        continue;
      }
      if (name === "findstr" && !a.quoted && /^\/\/?[a-zA-Z]/.test(a.text)) continue;
      if (!pattern) {
        pattern = true;
        skip.add(i);
      }
    }
    return checkArgs(args, "read", st, { skip, slash: name === "findstr" }) || OK;
  }
  if (name === "sed" || name === "awk" || name === "gawk") {
    const skip = new Set<number>(),
      valued = name === "sed" ? /^(-e|--expression)$/ : /^(-v|-F|--assign|--field-separator)$/;
    let script = "",
      has = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!a.quoted && a.text.startsWith("-")) {
        if (valued.test(a.text)) {
          if (name === "sed") {
            script += `\n${args[i + 1]?.text || ""}`;
            has = true;
          }
          skip.add(++i);
        } else if (/^(-f|--file)$/.test(a.text)) {
          has = true;
          i++;
        }
        continue;
      }
      if (!has) {
        has = true;
        script += `\n${a.text}`;
        skip.add(i);
      }
    }
    if (
      name === "sed" &&
      (/(^|[\n;{}])\s*(\d+|\$|\/[^/\n]*\/)?(,(\d+|\$|\/[^/\n]*\/))?\s*[ewWrR]\s/.test(script) ||
        /s([^\w\s]).*\1.*\1[gpiImM\d]*[ew]/.test(script))
    )
      return ask("Its sed script runs a command or writes a file by itself, which can't be checked.");
    if (name !== "sed" && /system\s*\(|\|&?\s*getline|\|\s*"|"\s*\||print[^;}\n]*>>?\s*["/\w]|\bENVIRON\b/.test(script))
      return ask("Its awk program runs a command or writes a file by itself, which can't be checked.");
    const inPlace =
      name === "sed" &&
      args.some((a) => !a.quoted && /^(-[a-zA-Z]*i|--in-place)/.test(a.text) && !/^-(e|n|E|r|s|z|u)+$/.test(a.text));
    return checkArgs(args, inPlace ? "write" : "read", st, { skip }) || OK;
  }
  if (name === "sort" || name === "uniq") {
    const out = args.findIndex((a) => a.text === "-o" || a.text === "--output");
    if (out >= 0 && args[out + 1]) {
      const v = checkPath(args[out + 1].text, "write", st);
      if (v) return v;
    }
  }
  if (name === "tee" || name === "tee-object") return checkArgs(args, "write", st) || OK;
  return null;
}
