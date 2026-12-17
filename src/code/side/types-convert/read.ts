// read(): the values in a pasted text, JSON or a JavaScript object literal read leniently, with what it was assigned
// to. Throws a ReadError with the place of what couldn't be read.
import i18n from "i18next";
import { IDENT, LEAD, Scan, TAIL, text, type Node } from "./read-scan";
import { object } from "./read-lists";
import { value } from "./read-value";

/** The values in a text, or null when there's nothing in it but space and comments. `held`: the name of what the
 *  value was assigned to, when the text says (`const user = …`). */
export function read(src: string): { node: Node; held: string } | null {
  const s = new Scan(src);
  s.space();
  if (s.i >= s.src.length) return null;
  const lead = s.at(LEAD);
  if (lead) s.i += lead.length;
  s.space();
  /** Whether a key and a colon come next (a few lines copied out of an object, without its braces). */
  const pairNext = (): boolean => {
    const from = s.i;
    try {
      const c = s.src[s.i];
      if (c === '"' || c === "'") text(s);
      else {
        const word = s.at(IDENT);
        if (!word) return false;
        s.i += word.length;
      }
      s.space();
      return s.src[s.i] === ":";
    } catch {
      return false;
    } finally {
      s.i = from;
    }
  };
  let node: Node;
  if (!lead && pairNext()) node = object(s, true);
  else {
    node = value(s);
    // Objects one after another, with or without commas between them (lines of a log, rows copied out of a list),
    // are read as a list of them. One comma after the only value is let through.
    const kind = node.k,
      open = kind === "obj" ? "{" : "[",
      all = [node];
    for (;;) {
      s.i += (s.at(TAIL) || "").length;
      s.space();
      if (s.src[s.i] === ",") {
        const save = s.i;
        s.i++;
        s.space();
        if (s.i >= s.src.length || ((kind === "obj" || kind === "arr") && s.src[s.i] === open)) continue;
        s.i = save;
      }
      if ((kind !== "obj" && kind !== "arr") || s.src[s.i] !== open) break;
      all.push(value(s));
    }
    if (all.length > 1) node = { k: "arr", items: all };
  }
  s.i += (s.at(TAIL) || "").length;
  s.space();
  if (s.i < s.src.length) s.fail(`${i18n.t("codeTools:types.error.trailing")} ${s.found()}`);
  const held = lead ? (/(?:const|let|var)\s+([\w$]+)/.exec(lead) || /([\w$]+)\s*=\s*$/.exec(lead) || [])[1] || "" : "";
  return { node, held: held === "exports" ? "" : held };
}
