// Going back and forward through where the cursor was, as VS Code's Go Back and Go Forward (one order with the
// frame's places: ../backForward.ts). A place is remembered when the cursor leaves it by
// a jump: going to a definition, opening another file (a tab, the tree, Go to a file, a search result, the peek), or a
// move of more than 10 lines (cm/ says so). Typing and small moves aren't jumps. Going back from the newest place
// first remembers where the cursor is now, so Go Forward comes back to it; a jump after going back drops the places
// ahead, as a browser's history does.

export interface Place {
  path: string;
  line: number;
  col: number;
}
const MAX = 60,
  NEAR = 10;
const near = (a: Place, b: Place) => a.path === b.path && Math.abs(a.line - b.line) <= NEAR;

export class NavHistory {
  private list: Place[] = [];
  /** The place the cursor is at among them; `list.length`: somewhere new, not in the list yet. */
  private at = 0;
  /** Until when what happens is the going itself (opening the file, putting the cursor there), not a jump. */
  private going = 0;
  /** A file just came to the front: the cursor's first move there is its arrival, not a jump of its own. */
  private came = { path: "", t: 0 };
  constructor(
    private here: () => Place | null,
    private go: (p: Place) => void,
    /** A place was added to go back to. */
    private added: () => void,
  ) {}

  /** The cursor left `from` by a jump. */
  left(from: Place) {
    if (Date.now() < this.going) return;
    if (this.came.path === from.path && Date.now() - this.came.t < 1500) return;
    this.list.length = Math.min(this.at, this.list.length);
    const last = this.list[this.list.length - 1];
    if (last && near(last, from)) this.list[this.list.length - 1] = from;
    else this.list.push(from);
    const more = !(last && near(last, from));
    if (this.list.length > MAX) this.list.splice(0, this.list.length - MAX);
    this.at = this.list.length;
    if (more) this.added();
  }
  /** Another file came to the front (`from`: where the cursor was in the one before). */
  switched(from: Place | null, to: string) {
    if (from) this.left(from);
    this.came = { path: to, t: Date.now() };
  }
  /** The place was reached: what happens from now on is the person's again. */
  arrived() {
    this.going = Date.now() + 150;
  }
  /** Forgets everything (another folder). */
  clear() {
    this.list = [];
    this.at = 0;
  }

  back(): boolean {
    const here = this.here();
    if (this.at >= this.list.length) {
      const last = this.list[this.list.length - 1];
      if (here) {
        if (last && near(last, here)) this.list[this.list.length - 1] = here;
        else this.list.push(here);
        this.at = this.list.length - 1;
      } else this.at = this.list.length;
    } else if (here) this.list[this.at] = here;
    if (this.at <= 0) return false;
    this.at--;
    this.goTo(this.list[this.at]);
    return true;
  }
  forward(): boolean {
    if (this.at >= this.list.length - 1) return false;
    const here = this.here();
    if (here) this.list[this.at] = here;
    this.at++;
    this.goTo(this.list[this.at]);
    return true;
  }
  private goTo(p: Place) {
    this.going = Date.now() + 5000;
    this.go(p);
  }
}
