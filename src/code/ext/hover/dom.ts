// Small helpers the hover, its Markdown and the parameters' box draw with: an element with a class and text, and a
// Lucide icon.
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
/** A Lucide icon (its paths), as the page's other icons are drawn. */
export function icon(...paths: string[]): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    class: "lucide",
    "aria-hidden": "true",
  }))
    svg.setAttribute(k, v);
  for (const d of paths) svg.appendChild(document.createElementNS(NS, "path")).setAttribute("d", d);
  return svg;
}
