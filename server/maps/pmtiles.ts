// Reading single tiles out of a PMTiles file on the web (version 3,
// https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md), by ranges: its header and root directory once, a
// leaf directory when a tile under it is first wanted, then the tile's own bytes. That's how the height map
// (server/maps/terrain.ts) gets the tiles the map shows from Mapterhorn's files, without downloading the 9.9 TB.
import { findEntry, readDirectory, readHeader, tileId, type Entry, type Header } from "./pmtiles-format";
export { findEntry, readDirectory, readHeader, tileId, type Entry, type Header } from "./pmtiles-format";

/** The most asked for at once. */
const RANGE_MAX = 64 << 20;
/** Reads bytes `[from, to)` of a file on the web: exactly those, or an error (`short`: the file may end before `to`). The
 *  files are hundreds of GB, so a server that sends the whole one instead is refused, not read. */
export async function readRange(
  url: string,
  from: number,
  to: number,
  signal: AbortSignal = AbortSignal.timeout(60_000),
  short = false,
): Promise<Uint8Array> {
  const want = to - from,
    host = new URL(url).host;
  if (!(want > 0 && want <= RANGE_MAX)) throw new Error("This PMTiles file is damaged.");
  const r = await fetch(url, {
    headers: { Range: `bytes=${from}-${to - 1}`, "user-agent": "Archmarshal map data" },
    signal,
    redirect: "follow",
  });
  const starts = /^bytes (\d+)-/.exec(r.headers.get("content-range") || "")?.[1];
  if (r.status !== 206 || !r.body || (starts !== undefined && Number(starts) !== from)) {
    await r.body?.cancel().catch(() => {});
    throw new Error(
      r.status === 206 || r.status === 200
        ? `${host} didn't send the part that was asked for.`
        : `${host} answered ${r.status}.`,
    );
  }
  const out = new Uint8Array(want),
    reader = r.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (got + value.length > want) {
      await reader.cancel().catch(() => {});
      throw new Error(`${host} sent more than was asked for.`);
    }
    out.set(value, got);
    got += value.length;
  }
  if (got < want && !short) throw new Error(`${host} broke off.`);
  return out.subarray(0, got);
}

/** One PMTiles file on the web, its directories read as they're needed and kept (leaves: the last few hundred). */
export class RemoteArchive {
  private head: Promise<{ h: Header; root: Entry[] }> | null = null;
  private leaves = new Map<number, Promise<Entry[]>>();
  constructor(readonly url: string) {}

  private start() {
    return (this.head ||= readRange(this.url, 0, 16384, undefined, true)
      .then(async (first) => {
        const h = readHeader(first);
        const rootBytes =
          h.rootOffset + h.rootLength <= first.length
            ? first.subarray(h.rootOffset, h.rootOffset + h.rootLength)
            : await readRange(this.url, h.rootOffset, h.rootOffset + h.rootLength);
        return { h, root: readDirectory(rootBytes, h.internal) };
      })
      .catch((e) => {
        this.head = null;
        throw e;
      }));
  }

  private leaf(h: Header, e: Entry): Promise<Entry[]> {
    const at = h.leafOffset + e.offset;
    let got = this.leaves.get(at);
    if (!got) {
      got = readRange(this.url, at, at + e.length)
        .then((b) => readDirectory(b, h.internal))
        .catch((x) => {
          this.leaves.delete(at);
          throw x;
        });
      this.leaves.set(at, got);
      if (this.leaves.size > 400) this.leaves.delete(this.leaves.keys().next().value!);
    }
    return got;
  }

  /** Where tile z/x/y's bytes are in the file, or null when the file has none. */
  async locate(z: number, x: number, y: number): Promise<{ offset: number; length: number } | null> {
    const { h, root } = await this.start();
    if (z < h.minZoom || z > h.maxZoom) return null;
    const id = tileId(z, x, y);
    let dir = root;
    for (let depth = 0; depth < 4; depth++) {
      const e = findEntry(dir, id);
      if (!e) return null;
      if (e.run > 0) return { offset: h.dataOffset + e.offset, length: e.length };
      dir = await this.leaf(h, e);
    }
    return null;
  }
}
