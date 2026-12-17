// The preview of a page: its scripts, stylesheets and modules made to run from the chat's files inside a frame that
// can't reach Archmarshal.
import type { ProjectFile } from "./host";
import { FOLLOW, HOME, inScript, svgUrl } from "./follow";
import { fileFor, isScript, isSvg, pathOf } from "./names";

/** A script as the preview runs it. A page can't be kept from going elsewhere by script, and can't be asked where
 *  it went, so the plain ways of going (location.href = …, location.assign(…)) are turned into FOLLOW's __preview,
 *  which says where instead. */
const goes = (js: string) =>
  js
    .replace(/(?<![\w$.])(?:(?:window|self|top|parent|document)\.)?location\.href\s*=(?!=)/g, "__preview.to =")
    .replace(/(?<![\w$.])(?:window|self|document)\.location\s*=(?!=)/g, "__preview.to =")
    .replace(/(?<![\w$.])(?:(?:window|self|document)\.)?location\.(?:assign|replace)\s*\(/g, "__preview.go(");
/** A module as the preview runs it: what it imports by a relative name is asked for by its whole address, which the
 *  page's import map knows (a module in a data: address has no folder to be relative to). */
const imports = (js: string, from: string) =>
  goes(js).replace(
    /(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.{1,2}\/[^"'\n]+)\2/g,
    (all, before: string, quote: string, ref: string) => {
      try {
        return `${before}${quote}${new URL(ref, `${HOME}/${from}`).href}${quote}`;
      } catch {
        return all;
      }
    },
  );

/** A stylesheet as the preview has it: what it imports from the chat's files is put into it, and its pictures from
 *  them (SVG) become data URLs. */
function cssFor(css: string, from: string, files: ProjectFile[], depth = 0): string {
  return css
    .replace(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/gi, (all, ref: string, media: string) => {
      const f = depth < 6 ? fileFor(ref, from, files) : undefined;
      if (!f) return all;
      const inner = cssFor(f.text, f.id, files, depth + 1);
      return media.trim() ? `@media ${media.trim()} {\n${inner}\n}` : inner;
    })
    .replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (all, _quote: string, ref: string) => {
      const f = fileFor(ref, from, files);
      return f && isSvg(f) ? `url("${svgUrl(f)}")` : all;
    });
}

/** A page as the preview shows it: the chat's stylesheets and scripts it links are put into it, the chat's SVG
 *  pictures become data URLs, modules find each other, and FOLLOW is put first. What isn't among the chat's files
 *  is left as it is written. */
export function pageFor(text: string, id: string, files: ProjectFile[], hash: string) {
  const doc = new DOMParser().parseFromString(text, "text/html");
  const get = (ref: string | null) => (ref ? fileFor(ref, id, files) : undefined);
  const here = files.find((f) => f.id === id),
    folder = pathOf(here?.name || "").replace(/[^/]*$/, "");
  doc.querySelectorAll("link[href]").forEach((link) => {
    const f = get(link.getAttribute("href")),
      rel = (link.getAttribute("rel") || "").toLowerCase().split(/\s+/);
    if (!f) return;
    if (rel.includes("stylesheet")) {
      const style = doc.createElement("style"),
        media = link.getAttribute("media");
      if (media) style.setAttribute("media", media);
      style.textContent = cssFor(f.text, f.id, files);
      style.setAttribute("data-file", f.name);
      link.replaceWith(style);
    } else if (isSvg(f)) link.setAttribute("href", svgUrl(f));
  });
  doc.querySelectorAll("style:not([data-file])").forEach((style) => {
    style.textContent = cssFor(style.textContent || "", id, files);
  });
  const runs = (type: string | null) => !type || /^(module|(text|application)\/(java|ecma)script)$/i.test(type.trim());
  const safe = (js: string) => js.replace(/<\/(script)/gi, "<\\/$1");
  doc.querySelectorAll("script").forEach((script) => {
    const type = script.getAttribute("type"),
      module = (type || "").trim().toLowerCase() === "module";
    if (!runs(type)) return;
    if (!script.hasAttribute("src")) {
      script.textContent = safe(module ? imports(script.textContent || "", folder) : goes(script.textContent || ""));
      return;
    }
    const f = get(script.getAttribute("src"));
    if (!f) return;
    const own = doc.createElement("script");
    if (type) own.setAttribute("type", type);
    own.textContent = safe(module ? imports(f.text, pathOf(f.name)) : goes(f.text));
    // A script that was to wait for the page ("defer") would now run where it stands: it goes to the page's end.
    if (script.hasAttribute("defer") && !module) {
      script.remove();
      doc.body.append(own);
    } else script.replaceWith(own);
  });
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes])
      if (/^on[a-z]+$/i.test(a.name) && /location/.test(a.value)) el.setAttribute(a.name, goes(a.value));
  });
  doc.querySelectorAll("[src]:not(script):not(iframe):not(frame)").forEach((el) => {
    const f = get(el.getAttribute("src"));
    if (f && isSvg(f)) el.setAttribute("src", svgUrl(f));
  });
  const first: Element[] = [];
  const base = doc.createElement("base");
  base.setAttribute("href", `${HOME}/${folder}`);
  first.push(base);
  const follow = doc.createElement("script");
  const given: Record<string, string> = {};
  for (const f of files) given[f.id] = f.text;
  follow.textContent = FOLLOW.replace("HASH", () => inScript(hash)).replace("FILES", () => inScript(given));
  first.push(follow);
  // Modules of the chat import each other by address: each address stands for the file's text.
  const scripts = files.filter(isScript);
  if (
    scripts.length &&
    doc.querySelector('script[type="module" i]') &&
    !doc.querySelector('script[type="importmap" i]')
  ) {
    const map = doc.createElement("script"),
      to: Record<string, string> = {};
    map.setAttribute("type", "importmap");
    for (const f of scripts)
      to[new URL(pathOf(f.name), `${HOME}/`).href] =
        `data:text/javascript;charset=utf-8,${encodeURIComponent(imports(f.text, pathOf(f.name)))}`;
    map.textContent = inScript({ imports: to });
    first.push(map);
  }
  doc.head.prepend(...first);
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}
