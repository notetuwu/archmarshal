// What the shell does with a command's text before it's split: the texts given as input (<<EOF … EOF) taken out,
// and where a bracket closes.

/** Takes the texts given as input (<<EOF … EOF) out of a command, leaving a mark where each began. Null: one of them
 *  doesn't end. */
export function liftHeredocs(src: string, found: { quoted: boolean; body: string }[]): string | null {
  const lines = src.split(/\r?\n/),
    out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const pending: { delim: string; dash: boolean; n: number }[] = [];
    out.push(
      lines[i].replace(
        /(?<!<)<<(-?)[ \t]*(?:'([^']+)'|"([^"]+)"|(\\?)([A-Za-z_][\w.-]*))(?!<)/g,
        (_m, dash, q1, q2, esc, bare) => {
          found.push({ quoted: q1 !== undefined || q2 !== undefined || !!esc, body: "" });
          pending.push({ delim: q1 ?? q2 ?? bare, dash: !!dash, n: found.length - 1 });
          return ` \u0001${found.length - 1}\u0001 `;
        },
      ),
    );
    for (const p of pending) {
      const body: string[] = [];
      let ended = false;
      while (++i < lines.length) {
        if ((p.dash ? lines[i].replace(/^\t+/, "") : lines[i]) === p.delim) {
          ended = true;
          break;
        }
        body.push(lines[i]);
      }
      if (!ended) return null;
      found[p.n].body = body.join("\n");
    }
  }
  return out.join("\n");
}

/** Where the bracket that opens at `open` closes (quotes and brackets inside it are stepped over). -1: nowhere. */
export function closing(src: string, open: number): number {
  let depth = 0,
    q = "";
  for (let j = open; j < src.length; j++) {
    const d = src[j];
    if (q) {
      if (d === "\\" && q === '"') j++;
      else if (d === q) q = "";
      continue;
    }
    if (d === "\\") {
      j++;
      continue;
    }
    if (d === "'" || d === '"') q = d;
    else if (d === "(") depth++;
    else if (d === ")" && --depth === 0) return j;
  }
  return -1;
}
