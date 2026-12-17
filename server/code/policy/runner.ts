// The project's own tools besides the package managers (node, python, pip, cargo, go, dotnet, make…): the few of
// their commands that publish, install for the whole computer or change a live database are asked.
import { checkArgs, lower, positionals } from "./args";
import { packageManager, runPackage } from "./packages";
import { ask, OK, short, type St, type Verdict, type Word } from "./types";
import { PUBLISHES, set, WINDOW } from "./words";

/** The other programs of the project's own kind (node, python, cargo, make…): a few of their commands reach further. */
export function runner(name: string, args: Word[], st: St): Verdict {
  const words = positionals(args),
    sub = lower(words[0]),
    second = lower(words[1]),
    skip = new Set<number>();
  const no = (what: string) =>
    ask(`${what} (${name} ${sub}${second && !second.startsWith(".") ? ` ${short(second, 30)}` : ""}).`);
  if (name === "npm" || name === "pnpm" || name === "yarn" || name === "bun") {
    if (name !== "bun" || !args.some((a) => /^(-e|--eval|-p|--print)$/.test(a.text)))
      return packageManager(name, args, st);
  }
  if (name === "npx" || name === "bunx" || name === "pnpx" || name === "uvx") return runPackage(name, args, st);
  // Code given on the line (node -e "…"): the project's own language, as its scripts are. Not read here.
  const code =
    name === "php"
      ? /^-r$/
      : name === "python" || name === "python3" || name === "py"
        ? /^-c$/
        : /^(-e|--eval|-p|--print|-pe)$/;
  args.forEach((a, n) => {
    if (!a.quoted && code.test(a.text)) skip.add(n + 1);
  });
  if (name === "deno" && sub === "eval")
    args.forEach((_a, n) => {
      if (n > args.indexOf(words[0])) skip.add(n);
    });
  if ((name === "python" || name === "python3" || name === "py") && args.some((a) => a.text === "-m")) {
    const at = args.findIndex((a) => a.text === "-m"),
      mod = lower(args[at + 1]);
    if (mod === "pip") return runner("pip", args.slice(at + 2), st);
    if (mod === "webbrowser") return ask(`${WINDOW}.`);
    skip.add(at + 1);
  }
  if (name === "pip" || name === "pip3") {
    if (sub === "config") return no("It changes pip's settings for the whole computer");
    if (args.some((a) => /^--(index-url|extra-index-url|trusted-host|break-system-packages)\b|^-i$/.test(a.text)))
      return ask("It points pip at another server, or installs over the computer's own Python.");
  }
  if (name === "cargo" && set("publish login logout yank owner install uninstall").has(sub))
    return no("It publishes, signs in, or installs for the whole computer");
  if (name === "go" && (sub === "install" || (sub === "env" && args.some((a) => a.text === "-w"))))
    return no("It installs or sets something for the whole computer");
  if (
    name === "dotnet" &&
    ((sub === "nuget" && second === "push") ||
      sub === "workload" ||
      sub === "dev-certs" ||
      (sub === "tool" && args.some((a) => /^(-g|--global)$/.test(a.text))))
  )
    return no("It publishes, or changes the computer itself");
  if (
    name === "uv" &&
    (set("publish self").has(sub) ||
      (sub === "tool" && second !== "run" && second !== "list") ||
      (sub === "python" && set("install uninstall").has(second)))
  )
    return no("It publishes, or installs for the whole computer");
  if (name === "uv" && sub === "pip") return runner("pip", args.slice(args.indexOf(words[0]) + 1), st);
  if (name === "poetry" && set("publish self config").has(sub))
    return no("It publishes, or changes the computer's own setup");
  if (name === "gem" && set("install uninstall update push signin signout owner yank").has(sub))
    return no("It publishes, or installs for the whole computer");
  if (
    name === "deno" &&
    (set("publish upgrade deploy uninstall").has(sub) ||
      (sub === "install" && args.some((a) => /^(-g|--global)$/.test(a.text))))
  )
    return no("It publishes, or installs for the whole computer");
  if (name === "composer" && (set("global self-update").has(sub) || args.some((a) => /^(-g|--global)$/.test(a.text))))
    return no("It installs or sets something for the whole computer");
  if (name === "playwright" && sub === "install-deps") return no("It installs system packages");
  if (set("make ninja gradle gradlew mvn mvnw rake turbo nx").has(name)) {
    const target = words.find(
      (w) => PUBLISHES.test(w.text) || (set("make ninja").has(name) && /^(un)?install$/.test(w.text)),
    );
    if (target)
      return ask(
        `By its name, the target "${short(target.text, 30)}" publishes, deploys or installs for the whole computer.`,
      );
  }
  if (name === "cmake" && args.some((a) => a.text === "--install"))
    return ask("It installs for the whole computer (cmake --install).");
  if (
    set("prisma drizzle-kit sequelize knex typeorm alembic").has(name) &&
    PUBLISHES.test(words.map((w) => w.text).join(" "))
  )
    return ask(`By its name, this ${name} command changes a live database.`);
  if (name === "sqlite3" || name === "tar" || name === "unzip" || name === "zip" || name === "7z")
    return checkArgs(args, "write", st) || OK;
  return checkArgs(args, "write", st, { skip }) || OK;
}
