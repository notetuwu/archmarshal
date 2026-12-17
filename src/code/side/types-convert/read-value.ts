// Reading one value: a string, a number, a word (true, null, new Date(…)), a value in brackets, or an object or a
// list (read-lists.ts).
import i18n from "i18next";
import { IDENT, NUMBER, Scan, text, type Node } from "./read-scan";
import { list, object } from "./read-lists";

export function value(s: Scan): Node {
  s.space();
  const c = s.src[s.i];
  if (c === undefined) s.fail(i18n.t("codeTools:types.error.valueMissing"));
  if (c === "{" || c === "[") {
    if (++s.depth > 200) s.fail(i18n.t("codeTools:types.error.deep"));
    const node = c === "{" ? object(s) : list(s);
    s.depth--;
    return node;
  }
  if (c === "(") {
    // A value in brackets is that value; several, or one with a comma after it, are a list (Python's tuple).
    const open = s.i,
      items: Node[] = [];
    if (s.at(/\([^()]*\)\s*=>/y)) s.fail(i18n.t("codeTools:types.error.function"));
    let commas = 0;
    if (++s.depth > 200) s.fail(i18n.t("codeTools:types.error.deep"));
    s.i++;
    for (;;) {
      s.space();
      if (s.src[s.i] === ")") {
        s.i++;
        break;
      }
      if (s.i >= s.src.length) s.fail(i18n.t("codeTools:types.error.paren"), open);
      items.push(value(s));
      s.space();
      if (s.src[s.i] === ",") {
        s.i++;
        commas++;
      } else if (s.src[s.i] !== ")") {
        if (s.i >= s.src.length) s.fail(i18n.t("codeTools:types.error.paren"), open);
        s.fail(`${i18n.t("codeTools:types.error.afterParen")} ${s.found()}`);
      }
    }
    s.depth--;
    if (s.at(/\s*=>/y)) s.fail(i18n.t("codeTools:types.error.function"), open);
    if (items.length === 1 && !commas) return items[0];
    if (!items.length && !commas && s.depth === 0) s.fail(i18n.t("codeTools:types.error.emptyParens"), open);
    return { k: "arr", items };
  }
  if (c === '"' || c === "'" || c === "`") return { k: "str", v: text(s) };
  const num = s.at(NUMBER);
  if (num) {
    s.i += num.length;
    const plain = num.replace(/_/g, "").replace(/n$/, "");
    // (Number() doesn't take a sign in front of 0x, so the sign is put on afterwards.)
    const v = (plain[0] === "-" ? -1 : 1) * Number(plain.replace(/^[+-]/, ""));
    if (Number.isNaN(v)) s.fail(i18n.t("codeTools:types.error.number", { value: num }), s.i - num.length);
    return { k: "num", v, int: Number.isInteger(v) && !/[.eE]/.test(/^[+-]?0[xX]/.test(plain) ? "" : plain) };
  }
  if ((c === "-" || c === "+") && s.src.startsWith("Infinity", s.i + 1)) {
    s.i += 9;
    return { k: "num", v: Infinity, int: false };
  }
  const word = s.at(IDENT);
  if (word) {
    const start = s.i;
    s.i += word.length;
    switch (word) {
      case "true":
      case "false":
      case "True":
      case "False":
        return { k: "bool" };
      case "null":
      case "None":
      case "nil":
        return { k: "null" };
      case "undefined":
        return { k: "undef" };
      case "function":
      case "async":
        return s.fail(i18n.t("codeTools:types.error.function"), start);
      case "NaN":
      case "Infinity":
        return { k: "num", v: NaN, int: false };
      case "new": {
        // (`new Date(…)` is a time; nothing else that's made with `new` has a shape that can be read.)
        const m = s.at(/\s+Date\s*\(/y);
        if (!m) s.fail(i18n.t("codeTools:types.error.new"), start);
        else s.i += m.length;
        let open = 1;
        while (open && s.i < s.src.length) {
          const ch = s.src[s.i];
          if (ch === '"' || ch === "'" || ch === "`") {
            text(s);
            continue;
          }
          if (ch === "(") open++;
          else if (ch === ")") open--;
          s.i++;
        }
        if (open) s.fail(i18n.t("codeTools:types.error.date"), start);
        return { k: "str", v: "", when: true };
      }
      default:
        return s.fail(i18n.t("codeTools:types.error.name", { name: word }), start);
    }
  }
  return s.fail(`${i18n.t("codeTools:types.error.valueStart")} ${s.found()}`);
}
