// Markdown within a line (`code`, bold, italic, struck, links, characters by name), made into elements and text
// only, never HTML from the text.
import i18n from "i18next";
import { el } from "./dom";
import type { MdHost } from "./md-code";

const ENTITIES: Record<string, string> = {
  nbsp: "\u00a0",
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  copy: "©",
};
// One thing after another, whichever comes first in the text. (The groups are numbered across the whole of it, so
// the two that look back at a group are written as text.)
const INLINE = new RegExp(
  [
    /\\([!-/:-@[-`{-~])/.source, // 1: a character kept as it is
    /(`+)([^]*?[^`])\2(?!`)/.source, // 2, 3: code
    /!?\[((?:[^[\]\\]|\\.|\[[^[\]]*\])*)\]\(\s*<?((?:[^\s()<>]|\([^\s()]*\))+)>?(?:\s+["'][^"']*["'])?\s*\)/.source, // 4, 5: a link
    /<((?:https?|mailto):[^\s<>]+)>/.source, // 6: an address in angle brackets
    /\b(https?:\/\/[^\s<>`]*[^\s<>`.,;:!?'")\]}*_])/.source, // 7: an address by itself
    String.raw`(\*\*|__)(?=\S)([^]*?\S)\8`, // 8, 9: bold
    String.raw`(?<![\w*])(\*|_)(?=[^\s*_])([^]*?[^\s*_])\10(?![\w*])`, // 10, 11: italic
    /~~(?=\S)([^]*?\S)~~/.source, // 12: struck
    /&(#\d{1,7}|#x[\da-f]{1,6}|[a-z]{2,6});/.source, // 13: a named or numbered character
    /( {2,}|\\)\n/.source, // 14: a line that ends there
    /<br\s*\/?>/.source, // the same, as HTML has it
    /<!--[^]*?-->/.source, // a note that isn't shown
  ].join("|"),
  "gi",
);

/** A link: one to the web opens in a new tab; one to a file opens it in the editor; anything else is only its words. */
function link(host: MdHost, href: string, title: string): HTMLElement {
  if (/^(https?|mailto):/i.test(href)) {
    const a = el("a", "cs-md-link");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.title = i18n.t("codeTools:hover.openLinkTip", { href });
    return a;
  }
  if (/^file:\/\//i.test(href)) {
    const a = el("a", "cs-md-link");
    a.href = "#";
    a.title = title || i18n.t("codeTools:hover.openSourceTip");
    a.addEventListener("click", (e) => {
      e.preventDefault();
      host.openFile(href);
    });
    return a;
  }
  return el("span");
}
export function inline(host: MdHost, into: Node, text: string, depth = 0) {
  let last = 0;
  const plain = (s: string) => {
    if (s) into.appendChild(document.createTextNode(s.replace(/\s*\n\s*/g, " ")));
  };
  if (depth > 6) return plain(text);
  const re = new RegExp(INLINE.source, "gi");
  for (let m = re.exec(text); m; m = re.exec(text)) {
    plain(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] != null) plain(m[1]);
    else if (m[3] != null)
      into.appendChild(el("code", "cs-md-c", m[3].replace(/\n/g, " ").replace(/^ (.*[^ ].*) $/, "$1")));
    else if (m[5] != null) {
      if (m[0][0] === "!")
        plain(m[4]); // (a picture: its words; nothing is fetched)
      else {
        const a = into.appendChild(link(host, m[5], ""));
        inline(host, a, m[4], depth + 1);
        if (!a.textContent) a.textContent = m[5];
      }
    } else if (m[6] != null || m[7] != null) {
      const href = m[6] ?? m[7];
      into.appendChild(link(host, href, "")).textContent = href;
    } else if (m[9] != null) inline(host, into.appendChild(el("strong")), m[9], depth + 1);
    else if (m[11] != null) inline(host, into.appendChild(el("em")), m[11], depth + 1);
    else if (m[12] != null) inline(host, into.appendChild(el("s")), m[12], depth + 1);
    else if (m[13] != null) {
      const k = m[13].toLowerCase(),
        code = k[0] === "#" ? (k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)) : 0;
      plain(code ? (code <= 0x10ffff ? String.fromCodePoint(code) : m[0]) : (ENTITIES[k] ?? m[0]));
    } else if (/^<!--/.test(m[0])) {
      /* not shown */
    } else into.appendChild(el("br"));
  }
  plain(text.slice(last));
}
