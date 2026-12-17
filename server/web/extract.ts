// A page's HTML as plain text: its title, date and the article (or main part), with headings and list items kept and
// menus and link lists dropped.

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  bdquo: "„",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
  deg: "°",
  middot: "·",
  bull: "•",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  szlig: "ß",
  eacute: "é",
  egrave: "è",
  agrave: "à",
  ccedil: "ç",
  ntilde: "ñ",
};
const point = (n: number) => {
  try {
    return n > 0 ? String.fromCodePoint(n) : "";
  } catch {
    return "";
  }
};
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) =>
    e[0] === "#" ? point(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (NAMED[e] ?? all),
  );

/** What a page says, without what's around it: the article (or main part) when it's marked, as plain text with
 *  headings and list items still recognizable. */
export function extract(html: string): { title: string; date?: string; text: string } {
  const meta = (name: string) => {
    const tag = html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${name}["'][^>]*>`, "i"))?.[0] || "";
    return decode(tag.match(/content=["']([^"']*)["']/i)?.[1] || "").trim();
  };
  const title = (meta("og:title") || decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ""))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  const when =
    meta("article:published_time") ||
    meta("datePublished") ||
    meta("date") ||
    html.match(/<time[^>]+datetime=["'](\d{4}-\d{2}-\d{2})/i)?.[1] ||
    "";
  let body = html
    .replace(/^[\s\S]*?<body\b[^>]*>/i, "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|svg|template|iframe|nav|footer|aside|form|select|button|figcaption)\b[\s\S]*?<\/\1>/gi,
      " ",
    );
  let marked = false;
  for (const tag of ["article", "main"]) {
    const from = body.search(new RegExp(`<${tag}\\b`, "i"));
    // (A long page may have been cut before the part ends: then to where it was cut.)
    let to = body.toLowerCase().lastIndexOf(`</${tag}>`);
    if (to < from) to = body.length;
    // (Only when it holds a good part of the page: some sites mark a teaser as the article.)
    if (from >= 0 && to - from > 1500) {
      body = body.slice(from, to);
      marked = true;
      break;
    }
  }
  if (!marked) body = body.replace(/<header\b[\s\S]*?<\/header>/gi, " ");
  // (A tag ends at the first ">" that isn't inside one of its quoted values: some pages keep data with ">" in them.)
  const lines = decode(
    body
      .replace(/<\/?[a-z][\w:-]*(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => {
        const name = tag.match(/^<\/?([a-z][\w:-]*)/i)![1].toLowerCase(),
          close = tag[1] === "/";
        if (/^h[1-6]$/.test(name)) return close ? "\n" : "\n\n## ";
        if (name === "li") return close ? "" : "\n- ";
        return name === "br" || (close && /^(p|div|tr|section|article|blockquote|ul|ol|table)$/.test(name))
          ? "\n"
          : " ";
      })
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .split("\n");
  // Menus, language pickers and link lists come out as long runs of list items of a word or two: dropped. (Items
  // with a number in them are kept: they may be the data.)
  const link = (l: string) => l === "-" || (/^- /.test(l) && l.length < 34 && !/\d/.test(l));
  const kept: string[] = [];
  for (let i = 0; i < lines.length;) {
    let j = i,
      items = 0;
    while (j < lines.length && (lines[j] === "" || link(lines[j]))) {
      if (lines[j]) items++;
      j++;
    }
    if (items >= 6) {
      i = j;
      kept.push("");
      continue;
    }
    kept.push(lines[i++]);
  }
  const text = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, ...(/^\d{4}-\d{2}-\d{2}/.test(when) ? { date: when.slice(0, 10) } : {}), text };
}
