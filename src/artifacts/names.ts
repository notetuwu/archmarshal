// Which blocks are files, and what they're called: file names and paths, what kind of file a name is, the name a
// fence gives its block, and the project file a reference in a page means.
import type { ProjectFile } from "./host";

/** A file's name, with or without folders before it: "app.py", "src/app.ts". */
export const FILE = /^[\w@.-]+(?:[/\\][\w@.-]+)*\.[A-Za-z0-9]{1,8}$/;
export const NAMED = /(?:^|\s)(?:title|filename|file|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i;
export const FENCE_END = /^\s*(?:`{3,}|~{3,})\s*$/;
export const FENCE_START = /^([ \t>]*)(`{3,}|~{3,})(.*)$/;

/** A name with "/" between its folders and nothing before the first; `fileId` is that in lower case. */
export const pathOf = (name: string) => name.replace(/\\/g, "/").replace(/^(?:\.?\/)+/, "");
export const fileId = (name: string) => pathOf(name).toLowerCase();
export const baseOf = (name: string) => name.split(/[/\\]/).pop() || name;
export const endOf = (name: string) => (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] || "").toLowerCase();
export const isPage = (f: { lang: string; name: string }) =>
  f.lang === "html" || f.lang === "htm" || /\.html?$/i.test(f.name);
export const isSvg = (f: { lang: string; name: string; text: string }) =>
  f.lang === "svg" || /\.svg$/i.test(f.name) || (f.lang === "xml" && /<svg[\s>]/i.test(f.text));
export const isScript = (f: ProjectFile) =>
  /^(js|mjs)$/.test(endOf(f.name)) || f.lang === "js" || f.lang === "javascript";

/** The line before the fence, when it is nothing but a file's name: plain, bold or in backticks, as a heading or
 *  not, with or without a colon at its end. */
export function nameBefore(before: string) {
  let line = (before.trimEnd().split("\n").pop() || "").trim().replace(/^#{1,6}\s+/, "");
  for (let i = 0; i < 4; i++) {
    line = line.replace(/:$/, "").trim();
    const wrapped = /^(\*\*|__|\*|_|`)(.+)\1$/.exec(line);
    if (!wrapped) break;
    line = wrapped[2].trim();
  }
  return FILE.test(line) ? line : "";
}

/** The language and the file name a fence gives: its first word (```ts, ```ts:src/app.ts), what follows it
 *  (```html index.html, ```python title="app.py"), or else the line before it. */
export function named(word: string, meta: string, before: () => string) {
  let lang = word,
    file = "";
  const colon = lang.indexOf(":");
  if (colon > 0 && FILE.test(lang.slice(colon + 1))) {
    file = lang.slice(colon + 1);
    lang = lang.slice(0, colon);
  }
  if (!file && meta) {
    const said = NAMED.exec(meta),
      first = meta.split(/\s+/)[0];
    file = said ? said[1] || said[2] || said[3] : FILE.test(first) ? first : "";
  }
  return { lang: lang.toLowerCase(), file: file || nameBefore(before()) };
}
/** The file a fence says it edits (```edit style.css), or "". */
export const edited = (word: string, meta: string) =>
  word.toLowerCase() === "edit"
    ? meta
        .trim()
        .split(/\s+/)[0]
        ?.replace(/^["'`]+|["'`:]+$/g, "") || ""
    : "";

/** The project file a reference in a page means ("style.css", "./js/app.js", "../index.html", "/about.html#team"),
 *  seen from the file `from`: the path it makes, or else the file whose name is it or ends with it. */
export function fileFor(ref: string, from: string, files: ProjectFile[]): ProjectFile | undefined {
  let path = ref.split("#")[0].split("?")[0].trim().replace(/\\/g, "/");
  if (!path || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("//")) return undefined;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* as written */
  }
  const made: string[] = [];
  for (const step of ((path.startsWith("/") ? "" : from.slice(0, from.lastIndexOf("/") + 1)) + path).split("/")) {
    if (step === "..") made.pop();
    else if (step && step !== ".") made.push(step);
  }
  const full = made.join("/").toLowerCase(),
    plain = fileId(path.replace(/^(?:\.\.?\/)+/, ""));
  // A link to a folder, or to a page without its ending.
  const ways = (p: string) => (p ? [p, `${p}.html`, `${p}/index.html`] : ["index.html"]);
  for (const p of [...ways(full), ...ways(plain)]) {
    const f = files.find((x) => x.id === p);
    if (f) return f;
  }
  return plain ? files.find((x) => x.id.endsWith(`/${plain}`) || plain.endsWith(`/${x.id}`)) : undefined;
}
