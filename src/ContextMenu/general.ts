// The general right-click menu: for the text (cut, copy, paste, select all), the link or the picture under the
// pointer. It opens for every right-click that nothing else on the page took; a finger's long press is left alone,
// since that's how text is selected there.
import type { MouseEvent as ReactMouse } from "react";
import i18n from "i18next";
import { ClipboardPaste, Copy, ExternalLink, Image, Link, Scissors, TextSelect } from "lucide-react";
import { openAt, type Entry } from "./store";

const word = (key: string) => i18n.t(`common:contextMenu.${key}`);
const write = (text: string) => void navigator.clipboard?.writeText(text).catch(() => {});

type Field = HTMLInputElement | HTMLTextAreaElement;
const isField = (el: Element | null): el is Field =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && /^(text|search|url|tel|email|password|number)$/.test(el.type));

/** The entries for a field, or for text that can be edited. */
function editing(el: HTMLElement, picked: string): Entry[] {
  const field = isField(el) ? el : null,
    locked = !!field && (field.readOnly || field.disabled),
    hidden = field?.type === "password";
  // (Typed as the person would, so Ctrl+Z takes it back and what listens to the field hears of it.)
  const back = () => {
    if (document.activeElement !== el) el.focus({ preventScroll: true });
  };
  return [
    !locked && {
      icon: Scissors,
      label: word("cut"),
      hint: "Ctrl+X",
      off: !picked || hidden,
      run: () => (back(), document.execCommand("cut")),
    },
    { icon: Copy, label: word("copy"), hint: "Ctrl+C", off: !picked || hidden, run: () => write(picked) },
    !locked && {
      icon: ClipboardPaste,
      label: word("paste"),
      hint: "Ctrl+V",
      run: () => {
        back();
        void navigator.clipboard
          ?.readText()
          .then((text) => text && document.execCommand("insertText", false, text))
          .catch(() => {});
      },
    },
    {
      icon: TextSelect,
      label: word("selectAll"),
      hint: "Ctrl+A",
      run: () => (back(), document.execCommand("selectAll")),
    },
  ];
}
async function copyPicture(img: HTMLImageElement) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext("2d")!.drawImage(img, 0, 0);
  const png = new Promise<Blob>((done, no) => c.toBlob((b) => (b ? done(b) : no(new Error("empty")))));
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}
const selected = (el: Element | null) =>
  isField(el)
    ? el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0)
    : (window.getSelection()?.toString() ?? "");

function entriesAt(target: Element): Entry[] {
  const field = target.closest<HTMLElement>("input, textarea, [contenteditable]:not([contenteditable=false])");
  if (field && (isField(field) || field.isContentEditable)) return editing(field, selected(field));
  const link = target.closest<HTMLAnchorElement>("a[href]"),
    img = target.closest("img"),
    picked = selected(null);
  return [
    picked.trim() && { icon: Copy, label: word("copy"), hint: "Ctrl+C", run: () => write(picked) },
    "-",
    link && { icon: ExternalLink, label: word("openLink"), run: () => link.click() },
    link && { icon: Link, label: word("copyLink"), run: () => write(link.href) },
    "-",
    img && { icon: Image, label: word("copyPicture"), run: () => void copyPicture(img).catch(() => {}) },
  ];
}

/** Opens a menu where the pointer is, for a right-click on something. `reading`: it's text to read (a message), so what
 *  can be done with what's selected, the link or the picture there comes first. */
export function openMenu(e: ReactMouse, entries: Entry[], reading = false) {
  const target = e.target as Element;
  // (A field that's being typed in has the general menu: cut, copy, paste.)
  if (target.closest("input, textarea, [contenteditable]")) return;
  e.preventDefault();
  e.stopPropagation();
  openAt({ x: e.clientX, y: e.clientY, entries: reading ? [...entriesAt(target), "-", ...entries] : entries });
}

export function listenGeneral() {
  const on = (e: MouseEvent) => {
    if (e.defaultPrevented) return;
    const by = (e as PointerEvent).pointerType;
    if (by === "touch" || by === "pen") return;
    e.preventDefault();
    const target = e.target instanceof Element ? e.target : document.body;
    // (From the keyboard's menu key there's no pointer: under what the keyboard is in.)
    const r = target.getBoundingClientRect(),
      keys = !e.clientX && !e.clientY;
    openAt({ x: keys ? r.left + 8 : e.clientX, y: keys ? r.top + 20 : e.clientY, entries: entriesAt(target) });
  };
  window.addEventListener("contextmenu", on);
  return () => window.removeEventListener("contextmenu", on);
}
