// The share server: shared Drive folders for people outside, at its own port on this computer (127.0.0.1 — whatever
// reaches it from outside comes through a proxy the person sets up over the internet, never a port of its own). It knows
// nothing of chats, settings, terminals or models. It's in two parts, so that what strangers send never reaches the
// program that holds everything else:
//   the front   guest.ts, listen.ts   answers the internet, in a locked process of its own (front.ts): it may read what's
//                                     shared and the built page, and write nothing
//   the desk    desk.ts, access.ts    in Archmarshal: who a visitor is, what they may reach, and what's written down
//
// The person's own side (main.ts and its API) takes what is exported from here:
//   startShareServer(opts?) / stopShareServer() / ports.share   run it, and where it answers
//   sharesChanged()                                              after a change to what's shared: the front may read that
//   listShares / shareOf / createShare / removeShare / setShareRole / setShareAccess / shareFolder / shareTarget   the shares themselves (server/share/store.ts)
//   listOverrides / overridesOf / setOverride / removeOverride   the overrides over them (server/share/store.ts)
//   sendInvite(shareId) / setSendMail(fn) / setPublicBase(url)   invite links and the mail hook (server/share/mail.ts)
// The routes the person's page uses are in server/share/api.ts; Tailscale Funnel in server/share/funnel.ts.
import type http from "node:http";
import { openDesk } from "./desk";
import { closeFront, openFront, renewFront, tellBase } from "./front";
import { listenFrom, shareServer } from "./listen";
import { setLocalBase, setPublicBase as setBase } from "./mail";
import { setSharingState, sharingPort, sharingState } from "./state";
import { listOverrides } from "./store";

/** The share server's port, set once it's listening (like the API's ports in server/share.ts). */
export const ports = { share: 0 };
/** Tests: the front in this same process. */
let here: { server: http.Server; desk: ReturnType<typeof openDesk> } | null = null;
let follow: NodeJS.Timeout | undefined;
/** Which start is the current one: stopping meanwhile makes one under way end. */
let turn = 0;

const paused = () => Object.assign(new Error("Sharing is paused. Resume it in Settings → Sharing."), { status: 409 });
/** Starts it: listening on 127.0.0.1 only, on `port` or the first free one after it (PORTAL_SHARE_PORT, else the one it
 *  has had, state.ts; 0 takes whatever the computer offers). Already running: its port again. Never while sharing is
 *  paused: this is the one place it starts, so nothing can bring it back behind the owner's back. `here`: the front in
 *  this process, for tests that look inside it; Archmarshal never does that. */
export async function startShareServer(opts: { port?: number; here?: boolean } = {}): Promise<number> {
  if (sharingState().paused) throw paused();
  if (ports.share) return ports.share;
  const mine = turn;
  const chosen = opts.port ?? (Number(process.env.PORTAL_SHARE_PORT) || 0),
    from = opts.port ?? (chosen || sharingPort());
  let port: number;
  if (opts.here) {
    const desk = openDesk(),
      server = shareServer(desk);
    port = await listenFrom(server, from);
    here = { server, desk };
  } else port = await openFront(from);
  // (Paused while this one was getting its port: it isn't kept.)
  if (mine !== turn || sharingState().paused) {
    await end();
    throw paused();
  }
  ports.share = port;
  clearInterval(follow);
  follow = setInterval(lookAfter, 15_000);
  follow.unref();
  if (opts.port === undefined && !chosen && sharingState().port !== port) setSharingState({ port });
  setLocalBase(`http://127.0.0.1:${port}`);
  tellBase();
  return port;
}

/** Every few seconds: closed files that programs saved anew are followed, so one saved and then renamed stays closed
 *  (store.ts's followSaved); and folders moved outside Archmarshal may be read where they are now, and no others. (It
 *  runs on a timer, where an error would end Archmarshal: a list that can't be written once is tried again.) */
export function lookAfter(): void {
  try {
    listOverrides();
  } catch (e) {
    console.error("[share]", (e as Error).message);
  }
  void sharesChanged();
}

async function end() {
  const was = here;
  here = null;
  if (was) {
    await new Promise<void>((resolve) => {
      was.server.close(() => resolve());
      was.server.closeAllConnections();
    });
    await was.desk.gone();
  }
  await closeFront();
}
/** Stops it and forgets its port. Connections are cut, uploads under way dropped. */
export async function stopShareServer(): Promise<void> {
  turn++;
  clearInterval(follow);
  ports.share = 0;
  setLocalBase("");
  await end();
}

/** What's shared has changed: the front may read that from now on, and nothing else. */
export async function sharesChanged(): Promise<void> {
  if (!ports.share || here) return;
  try {
    await renewFront();
  } catch (e) {
    console.error("[share]", (e as Error).message);
  }
}
/** The address the share server is published at (the funnel's), for the links and the Origin check. */
export function setPublicBase(url: string): void {
  setBase(url);
  tellBase();
}

// What the rest of Archmarshal takes from here: the shares, the overrides over them, uploads and the mail hook.
export { SHARE_MARK } from "./listen";
export { MAX_UPLOAD, resetUploads, uploadUsage } from "./uploads";
export {
  removeAllShares,
  createShare,
  listShares,
  removeShare,
  setShareRole,
  setShareAccess,
  shareFolder,
  shareOf,
  sharesWithEmail,
  listOverrides,
  overridesOf,
  setOverride,
  removeOverride,
  sharesDamaged,
  shareTarget,
} from "./store";
export { baseFor, deliverMail, sendInvite, setSendMail } from "./mail";
export { listKnown, type KnownEmail } from "./known";
export { COOKIE as SHARE_COOKIE, CODE_MS, INVITE_MS, SESSION_MS } from "./tokens";
