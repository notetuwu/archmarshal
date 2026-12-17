// The small parts of the Google guide's screens: a link button, an API's page, a value to copy, a box of Google's
// form, the warning at the top of a step, and the shape of one step of the setup.
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, ExternalLink, TriangleAlert } from "lucide-react";

export interface Part {
  id: string;
  title: string;
  /** Left out when a client is saved already. */
  setupOnly?: boolean;
  /** Guided: what the page is, why this is needed, and what to do there. */
  what: ReactNode;
  why: ReactNode;
  how: ReactNode[];
  /** What can't be undone, shown in a box at the top of the screen. */
  warn?: ReactNode;
  /** Quick: the whole step in a line or two. */
  short: ReactNode;
  links: ReactNode;
  /** Values to copy or fields to fill, below the instructions. */
  fields?: ReactNode;
}

export const Link = ({ href, children }: { href: string; children: string }) => (
  <a className="btn small" href={href} target="_blank" rel="noreferrer">
    {children} <ExternalLink />
  </a>
);
export const ApiPage = ({ id, name }: { id: string; name: string }) => (
  <Link href={`https://console.cloud.google.com/apis/library/${id}`}>{name}</Link>
);
function Copyable({ text }: { text: string }) {
  const { t } = useTranslation("settings");
  const [done, setDone] = useState(false);
  return (
    <span className="wz-copy">
      <code>{text}</code>
      <button
        type="button"
        className="icon-btn"
        title={t("common:actions.copy")}
        onClick={() =>
          navigator.clipboard.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          })
        }
      >
        {done ? <Check /> : <Copy />}
      </button>
    </span>
  );
}
/** A box of Google's form, under the name Google gives it: what to paste there, or why it stays empty. */
export const Box = ({ name, value, note }: { name: ReactNode; value?: string; note?: string }) => (
  <div className="wz-box">
    <span>{name}</span>
    {value ? <Copyable text={value} /> : <i>{note}</i>}
  </div>
);
/** The markup the guide's sentences may hold. */
export const MARKS = { b: <b />, i: <i />, code: <code /> };

export const HOME = "https://github.com/notetuwu/trip-planner",
  PRIVACY = "https://github.com/notetuwu/trip-planner/blob/main/PRIVACY.md";

export const warning = (text: ReactNode) =>
  text ? (
    <div className="wz-warn" role="note">
      <TriangleAlert />
      <span>{text}</span>
    </div>
  ) : null;
/** A sentence of the guide, with its markup (Trans with the brand). */
export type Say = (key: string, values?: Record<string, unknown>) => ReactNode;
