// Pictures made small for Drive (thumb.ts), in a locked process of their own (server/locked.ts, pictures-child.ts): it gets
// a picture's bytes and gives back a JPEG, and can read and write nothing of this computer. One for the owner and one for
// guests, so that nothing a guest uploads and looks at holds up the owner's own pictures. Started when a picture is first
// asked for, ended after a minute with nothing to do.
//
// A picture that takes the process down, or takes too long, takes only itself: those that were being made beside it are
// made again, each alone, so the one at fault fails by itself.
import path from "node:path";
import type { ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { endLocked, startLocked } from "../locked";
import type { Job } from "./pictures-child";

/** A picture of more pixels than this isn't drawn: it's unpacked whole in memory. A phone's largest photos fit. */
export const PIXELS_MAX = 120_000_000;
export type Whose = "owner" | "guests";
type Wish = Omit<Job, "id" | "pixels" | "seconds">;
interface Waiting {
  wish: Wish;
  alone: boolean;
  done: (jpeg: Buffer) => void;
  fail: (e: Error) => void;
  late?: NodeJS.Timeout;
}

const AT_ONCE = 4,
  IDLE = 60_000;
/** How long one picture may take. HEIC is slow. */
const SECONDS = 20,
  HEIC_MS = 120_000;

/** Where the packages that read pictures lie: all it may read, besides its own code. */
function packages(): string[] {
  const at = createRequire(import.meta.url).resolve("sharp"),
    i = at.lastIndexOf(`${path.sep}node_modules${path.sep}`);
  return [at.slice(0, i + `${path.sep}node_modules`.length)];
}

class Pictures {
  private child: Promise<ChildProcess> | null = null;
  pid = 0;
  private line: Waiting[] = [];
  private on = new Map<number, Waiting>();
  private seq = 0;
  private idle?: NodeJS.Timeout;

  make(wish: Wish): Promise<Buffer> {
    return new Promise((done, fail) => {
      this.line.push({ wish, alone: false, done, fail });
      this.next();
    });
  }
  private next() {
    clearTimeout(this.idle);
    while (this.line.length && this.on.size < AT_ONCE) {
      // (One that's made again goes alone.)
      if (this.on.size && (this.line[0].alone || [...this.on.values()].some((w) => w.alone))) return;
      const w = this.line.shift()!,
        id = ++this.seq;
      this.on.set(id, w);
      void this.hand(id, w);
    }
    if (!this.on.size) {
      this.idle = setTimeout(() => void this.stop(), IDLE);
      this.idle.unref();
    }
  }
  private async hand(id: number, w: Waiting) {
    try {
      const child = await (this.child ??= this.start());
      if (this.on.get(id) !== w) return; // (It went down meanwhile: in line again.)
      w.late = setTimeout(() => child.kill(), w.wish.heic ? HEIC_MS : SECONDS * 1500);
      child.send({ id, pixels: PIXELS_MAX, seconds: SECONDS, ...w.wish } satisfies Job, (e) => {
        if (e) child.kill();
      });
    } catch (e) {
      this.end(id)?.fail(e as Error);
    }
  }
  /** One is over: out of the list, and the next ones go. */
  private end(id: number): Waiting | undefined {
    const w = this.on.get(id);
    if (!w) return;
    clearTimeout(w.late);
    this.on.delete(id);
    setImmediate(() => this.next());
    return w;
  }
  private async start(): Promise<ChildProcess> {
    const mine = startLocked("pictures", { read: packages(), addons: true, memory: 512 });
    const down = () => {
      this.child = null;
      const was = [...this.on.values()];
      this.on.clear();
      for (const w of was) {
        clearTimeout(w.late);
        if (w.alone || was.length === 1) w.fail(new Error("That picture couldn't be read."));
        else this.line.unshift({ ...w, alone: true });
      }
      this.next();
    };
    let child: ChildProcess;
    try {
      child = await mine;
    } catch (e) {
      this.child = null;
      throw e;
    }
    child.on("message", (m: { id: number; jpeg?: Uint8Array; error?: string }) => {
      const w = this.end(Number(m?.id));
      if (!w) return;
      if (m.jpeg instanceof Uint8Array) w.done(Buffer.from(m.jpeg));
      else w.fail(new Error(String(m.error || "That picture couldn't be read.")));
    });
    this.pid = child.pid || 0;
    child.once("exit", () => {
      this.pid = 0;
      down();
    });
    // (It doesn't keep Archmarshal from ending; a picture being made does, by its own timer.)
    child.unref();
    child.channel?.unref();
    for (const out of [child.stdout, child.stderr]) (out as unknown as { unref(): void } | null)?.unref();
    return child;
  }
  async stop() {
    const c = await this.child?.catch(() => null);
    if (c) await endLocked(c);
  }
}

const all: Record<Whose, Pictures> = { owner: new Pictures(), guests: new Pictures() };
/** A picture's bytes as a JPEG (see pictures-child.ts's Job). Rejects when it can't be read. */
export const drawJpeg = (whose: Whose, wish: Wish): Promise<Buffer> => all[whose].make(wish);
/** Their process ids (tests). */
export const picturePids = () => Object.values(all).flatMap((p) => (p.pid ? [p.pid] : []));
/** Ends both processes (tests; by themselves they end when there's nothing to do, and with Archmarshal). */
export const stopPictures = () => Promise.all(Object.values(all).map((p) => p.stop()));
