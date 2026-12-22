// Right-clicks in an app's page, in the installed app's own window (server/src/desktop/own/menu.rs): this page can't
// see those, so the window tells of them, and does what's picked to the text there itself.
import i18n from "i18next";
import { ClipboardPaste, Copy, ExternalLink, Link, Scissors, TextSelect } from "lucide-react";
import { askWindow, onWindow } from "../App/TopBar/host";
import { openAt } from "./store";

/** What the window tells: where (in the screen's pixels), what the browser could do there, and the link under it. */
interface Said {
  x: number;
  y: number;
  can: string[];
  link: string;
}
const DOES = [
  { does: "cut", icon: Scissors, words: "cut", hint: "Ctrl+X" },
  { does: "copy", icon: Copy, words: "copy", hint: "Ctrl+C" },
  { does: "paste", icon: ClipboardPaste, words: "paste", hint: "Ctrl+V" },
  { does: "selectAll", icon: TextSelect, words: "selectAll", hint: "Ctrl+A" },
];

export const listenNative = () =>
  onWindow((what) => {
    if (!what.startsWith("menu ")) return;
    const said = JSON.parse(what.slice(5)) as Said;
    const word = (key: string) => i18n.t(`common:contextMenu.${key}`);
    let picked = "";
    const { link } = said;
    openAt({
      x: said.x / devicePixelRatio,
      y: said.y / devicePixelRatio,
      cover: true,
      // (It waits for the answer: an empty one when nothing was picked. Told once the pick is known.)
      gone: () => queueMicrotask(() => askWindow(`menu ${picked}`)),
      entries: [
        ...DOES.filter((d) => said.can.includes(d.does)).map((d) => ({
          icon: d.icon,
          label: word(d.words),
          hint: d.hint,
          run: () => void (picked = d.does),
        })),
        "-",
        /^https?:/.test(link) && { icon: ExternalLink, label: word("openLink"), run: () => void window.open(link) },
        link && {
          icon: Link,
          label: word("copyLink"),
          run: () => void navigator.clipboard?.writeText(link).catch(() => {}),
        },
      ],
    });
  });
