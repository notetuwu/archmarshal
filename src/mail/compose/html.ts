// The message box's words and pictures: a file as a data URL, plain words as the box holds them (and back), the
// signature, and a file's size as the language writes it.
import { formatNumber } from "../../i18n/format";

export const size = (n: number) =>
  n > 1e6
    ? formatNumber(n / 1e6, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 })
    : n > 1e3
      ? formatNumber(Math.round(n / 1e3), { style: "unit", unit: "kilobyte" })
      : formatNumber(n, { style: "unit", unit: "byte" });
export const dataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
export const esc = (s: string) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Plain words as the message box holds them: a line each. */
export const toHtml = (text: string) =>
  text
    .split("\n")
    .map((l) => `<div>${esc(l) || "<br>"}</div>`)
    .join("");
export const signed = (signature: string) =>
  signature.trim() ? `<div data-sig><div><br></div><div>--</div>${toHtml(signature.trim())}</div>` : "";
/** What a piece of the message box says in plain words (its lines kept), leaving the signature out when asked. */
export function toText(node: Node, withSignature = true): string {
  let out = "";
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      out += n.textContent;
      return;
    }
    if (!(n instanceof HTMLElement) || (!withSignature && n.hasAttribute("data-sig"))) return;
    if (n.tagName === "BR") {
      out += "\n";
      return;
    }
    const block = /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|UL|OL|TR|PRE)$/.test(n.tagName);
    if (block && out && !out.endsWith("\n")) out += "\n";
    if (n.tagName === "LI") out += "- ";
    // (An empty line is a block holding only a line break: it counts once.)
    if (block && n.childNodes.length === 1 && n.firstChild instanceof HTMLElement && n.firstChild.tagName === "BR") {
      out += "\n";
      return;
    }
    n.childNodes.forEach(walk);
    if (block && !out.endsWith("\n")) out += "\n";
  };
  node.childNodes.forEach(walk);
  return out.replace(/\n+$/, "");
}
