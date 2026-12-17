// The server's long-lived streams over one WebSocket for this tab (server/eventsSocket.ts). A browser keeps at most six
// HTTP/1.1 connections open to one address, across all its tabs: what's under way, the runs, the loops, each folder's
// changes and each chat being followed held one each, and once six were open, opening a chat waited for ever. A
// WebSocket isn't one of those six, and carries them all.
//
// stream(url, handlers): each event's data as it comes (an SSE message's data, or a line of an NDJSON answer), then its
// end, once: { status, error } when the server said no, { broken } when the socket went (the server started again).
// Nothing reconnects a stream by itself: whoever reads it asks again. The socket is opened when a stream is asked for,
// and again after it went, a little later each time it couldn't. Where it can't be opened at all (something in
// between doesn't pass WebSockets on), usable() says so, and the streams are read the old way.

export interface StreamEnd {
  status?: number;
  error?: string;
  broken?: boolean;
}
interface Handlers {
  data(d: string): void;
  end(why: StreamEnd): void;
}

let ws: WebSocket | null = null,
  open = false,
  everOpen = false,
  fails = 0,
  nextTry = 0,
  timer = 0,
  nextId = 1;
const subs = new Map<number, { url: string; h: Handlers }>();

/** Whether streams go over the socket: yes, unless it never could be opened (three times). */
/** (Only on a page: run outside one, as in a test, there is no address to open it to.) */
export const usable = () =>
  typeof WebSocket !== "undefined" && typeof location !== "undefined" && (everOpen || fails < 3);

function say(m: unknown) {
  if (ws && open) ws.send(JSON.stringify(m));
}

function connect() {
  timer = 0;
  if (ws || !subs.size) return;
  const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/events/ws`);
  ws = s;
  s.onopen = () => {
    if (ws !== s) return;
    open = true;
    everOpen = true;
    fails = 0;
    for (const [id, x] of subs) say({ t: "sub", id, url: x.url });
  };
  s.onmessage = (e) => {
    let m: { t?: string; id?: number; data?: string; status?: number; error?: string };
    try {
      m = JSON.parse(String(e.data));
    } catch {
      return;
    }
    const x = subs.get(Number(m.id));
    if (!x) return;
    if (m.t === "data" && typeof m.data === "string") x.h.data(m.data);
    else if (m.t === "end") {
      subs.delete(Number(m.id));
      x.h.end(m.status ? { status: m.status, error: m.error || "" } : {});
    }
  };
  s.onclose = () => {
    if (ws !== s) return;
    if (!open) fails++;
    ws = null;
    open = false;
    // (Tried again soon after it was there; a little later each time it couldn't be opened.)
    nextTry = Date.now() + (fails ? Math.min(15_000, 500 * 2 ** fails) : 1000);
    const all = [...subs.values()];
    subs.clear();
    for (const x of all) x.h.end({ broken: true });
  };
}

/** One stream; the function returned stops it (its end isn't told then). */
export function stream(url: string, h: Handlers): () => void {
  const id = nextId++;
  subs.set(id, { url, h });
  if (open) say({ t: "sub", id, url });
  else if (!ws && !timer) timer = window.setTimeout(connect, Math.max(0, nextTry - Date.now()));
  return () => {
    if (subs.delete(id)) say({ t: "unsub", id });
  };
}

/** A stream of NDJSON lines read to its end: each line as it comes. Resolves when it ended (true) or broke off (false,
 *  the socket went); rejects with the server's error, or an AbortError when `signal` stops it. Where the socket can't
 *  be used, it's read with fetch. */
export function readLines(url: string, onLine: (line: string) => void, signal: AbortSignal): Promise<boolean> {
  if (!usable()) return fetchLines(url, onLine, signal);
  return new Promise<boolean>((resolve, reject) => {
    let heard = false;
    const stop = stream(url, {
      data: (d) => {
        heard = true;
        onLine(d);
      },
      end: (why) => {
        signal.removeEventListener("abort", aborted);
        if (why.status) reject(new Error(why.error || `${why.status}`));
        // (The socket couldn't be opened at all: read the old way instead.)
        else if (why.broken && !heard && !usable()) fetchLines(url, onLine, signal).then(resolve, reject);
        else resolve(!why.broken);
      },
    });
    const aborted = () => {
      stop();
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal.aborted) aborted();
    else signal.addEventListener("abort", aborted, { once: true });
  });
}

async function fetchLines(url: string, onLine: (line: string) => void, signal: AbortSignal): Promise<boolean> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body)
    throw new Error((await res.json().catch(() => null))?.error || `${res.status} ${res.statusText}`);
  const reader = res.body.getReader(),
    dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onLine(line);
    }
  }
  if (buf.trim()) onLine(buf.trim());
  return true;
}
