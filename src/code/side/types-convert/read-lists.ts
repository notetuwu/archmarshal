// Reading a list [ … ] and an object { … } (or a few keys and values copied out of one, with no braces around).
import i18n from "i18next";
import { IDENT, Scan, text, type Node } from "./read-scan";
import { value } from "./read-value";

export function list(s: Scan): Node {
  const items: Node[] = [],
    start = s.i;
  s.i++;
  for (;;) {
    s.space();
    if (s.src[s.i] === "]") {
      s.i++;
      return { k: "arr", items };
    }
    if (s.i >= s.src.length) s.fail(i18n.t("codeTools:types.error.list"), start);
    if (s.src[s.i] === "}" || s.src[s.i] === ")")
      s.fail(i18n.t("codeTools:types.error.listOpen", { char: s.src[s.i], line: s.lineOf(start) }));
    if (s.src.startsWith("...", s.i)) s.fail(i18n.t("codeTools:types.error.spreadList"));
    items.push(value(s));
    s.space();
    if (s.src[s.i] === ",") s.i++;
    else if (s.src[s.i] !== "]") {
      if (s.i >= s.src.length) s.fail(i18n.t("codeTools:types.error.list"), start);
      if (s.src[s.i] === "}" || s.src[s.i] === ")")
        s.fail(i18n.t("codeTools:types.error.listOpen", { char: s.src[s.i], line: s.lineOf(start) }));
      s.fail(`${i18n.t("codeTools:types.error.afterItem")} ${s.found()}`);
    }
  }
}

/** `bare`: keys and values with no { } around them (a few lines copied out of an object), up to the text's end. */
export function object(s: Scan, bare = false): Node {
  const entries = new Map<string, Node>(),
    start = s.i;
  if (!bare) s.i++;
  for (;;) {
    s.space();
    const c = s.src[s.i];
    if (bare && c === undefined) return { k: "obj", entries: [...entries] };
    if (bare && c === "}") s.fail(i18n.t("codeTools:types.error.strayBrace"));
    if (c === "}") {
      s.i++;
      return { k: "obj", entries: [...entries] };
    }
    if (c === undefined) s.fail(i18n.t("codeTools:types.error.object"), start);
    if (!bare && (c === "]" || c === ")"))
      s.fail(i18n.t("codeTools:types.error.objectOpen", { char: c, line: s.lineOf(start) }));
    let key = "";
    const keyAt = s.i;
    if (c === '"' || c === "'" || c === "`") key = text(s);
    else if (s.src.startsWith("...", s.i)) s.fail(i18n.t("codeTools:types.error.spreadObject"));
    else if (c === "[") s.fail(i18n.t("codeTools:types.error.computedKey"));
    else {
      const word = s.at(IDENT) || s.at(/\d[\w.]*/y);
      if (!word) s.fail(`${i18n.t("codeTools:types.error.keyStart")} ${s.found()}`);
      else {
        key = word;
        s.i += word.length;
      }
    }
    s.space();
    if (s.src[s.i] !== ":") {
      if (s.src[s.i] === "," || s.src[s.i] === "}") s.fail(i18n.t("codeTools:types.error.keyNoValue", { key }), keyAt);
      if (s.src[s.i] === "(") s.fail(i18n.t("codeTools:types.error.function"), keyAt);
      s.fail(`${i18n.t("codeTools:types.error.colon", { key })} ${s.found()}`);
    }
    s.i++;
    entries.set(key, value(s));
    s.space();
    if (s.src[s.i] === ",") s.i++;
    else if (bare) {
      if (s.i < s.src.length && s.src[s.i] !== "}") s.fail(`${i18n.t("codeTools:types.error.comma")} ${s.found()}`);
    } else if (s.src[s.i] !== "}") {
      if (s.i >= s.src.length) s.fail(i18n.t("codeTools:types.error.object"), start);
      if (s.src[s.i] === "]" || s.src[s.i] === ")")
        s.fail(i18n.t("codeTools:types.error.objectOpen", { char: s.src[s.i], line: s.lineOf(start) }));
      s.fail(`${i18n.t("codeTools:types.error.afterEntry")} ${s.found()}`);
    }
  }
}
