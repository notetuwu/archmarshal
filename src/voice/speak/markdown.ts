// An answer's Markdown as something to say: code blocks become "A code block.", tables and pictures are left out,
// links are their words, and the marks of Markdown go.

/** An answer's Markdown as plain text fit to be spoken: code blocks become "A code block." (once each), tables and
 *  pictures are left out, a link is its words (not its address), and the marks of Markdown go. Blocks are on lines of
 *  their own, each ending in a stop so the voice pauses there. */
export function speakable(markdown: string): string {
  const out: string[] = [];
  let para: string[] = [],
    fence: string | null = null,
    math = false,
    quoting = false;
  const end = (t: string) => (/[.!?…:;,]["')\]]*$/.test(t) ? t : `${t}.`);
  const flush = () => {
    const t = inline(para.join(" ")).trim();
    para = [];
    if (t) out.push(end(t));
  };
  for (const raw of markdown.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    if (fence !== null) {
      if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) {
      flush();
      fence = f[1];
      out.push("A code block.");
      continue;
    }
    // (A formula on lines of its own, between $$ and $$: not said.)
    if (math) {
      if (/\$\$\s*$/.test(line)) math = false;
      continue;
    }
    if (/^\s*\$\$/.test(line)) {
      flush();
      math = !/^\s*\$\$.+\$\$\s*$/.test(line);
      continue;
    }
    // Not said: tables (a row starts or ends with a bar), rules, lines of HTML. A blank line ends a paragraph.
    if (
      !line.trim() ||
      /^\s*\|/.test(line) ||
      /\|\s*$/.test(line) ||
      /^\s*([-*_]\s*){3,}$/.test(line) ||
      /^\s*<\/?[a-z][^>]*>\s*$/i.test(line)
    ) {
      flush();
      continue;
    }
    // A heading, a list item or a quote's line is a block of its own; other lines go on the paragraph before.
    const own = /^\s{0,3}#{1,6}\s|^\s*(?:[-*+]|\d+[.)])\s/.test(line),
      quote = /^\s*>/.test(line);
    if (own || quote !== quoting) flush();
    quoting = quote;
    para.push(
      line
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s*>+\s?/, "")
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, ""),
    );
    if (own && /^\s{0,3}#/.test(line)) flush();
  }
  flush();
  return out.join("\n");
}

/** Marks inside a line: links and pictures, code, emphasis, citations, bare addresses. */
function inline(s: string): string {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // pictures
    .replace(/\[\[(\d+)\]\]\([^)]*\)/g, "") // a report's citations, made links
    .replace(/\[([^\]]+)\]\((?:<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\)/g, "$1") // links: their words
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1") // reference links
    .replace(/<(https?:\/\/[^>]+)>/g, "a link") // autolinks
    .replace(/\bhttps?:\/\/[^\s)>\]]*[^\s)>\].,;:!?'"]/g, "a link") // bare addresses
    .replace(/<\/?[a-z][^>]*>/gi, "") // inline HTML
    .replace(/`([^`]+)`/g, "$1") // inline code: its text
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(\*|_)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/\[\d{1,3}(?:\s*[,;]\s*\d{1,3})*\]/g, "") // citations [3]
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1");
}
