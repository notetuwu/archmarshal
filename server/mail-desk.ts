// Mail's desk (shared/mail-desk.ts): the server's side. The Mail page says what it shows and what's in its compose
// window (POST /api/mail/desk), and hears the chat's mail tools' commands over the pages' answer for activity
// (activity.ts toPages; src/mailDesk.ts listens): show a search, open a conversation, open the compose window, change
// its fields, send. Each command is answered by the page once it's done (an ack), so a tool's answer says what the
// window holds by then.
//
// Nothing here sends mail: "send" asks the page to press its own Send for the email it shows, and the mail tool only
// gives that command after the person said yes (server/own/tools.ts askFirst).
import type http from "node:http";
import { onPageJoins, pagesOpen, toPages } from "./activity";
import type { DeskAck, DeskCommand, DeskCompose, DeskOrder, DeskState } from "../shared/mail-desk";

const EMPTY: DeskState = {
  query: "",
  place: "Inbox",
  items: [],
  open: null,
  compose: null,
  view: { title: "Mail", text: "" },
  at: 0,
};
let state: DeskState = EMPTY;
/** Listeners in place of pages (the tests), and the commands waiting for their answer. */
const pages = new Set<(cmd: DeskCommand) => void>();
const waiting = new Map<number, (ack: DeskAck) => void>();
let next = 1;

/** What Mail shows, as the page last said it. */
export const deskState = () => state;
/** How many pages hear the commands (0: no window of the portal is open). */
export const deskPages = () => pages.size + pagesOpen();
// (A page that comes (back) says at once what it shows: after a restart of the server too.)
onPageJoins(() => {
  toPages({ type: "mail-desk", cmd: { do: "report", id: next++, front: false } });
});

/** A page says what it shows (its view), or answers a command. */
export function deskReport(b: { state?: Partial<DeskState>; ack?: DeskAck }) {
  if (b.state && typeof b.state === "object") {
    const s = b.state;
    state = {
      query: typeof s.query === "string" ? s.query.slice(0, 300) : state.query,
      place: typeof s.place === "string" ? s.place.slice(0, 80) : state.place,
      items: Array.isArray(s.items)
        ? s.items
            .slice(0, 60)
            .map((x) => ({
              account: String(x?.account || ""),
              id: String(x?.id || ""),
              from: String(x?.from || "").slice(0, 200),
              subject: String(x?.subject || "").slice(0, 300),
              date: String(x?.date || ""),
              ...(x?.unread ? { unread: true } : {}),
            }))
        : state.items,
      open:
        s.open === undefined
          ? state.open
          : s.open && typeof s.open === "object"
            ? {
                account: String(s.open.account || ""),
                id: String(s.open.id || ""),
                subject: String(s.open.subject || "").slice(0, 300),
              }
            : null,
      compose: s.compose === undefined ? state.compose : composeOf(s.compose),
      view:
        s.view && typeof s.view === "object"
          ? {
              title: String(s.view.title || "Mail").slice(0, 120),
              text: String(s.view.text || "").slice(0, 600),
              ...(Array.isArray(s.view.items)
                ? {
                    items: s.view.items
                      .slice(0, 20)
                      .map((x) => ({ id: String(x?.id || ""), label: String(x?.label || "").slice(0, 200) })),
                  }
                : {}),
            }
          : state.view,
      at: Date.now(),
    };
  }
  const ack = b.ack;
  if (ack && typeof ack === "object" && typeof ack.id === "number") {
    if (ack.compose !== undefined) state = { ...state, compose: composeOf(ack.compose), at: Date.now() };
    const done = waiting.get(ack.id);
    if (done) {
      waiting.delete(ack.id);
      done(ack);
    }
  }
}
function composeOf(c: unknown): DeskCompose | null {
  if (!c || typeof c !== "object") return null;
  const x = c as Record<string, unknown>,
    s = (v: unknown, max = 2000) => String(v ?? "").slice(0, max);
  return {
    kind: (["new", "reply", "forward", "draft"].includes(String(x.kind)) ? x.kind : "new") as DeskCompose["kind"],
    account: s(x.account, 200),
    to: s(x.to),
    cc: s(x.cc),
    bcc: s(x.bcc),
    subject: s(x.subject, 900),
    body: s(x.body, 100_000),
    files: Array.isArray(x.files) ? x.files.slice(0, 40).map((f) => s(f, 200)) : [],
  };
}

/** Hands a command to the pages and waits for the first answer (ms at most). Null: no page has Mail loaded, or none
 *  answered in time. */
export function deskCommand(order: DeskOrder, front: boolean, ms = 4000): Promise<DeskAck | null> {
  const cmd = { ...order, id: next++, front } as DeskCommand;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(cmd.id);
      resolve(null);
    }, ms);
    waiting.set(cmd.id, (ack) => {
      clearTimeout(timer);
      resolve(ack);
    });
    for (const p of pages) {
      try {
        p(cmd);
      } catch {
        /* that listener is gone */
      }
    }
    if (!toPages({ type: "mail-desk", cmd }) && !pages.size) {
      clearTimeout(timer);
      waiting.delete(cmd.id);
      resolve(null);
    }
  });
}
/** A listener in place of a page (the tests): gets each command; deskReport answers it. */
export function watchDesk(fn: (cmd: DeskCommand) => void): () => void {
  pages.add(fn);
  return () => {
    pages.delete(fn);
  };
}

/** /api/mail/desk… False: not one of them. */
export async function handleDesk(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  p: string,
  body: () => Promise<any>,
): Promise<boolean> {
  if (p === "/api/mail/desk" && req.method === "POST") {
    if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) {
      res.writeHead(415).end();
      return true;
    }
    deskReport(await body());
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end('{"ok":true}');
    return true;
  }
  return false;
}
