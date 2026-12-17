// One reply being said (Pace): its pieces, how many of them show whole, and the line the voice is saying now.
import type { Seg } from "./pieces";
import type { Timing } from "./said";
import { paces, ping, st } from "./store";

interface Line {
  first: number;
  last: number;
  text: string;
  t: Timing;
}

/** One reply being said: its pieces, how many show whole, and the line being said. */
export class Pace {
  segs: Seg[] = [];
  /** The pieces before this one show whole. */
  full = 0;
  line: Line | null = null;
  /** Everything shows (stopped, cut off, left, or a new reply). */
  over = false;
  v = 0;
  key = "";
  /** Pieces that came whole (`at`: how many there were before them). */
  add(at: number, segs: Seg[]) {
    if (this.over) return;
    this.segs = [...this.segs.slice(0, at), ...segs];
    this.settle();
  }
  /** A line's sound starts: it covers pieces `first` to `last`. */
  begin(first: number, last: number, text: string, t: Timing) {
    if (this.over) return;
    this.full = Math.max(this.full, first);
    this.line = { first, last, text, t };
    st.said = { text, t };
    this.touch();
  }
  /** A line is over (said, or skipped): its pieces show whole, and what follows that says nothing. */
  end(last: number) {
    if (this.over) return;
    this.full = Math.max(this.full, last + 1);
    if (this.line && this.line.last <= last) {
      if (st.said?.text === this.line.text) st.said = { text: this.line.text, t: null };
      this.line = null;
    }
    this.settle();
  }
  /** Everything shows from now on. */
  reveal() {
    if (this.over) return;
    this.over = true;
    this.line = null;
    if (st.live === this) {
      st.said = null;
      st.live = null;
    }
    this.touch();
    if (paces.get(this.key) === this) paces.delete(this.key);
  }
  /** It's the one drawn for this key (a chat's answer, ChatView), and the one the island shows. */
  attach(key: string) {
    if (this.over || paces.get(key) === this) return;
    if (this.key && paces.get(this.key) === this) paces.delete(this.key);
    this.key = key;
    paces.set(key, this);
    if (st.live !== this) {
      st.live = this;
      st.said = { text: "", t: null };
    }
    this.touch();
  }
  private settle() {
    if (!this.line) while (this.full < this.segs.length && !this.segs[this.full].say) this.full++;
    this.touch();
  }
  private touch() {
    this.v++;
    ping();
  }
}
