// What a call of a model on this computer is, for the watcher (watch.ts): a search, a read, a change; the same call
// again; what program failed; and the detours of proving a change works that the person rarely asked for.

/** A command that only looks: lists, finds or searches. And one that only reads a file. (After a leading "cd … &&".) */
const SEARCHES = /^(ls|dir|find|grep|egrep|rg|tree|get-childitem|gci|select-string|sls)\b/i;
const READS = /^(cat|head|tail|type|get-content|gc|wc|less|more|sed\s+-n)\b/i;
export const commandOf = (input: any) =>
  String(input?.command || "")
    .replace(/^\s*cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*/, "")
    .trim();
/** Writes nothing: no redirect into a file, no -delete or -exec, no sed -i, nothing chained after it. */
const onlyLooks = (c: string) =>
  !/(^|[^2])>(?!&)|\s-delete\b|\s-exec\b|\bsed\s+-i|&&|;|\|\s*(xargs|tee|sh|bash)\b|Set-Content|Out-File|Remove-Item/i.test(
    c,
  );
export const isShell = (tool: string) => tool === "Bash" || tool === "PowerShell";
export const isEdit = (tool: string) =>
  tool === "Edit" || tool === "Write" || tool === "MultiEdit" || tool === "NotebookEdit";

type Kind = "search" | "read" | "change" | "other";
export function kindOf(tool: string, input: any): Kind {
  if (tool === "Grep" || tool === "Glob") return "search";
  if (tool === "Read") return "read";
  if (isEdit(tool)) return "change";
  if (isShell(tool)) {
    const c = commandOf(input);
    if (!onlyLooks(c)) return "change";
    return SEARCHES.test(c) ? "search" : READS.test(c) ? "read" : "change";
  }
  return "other";
}

/** The same call: the tool and what it was given, paths written alike. */
export function keyOf(tool: string, input: any): string {
  const norm = (v: unknown): unknown =>
    typeof v === "string" && /[\\/]/.test(v)
      ? v.replace(/\\/g, "/").toLowerCase()
      : v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, norm((v as any)[k])]),
          )
        : v;
  return `${tool}\n${JSON.stringify(norm(input ?? {}))}`;
}

/** What a call is, to count its failures together: a tool by its name, a command by its program and first word after
 *  that ("npm run", "npx tsc", "powershell"). */
export function headOf(tool: string, input: any): string {
  if (!isShell(tool)) return tool;
  const words = commandOf(input)
    .split(/\s+/)
    .filter((w) => w && !/^[A-Za-z_]\w*=/.test(w));
  const program = (words[0] || "")
    .replace(/^["']|["']$/g, "")
    .split(/[\\/]/)
    .pop()!
    .toLowerCase()
    .replace(/\.exe$/, "");
  const next = words.slice(1).find((w) => !w.startsWith("-") && !w.startsWith("/"));
  return `${tool}\n${program}${/^(npm|pnpm|yarn|bun|npx|pnpx|bunx|git|cargo|go|dotnet|python|py|node|uv|pip)$/.test(program) && next ? ` ${next.toLowerCase()}` : ""}`;
}

/** The ways a model proves its change works that the person rarely asked for, each with what in the person's message
 *  says they did ask. */
export type Detour = "install" | "serve" | "browser";
export const DETOUR_WORDS: Record<Detour, { what: string; asked: RegExp }> = {
  install: {
    what: "install packages",
    asked: /\b(install|reinstall|dependenc(y|ies)|packages?|node_modules|npm (i|ci)|set (it )?up)\b/i,
  },
  serve: {
    what: "start a server or the app",
    asked:
      /\b(run|start|launch|serve|open|try)\s+(it|this|that|the (app|server|site|page|project|program|game))\b|\b(dev|local) server\b|\bnpm (run |start)|\brun the\b|\bin the browser\b|\bscreenshot\b|\bcheck (that )?it (works|runs)\b/i,
  },
  browser: {
    what: "open the browser",
    asked:
      /\bbrowser\b|\bscreenshot\b|\b(look at|show me|see) (it|the page|the site|how it looks)\b|\bopen (it|the page|the site)\b|\bcheck (it|that it works) in\b/i,
  },
};
export function detourOf(tool: string, input: any): Detour | null {
  if (/^mcp__archmarshal__browser_/.test(tool)) return "browser";
  if (!isShell(tool)) return null;
  const c = commandOf(input);
  if (
    /(^|[;&|(]\s*|\bcall\s+)(npm|pnpm|yarn|bun)\s+(i|install|ci|add|update|upgrade)\b|(^|[;&|(]\s*)yarn\s*($|[;&|])|\b(pip3?|uv pip|poetry|bundle|composer)\s+install\b|\bplaywright\s+install\b/i.test(
      c,
    )
  )
    return "install";
  if (input?.run_in_background === true) return "serve";
  if (
    /(^|[;&|(]\s*)(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|serve|preview|watch)\b|(^|[;&|(]\s*)npm\s+start\b|(^|[;&|(]\s*)(npx\s+)?(vite|next|nuxt|astro)(\s+(dev|preview|serve))?\s*($|[;&|])|\b(http-server|live-server|serve)\s+\S|\bpython3?\s+-m\s+http\.server\b|\bstart-process\b|(^|[;&|]\s*)start\s+/i.test(
      c,
    )
  )
    return "serve";
  if (/\b(msedge|chrome|firefox)(\.exe)?["']?\s+--/i.test(c)) return "browser";
  return null;
}
