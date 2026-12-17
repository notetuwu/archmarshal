// An email's body in the reading view: its own layout in a frame that can run nothing and, until asked, loads nothing
// from the internet; or its plain text.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { linksLeave } from "../../links";
import type { Msg } from "../types";

/** The email's own HTML as a page for the frame. Nothing in it may run or load, except pictures once allowed; the
 *  pictures that came inside the email are asked of the portal. `dark` turns a light email dark (and its pictures back). */
function page(m: Msg, pictures: boolean, dark: boolean) {
  const here = location.origin,
    inline = (cid: string) => `${here}/api/mail/inline?${new URLSearchParams({ account: m.account, id: m.id, cid })}`;
  const safe = m.html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<meta\b[^>]*http-equiv[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/(["'(])cid:([^"')\s>]+)/gi, (_m, lead: string, cid: string) => lead + inline(cid));
  return (
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: ${here}${pictures ? " https: http:" : ""}">` +
    `<base target="_blank"><style>html{color-scheme:light;background:#fff}body{margin:18px 22px;font:14px/1.5 system-ui,sans-serif;color:#222;overflow-wrap:anywhere}img{max-width:100%;height:auto}` +
    `${dark ? "html{background:#e6e6e4;filter:invert(1) hue-rotate(180deg)}img,video,picture>source,[background]{filter:invert(1) hue-rotate(180deg)}" : ""}</style>${safe}`
  );
}
/** An email's body, filling the room it's given and scrolling by itself: its own layout in a frame, or its plain text. */
export function Body({ m, pictures, dark }: { m: Msg; pictures: boolean; dark: boolean }) {
  const { t } = useTranslation("mail");
  const doc = useMemo(() => (m.html ? page(m, pictures, dark) : ""), [m, pictures, dark]);
  if (!doc) return <pre className="mail-plain">{m.text || t("read.noText")}</pre>;
  // (In the installed app's window the frame is of this page's origin, so that its links can be sent to the default
  // browser from here (links.ts). Scripts stay off either way: by the sandbox, and by the page's own policy above.)
  return (
    <iframe
      key={`${pictures}${dark}`}
      className={`mail-frame${dark ? " dark" : ""}`}
      title={m.subject}
      sandbox={`allow-popups allow-popups-to-escape-sandbox${linksLeave() ? " allow-same-origin" : ""}`}
      referrerPolicy="no-referrer"
      srcDoc={doc}
    />
  );
}
