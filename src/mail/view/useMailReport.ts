// What Mail shows, told to the server (for the chat's mail tools) and to the portal (`onView`) a moment after it
// changes: the place or the search, the first conversations, the one open, the email being written.
import { type MutableRefObject, useEffect, useRef } from "react";
import type { DeskState, PortalView } from "../../../shared/mail-desk";
import type { ComposeHandle } from "../compose";
import { when } from "../format";
import { tellDesk } from "../../mailDesk";
import type { Full, Page } from "../types";

interface Parts {
  onView?: (view: PortalView) => void;
  list: Page | null;
  thread: Full | null;
  open: unknown;
  subs: boolean;
  q: string;
  place: string;
  composeRef: MutableRefObject<ComposeHandle | null>;
  /** The compose window opened, closed or changed. */
  writing: unknown;
  composeTick: number;
}

export function useMailReport({ onView, list, thread, open, subs, q, place, composeRef, writing, composeTick }: Parts) {
  const viewNow = useRef(onView);
  viewNow.current = onView;
  const reportNow = useRef(() => {});
  reportNow.current = () => {
    const threads = list?.threads || [],
      c = composeRef.current?.state() ?? null,
      reading = thread && open ? thread : null;
    const first = threads
      .slice(0, 3)
      .map((x, i) => `${i + 1}. ${x.from}: “${x.subject}” (${when(x.date)})`)
      .join("; ");
    const text = [
      subs
        ? "Mail shows the subscriptions (newsletters and lists)."
        : `${q ? `Mail's list shows what the search “${q}” finds` : `Mail shows ${place}`}: ${threads.length ? `${threads.length}${list?.next ? " or more" : ""} conversation${threads.length === 1 ? "" : "s"}${first ? `, ${first}` : ""}` : "nothing"}.`,
      reading
        ? `Open in the reading view: “${reading.subject}” from ${reading.messages.at(-1)?.mine ? "me" : reading.messages.at(-1)?.name}.`
        : "",
      c ? `An email is being written to ${c.to || "nobody yet"}, subject “${c.subject || "(none)"}”.` : "",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 600);
    const view: PortalView = {
      title: reading ? `Mail · ${reading.subject}` : `Mail · ${q ? `Search: ${q}` : place}`,
      text,
      items: threads
        .slice(0, 20)
        .map((x, i) => ({ id: `${x.account}/${x.id}`, label: `${i + 1}. ${x.from} · ${x.subject} · ${when(x.date)}` })),
    };
    const state: Partial<DeskState> = {
      query: q,
      place,
      items: threads.map((x) => ({
        account: x.account,
        id: x.id,
        from: x.from,
        subject: x.subject,
        date: x.date,
        ...(x.unread ? { unread: true } : {}),
      })),
      open: reading ? { account: reading.account, id: reading.id, subject: reading.subject } : null,
      compose: c,
      view,
    };
    tellDesk({ state });
    viewNow.current?.(view);
  };
  useEffect(() => {
    const t = setTimeout(() => reportNow.current(), 400);
    return () => clearTimeout(t);
  }, [list, q, place, thread, open, subs, writing, composeTick]);
  return reportNow;
}
