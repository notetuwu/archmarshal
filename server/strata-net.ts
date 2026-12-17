// Strata downloads its models itself (its setup.py, over up to 16 connections at once), and has no setting for how fast.
// So its downloads go through a small proxy of this server's, on this computer only, which paces them: Strata is
// started with HTTPS_PROXY pointing here (its downloader is urllib, which follows that, its own docs say so), and every
// tunnel's bytes towards Strata share one budget, the limit in Settings → Local models → Strata. The limit is read
// for every piece that passes, so a change applies to the download under way. With no limit the bytes just pass, and
// are counted: how fast the download really goes, second by second.
//
// Only CONNECT (an HTTPS tunnel: the TLS stays between Strata and the server, nothing here reads it) to port 443, and
// only from this computer. Not used when the person set a proxy of their own (HTTPS_PROXY): theirs stays in charge.
// The port is kept in the data folder and taken again when this server starts again (while developing, after an
// update): Strata's download, which goes on meanwhile, retries its connections for minutes and finds it there.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DATA, readSettings } from "./store";

const PORT_FILE = path.join(DATA, "strata-proxy-port");
/** Bytes in the last seconds, for the speed: [second, bytes] (kept on globalThis like the proxy itself). */
interface Net {
  server: net.Server | null;
  port: number;
  starting: Promise<number> | null;
  seconds: [number, number][];
  next: number;
  sockets: Set<net.Socket>;
}
const me: Net = ((globalThis as any).__strataNet ||= {
  server: null,
  port: 0,
  starting: null,
  seconds: [],
  next: 0,
  sockets: new Set(),
});

/** The limit in bytes a second (0: none). */
export const limitBytes = () => Math.max(0, readSettings().ai.strataRate || 0) * 1e6;
/** The person's own proxy, which Strata then uses as it always did. */
export const ownProxy = () =>
  !!(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.ALL_PROXY || process.env.all_proxy);

function count(n: number) {
  const sec = Math.floor(Date.now() / 1000),
    last = me.seconds[me.seconds.length - 1];
  if (last && last[0] === sec) last[1] += n;
  else me.seconds.push([sec, n]);
  while (me.seconds.length && me.seconds[0][0] < sec - 30) me.seconds.shift();
}
/** How fast bytes came through in the last few seconds (bytes a second), and whether any came at all in the last 30. */
export function proxyRate(): { rate: number; active: boolean } {
  const sec = Math.floor(Date.now() / 1000),
    span = 8;
  // (The second under way is left out: it has only begun.)
  const sum = me.seconds.filter(([s]) => s < sec && s >= sec - span).reduce((a, [, b]) => a + b, 0);
  return { rate: sum / span, active: me.seconds.some(([s]) => s >= sec - 30) };
}

/** A piece came from the server: how long its tunnel waits before reading on, for all tunnels together to stay under
 *  the limit. One clock for all: each piece takes its share of time after the ones before it. Up to a quarter second
 *  may be borrowed, so a burst isn't cut into slivers. */
function delayFor(bytes: number): number {
  const limit = limitBytes(),
    now = Date.now();
  if (!limit) {
    me.next = 0;
    return 0;
  }
  me.next = Math.max(me.next, now - 250) + (bytes / limit) * 1000;
  return Math.max(0, me.next - now);
}

function tunnel(client: net.Socket, head: Buffer) {
  const text = head.toString("latin1"),
    m = /^CONNECT ([A-Za-z0-9.\-]{1,253}):(\d{1,5}) HTTP\/1\.[01]\r\n/.exec(text);
  if (!m || m[2] !== "443") {
    client.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    return;
  }
  client.setTimeout(0);
  const rest = head.subarray(text.indexOf("\r\n\r\n") + 4);
  const server = net.connect(443, m[1]);
  me.sockets.add(server);
  const close = () => {
    client.destroy();
    server.destroy();
    me.sockets.delete(server);
  };
  server.on("error", () => {
    if (!client.writableEnded) client.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n");
    close();
  });
  client.on("error", close);
  server.on("close", close);
  client.on("close", close);
  server.on("connect", () => {
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (rest.length) server.write(rest);
    client.pipe(server);
    // Towards Strata: counted, paced, and held while Strata reads slower than it comes.
    let blocks = 0;
    const block = () => {
      if (blocks++ === 0) server.pause();
    };
    const unblock = () => {
      if (--blocks === 0 && !server.destroyed) server.resume();
    };
    server.on("data", (chunk: Buffer) => {
      count(chunk.length);
      if (!client.write(chunk)) {
        block();
        client.once("drain", unblock);
      }
      const wait = delayFor(chunk.length);
      if (wait >= 5) {
        block();
        setTimeout(unblock, wait).unref();
      }
    });
  });
}

/** Starts the proxy (once) and answers its address; "" when it can't be started or the person has a proxy of their own. */
export async function strataProxy(): Promise<string> {
  if (ownProxy()) return "";
  if (me.server?.listening) return `http://127.0.0.1:${me.port}`;
  me.starting ||= (async () => {
    let want = 0;
    try {
      want = Number(fs.readFileSync(PORT_FILE, "utf8").trim()) || 0;
    } catch {
      /* the first time */
    }
    const server = net.createServer((client) => {
      // (Only this computer: it listens on 127.0.0.1 alone, and says so again here.)
      if (!/^(::ffff:)?127\.0\.0\.1$|^::1$/.test(client.remoteAddress || "")) {
        client.destroy();
        return;
      }
      let head = Buffer.alloc(0);
      const read = (c: Buffer) => {
        head = Buffer.concat([head, c]);
        if (head.includes("\r\n\r\n")) {
          client.off("data", read);
          client.pause();
          tunnel(client, head);
        } else if (head.length > 8192) client.destroy();
      };
      client.on("data", read);
      client.on("error", () => {});
      client.setTimeout(30_000, () => {
        if (!head.includes("\r\n\r\n")) client.destroy();
      });
    });
    const listen = (port: number) =>
      new Promise<number>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
          server.off("error", reject);
          resolve((server.address() as net.AddressInfo).port);
        });
      });
    let port = 0;
    try {
      port = await listen(want);
    } catch {
      port = await listen(0).catch(() => 0);
    }
    if (!port) return 0;
    server.unref();
    me.server = server;
    me.port = port;
    try {
      fs.mkdirSync(DATA, { recursive: true });
      fs.writeFileSync(PORT_FILE, String(port));
    } catch {
      /* another port next time */
    }
    return port;
  })().finally(() => {
    me.starting = null;
  });
  const port = await me.starting;
  return port ? `http://127.0.0.1:${port}` : "";
}
