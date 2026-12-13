// The server's event streams, one connection for all of this browser's tabs. A browser keeps at most six connections
// open to one address, and each tab used to hold one per stream (what's under way, the runs, the loops, a folder's
// changes), so a second tab took the last ones and the first one's requests waited for ever. Now the tab that has the
// stream's lock (Web Locks) holds the connection and passes each event on (BroadcastChannel); the others listen to it.
// When that tab goes, the lock passes to another, which connects and says so; whoever may have missed something is
// told with an error, which each stream's reader already answers by reading its state again.
//
// It's used like an EventSource: onmessage (with `data`), onerror, close(). Where the browser has neither locks nor
// channels, it is one.

export interface Events {
  onmessage: ((m: { data: string }) => void) | null;
  onerror: (() => void) | null;
  close(): void;
}
type Told = { data?: string; err?: true; hello?: true; lead?: true };

interface Line {
  subs: Set<Events>;
  channel: BroadcastChannel;
  es: EventSource | null;
  leader: boolean;
  release: (() => void) | null;
  wait: AbortController;
  retry: number;
  end: number;
  again: () => void;
}
const lines = new Map<string, Line>();
/** A line nobody reads is kept this long: a reader that closes on an error comes back within seconds. */
const LINGER_MS = 12_000;
const AGAIN_MS = 3000;

function lineOf(url: string): Line {
  const had = lines.get(url);
  // (A reader more on a line that's there is told what a new connection is told first, too.)
  if (had) { clearTimeout(had.end); if (had.leader) had.again(); else had.channel.postMessage({ hello: true } satisfies Told); return had; }
  const name = `portal-events:${url}`, born = Date.now();
  const l: Line = { subs: new Set(), channel: new BroadcastChannel(name), es: null, leader: false, release: null, wait: new AbortController(), retry: 0, end: 0, again: () => {} };
  const tell = (m: Told) => { for (const s of [...l.subs]) { if (m.err) s.onerror?.(); else if (typeof m.data === "string") s.onmessage?.({ data: m.data }); } };
  /** The connection, made (again): the one before is closed only once this one is open, so nothing falls between. */
  const connect = () => {
    if (!l.leader) return;
    clearTimeout(l.retry);
    const old = l.es, es = new EventSource(url);
    l.es = es;
    // (With every connection the browser allows in use, the new one would wait for the old one for ever.)
    const give = old ? window.setTimeout(() => old.close(), 2000) : 0;
    es.onopen = () => { clearTimeout(give); old?.close(); };
    es.onmessage = (e) => { const m: Told = { data: String(e.data) }; l.channel.postMessage(m); tell(m); };
    es.onerror = () => {
      es.close();
      if (l.es !== es) return;
      old?.close(); l.es = null;
      l.channel.postMessage({ err: true } satisfies Told); tell({ err: true });
      l.retry = window.setTimeout(connect, AGAIN_MS);
    };
  };
  l.again = connect;
  l.channel.onmessage = (e) => {
    const m = e.data as Told;
    if (!m || typeof m !== "object") return;
    // (A tab that just started reading wants what a new connection is told first.)
    if (m.hello) { if (l.leader) connect(); return; }
    if (l.leader) return;
    tell(m.lead ? { err: true } : m);
  };
  void navigator.locks.request(name, { signal: l.wait.signal }, () => new Promise<void>((done) => {
    l.leader = true; l.release = done;
    // (Taken over from a tab that went: the others, and this one's own readers, may have missed something.)
    if (Date.now() - born > 1500) { l.channel.postMessage({ lead: true } satisfies Told); tell({ err: true }); }
    connect();
  })).catch(() => { /* given up: nobody reads here any more */ });
  l.channel.postMessage({ hello: true } satisfies Told);
  lines.set(url, l);
  return l;
}

function drop(url: string, l: Line) {
  if (l.subs.size || lines.get(url) !== l) return;
  lines.delete(url);
  clearTimeout(l.retry);
  l.wait.abort();
  l.es?.close(); l.es = null;
  l.leader = false;
  l.release?.();
  l.channel.close();
}

/** The stream at `url`, shared with this browser's other tabs. */
export function sharedEvents(url: string): Events {
  const ev: Events = { onmessage: null, onerror: null, close: () => {} };
  if (typeof BroadcastChannel === "undefined" || typeof navigator === "undefined" || !navigator.locks) {
    const es = new EventSource(url);
    es.onmessage = (e) => ev.onmessage?.({ data: String(e.data) });
    es.onerror = () => ev.onerror?.();
    ev.close = () => es.close();
    return ev;
  }
  const l = lineOf(url);
  l.subs.add(ev);
  ev.close = () => {
    if (!l.subs.delete(ev)) return;
    if (!l.subs.size) { clearTimeout(l.end); l.end = window.setTimeout(() => drop(url, l), LINGER_MS); }
  };
  return ev;
}
