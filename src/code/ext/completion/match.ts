// How well a name fits what was typed: from the start (the same capitals first), by the starts of its parts ("gEBI"
// finds getElementById), anywhere in it, or letters spread over it; and where in the name it matched.

export const TIER = { exact: 0, exactAny: 1, prefix: 2, prefixAny: 3, parts: 4, inside: 5, loose: 6 };
const isStart = (text: string, i: number) => {
  if (i === 0) return true;
  const c = text[i],
    p = text[i - 1];
  return /[\s_\-./:$#@<("']/.test(p)
    ? !/[\s_\-./:]/.test(c)
    : (c !== c.toLowerCase() && p === p.toLowerCase()) || (/\d/.test(c) !== /\d/.test(p) && /[\p{L}\d]/u.test(c));
};
/** The typed letters at the starts of a name's parts, in order ("gebi" in getElementById), each start taking as many
 *  letters as go on from it. */
function byParts(q: string, text: string, lower: string): number[] | null {
  const out: number[] = [];
  let steps = 0;
  const go = (qi: number, from: number): boolean => {
    if (qi === q.length) return true;
    for (let i = from; i < text.length; i++) {
      if (lower[i] !== q[qi] || !isStart(text, i) || ++steps > 400) continue;
      let run = 1;
      while (qi + run < q.length && i + run < text.length && lower[i + run] === q[qi + run]) run++;
      for (; run >= 1; run--) {
        out.push(i, i + run);
        if (go(qi + run, i + run)) return true;
        out.length -= 2;
      }
    }
    return false;
  };
  return go(0, 0) ? out : null;
}
/** How well a name fits what was typed (null: not at all), and where. `ql` is `q` in small letters. */
export function fit(q: string, ql: string, text: string, lower: string): { tier: number; at: number[] } | null {
  if (!q) return { tier: TIER.prefix, at: [] };
  if (lower.length < ql.length) return null;
  if (lower.startsWith(ql)) {
    const same = text.startsWith(q),
      whole = text.length === q.length;
    return {
      tier: whole ? (same ? TIER.exact : TIER.exactAny) : same ? TIER.prefix : TIER.prefixAny,
      at: [0, q.length],
    };
  }
  // One letter only finds what starts with it.
  if (ql.length < 2) return null;
  // (A quick look first: every typed letter is there, in order.)
  let j = 0;
  for (let i = 0; i < lower.length && j < ql.length; i++) if (lower[i] === ql[j]) j++;
  if (j < ql.length) return null;
  const parts = byParts(ql, text, lower);
  if (parts) return { tier: TIER.parts, at: parts };
  const k = lower.indexOf(ql);
  if (k >= 0) return { tier: TIER.inside, at: [k, k + ql.length] };
  // Letters spread over the name: only when it starts with the first of them.
  if (lower[0] !== ql[0] || ql.length < 3) return null;
  const at: number[] = [];
  j = 0;
  for (let i = 0; i < lower.length && j < ql.length; i++)
    if (lower[i] === ql[j]) {
      if (at.length && at[at.length - 1] === i) at[at.length - 1] = i + 1;
      else at.push(i, i + 1);
      j++;
    }
  return { tier: TIER.loose, at };
}
