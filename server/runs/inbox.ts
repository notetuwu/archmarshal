// What the person sent while a turn works, until the model has it (Inbox), shared by runs and the harness.
import type { Queued } from "../../shared/projects";

/** What the person sent while a turn works, until the model has it. A turn that can be handed messages as they come
 *  (the harness, which reads them at its next break between two steps) says so with `open`; any other takes them
 *  with `next` when it gets to a break of its own. */
export class Inbox {
  queue: Queued[] = [];
  /** Those the harness has been given and hasn't read yet. */
  private handed = new Set<string>();
  private hand?: (q: Queued) => boolean;
  private back?: (id: string) => Promise<boolean>;
  /** Stops what the model is at, so that it goes on with what waits (only a turn that can: the harness). */
  interrupt?: () => void;
  changed = () => {};
  add(q: Queued) {
    this.queue.push(q);
    if (this.hand?.(q)) this.handed.add(q.id);
    this.changed();
  }
  /** The first one waiting, taken (for a turn that asks for them itself). */
  next(): Queued | undefined {
    const q = this.queue.find((x) => !this.handed.has(x.id));
    if (q) this.taken(q.id);
    return q;
  }
  /** The model has it. */
  taken(id: string) {
    this.queue = this.queue.filter((q) => q.id !== id);
    this.handed.delete(id);
    this.changed();
  }
  /** The harness is up: it's given what waits, and what comes. */
  open(hand: (q: Queued) => boolean, back: (id: string) => Promise<boolean>, interrupt: () => void) {
    this.hand = hand;
    this.back = back;
    this.interrupt = interrupt;
    for (const q of this.queue) if (!this.handed.has(q.id) && hand(q)) this.handed.add(q.id);
  }
  /** The harness is through: what it didn't read waits for the next turn. */
  close() {
    this.hand = this.back = this.interrupt = undefined;
    this.handed.clear();
  }
  /** Takes one back (false: the model has it already, or is just taking it). */
  async remove(id: string): Promise<boolean> {
    if (!this.queue.some((q) => q.id === id)) return false;
    if (this.handed.has(id) && !(await this.back?.(id))) return false;
    if (!this.queue.some((q) => q.id === id)) return false;
    this.handed.delete(id);
    this.queue = this.queue.filter((q) => q.id !== id);
    this.changed();
    return true;
  }
  /** Changes one that still waits; null: too late. */
  async edit(id: string, text: string): Promise<Queued | null> {
    const q = this.queue.find((x) => x.id === id);
    if (!q) return null;
    if (this.handed.has(id)) {
      if (!(await this.back?.(id)) || !this.queue.includes(q)) return null;
      this.handed.delete(id);
    }
    q.text = text;
    if (this.hand?.(q)) this.handed.add(id);
    this.changed();
    return q;
  }
}
