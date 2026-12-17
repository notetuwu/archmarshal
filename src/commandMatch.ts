// What the command palette lists for what's typed: the commands that fit (the ones used lately first when nothing
// is), or the places to pick one of; each scored by how well the words fit its name.
import { COMMANDS, available, recent, type CommandDef, type PickItem } from "./commands";

export type Req = {
  placeholder: string;
  items: PickItem[];
  resolve: (i: PickItem | null) => void;
  find?: (query: string) => PickItem[];
};

/** How well a query fits a name: the words of the query each found in it, in order, the earlier the better; -1 when
 *  one isn't there. */
function score(query: string, text: string): number {
  const t = text.toLowerCase();
  let at = 0,
    total = 0;
  for (const w of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w, at);
    if (i < 0) {
      const any = t.indexOf(w);
      if (any < 0) return -1;
      total += 50 + any;
      continue;
    }
    total += i - at + (i === 0 || /\W/.test(t[i - 1]) ? 0 : 5);
    at = i + w.length;
  }
  return total;
}

/** The commands that can run here and fit `query`, best first; with nothing typed, the recent ones then the rest. */
export function matchCommands(query: string): { c: CommandDef; recent: boolean }[] {
  const can = COMMANDS.filter((c) => c.id !== "palette" && available(c));
  const q = query.trim();
  if (!q) {
    const rec = recent(),
      used = rec.map((id) => can.find((c) => c.id === id)).filter((c): c is CommandDef => !!c);
    return [
      ...used.map((c) => ({ c, recent: true })),
      ...can
        .filter((c) => !rec.includes(c.id))
        .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title))
        .map((c) => ({ c, recent: false })),
    ];
  }
  // (Its name first; the other words it's known by, after.)
  return can
    .map((c) => {
      const own = score(q, `${c.category}: ${c.title}`),
        also = c.also ? score(q, c.also) : -1;
      return { c, s: own >= 0 ? own : also >= 0 ? also + 100 : -1, recent: false };
    })
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s);
}

/** The places of a pick that fit `query` (the asker's own `find` when it has one). */
export function matchPicks(open: Req, query: string): PickItem[] {
  const q = query.trim();
  if (open.find) return open.find(q);
  return q
    ? open.items
        .map((it) => ({ it, s: score(q, `${it.label} ${it.description || ""}`) }))
        .filter((x) => x.s >= 0)
        .sort((a, b) => a.s - b.s)
        .map((x) => x.it)
    : open.items;
}
