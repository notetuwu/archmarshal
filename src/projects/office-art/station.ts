// One desk with its employee seen from behind, as SVG text: the desk, the screen, the chair and the person.
import type { Kind, Seat, Shades } from "./types";
import { each, moves, p, r, soft } from "./svg";
import { DONE_SCREEN, ERROR_SCREEN, SCREEN, WAIT_SCREEN } from "./screens";
import { looks } from "./colours";

// ---- One desk: 0,0 is the middle of the monitor's top edge; 92 wide, 103 high ----
export function station(kind: Kind, d: Shades, seat: Seat | undefined, ids: string): string {
  const st = seat?.state,
    here = st === "working" || st === "waiting" || st === "error",
    lit = here || st === "done";
  const screen = st === "error" ? "#7d2532" : st === "waiting" ? "#6b4f22" : st === "done" ? "#163a2e" : d.screen;
  const glow = st === "error" ? "#ff6b6b" : st === "waiting" ? "#ffc14d" : d.accent;
  let s = "";
  // (the light it throws, and its shadow on the rug)
  if (here) s += soft(`<ellipse cx="0" cy="38" rx="64" ry="52" fill="url(#${ids}-${st})"/>`);
  s += soft(`<ellipse cx="0" cy="86" rx="40" ry="16" fill="#070b16" opacity=".28"/>`);
  // the desk: legs, the dark under it, the top (the board sits at one long table, drawn with its room)
  const bare = s.length;
  s += r(-39, 70, 7, 12, "#0a0f1d") + r(33, 70, 7, 12, "#0a0f1d") + r(-45, 61, 90, 11, "#0a0f1d");
  s +=
    r(-46, 23, 92, 35, d.desk[0]) +
    r(-46, 23, 92, 3, d.desk[1]) +
    r(-46, 54, 92, 3.5, d.desk[1]) +
    r(-46, 57.5, 92, 4.5, d.desk[2]);
  s += r(-28, 33, 57, 21, "#27354a") + r(-23, 31, 46, 8, "#172235") + r(-11, 35, 22, 2.6, "#4b5b72");
  if (kind === "board")
    s =
      s.slice(0, bare) + r(-28, 33, 57, 21, "#2a1a16") + r(-23, 31, 46, 8, "#1b1114") + r(-11, 35, 22, 2.6, "#8a6a3c");
  // what lies on it (nothing on a desk that's nobody's)
  if (kind === "sound") {
    for (const x of [-44, 27])
      s +=
        r(x, 14, 16, 27, "#141d2f") +
        r(x, 12, 16, 3, "#40506a") +
        soft(
          [21, 32]
            .map(
              (y) =>
                `<circle cx="${x + 8}" cy="${y}" r="4.6" fill="#0a0f1a"/><circle cx="${x + 8}" cy="${y}" r="2.7" fill="none" stroke="#d9a653" stroke-width="1.5"/>`,
            )
            .join(""),
        );
    s +=
      r(-44, 43.5, 27, 10, "#d9f0f4") + each(8, (i) => r(-41.5 + i * 3.1, 43.5, 1, i % 3 === 2 ? 10 : 6.5, "#5c7d90"));
  } else if (seat) {
    s += r(-43, 29.5, 13.5, 17, "#f3d7a2") + r(-41, 33.5, 9, 1.6, "#a98255") + r(-41, 38, 6.5, 1.6, "#a98255");
    s +=
      r(39, 35.5, 3.5, 6, "#f7cf9b") +
      r(31, 33, 9.5, 10, "#ef9a62") +
      r(31, 33, 2, 10, "#f7cf9b") +
      r(32, 33.5, 7.5, 3, "#632a22");
  }
  // keyboard, mouse, monitor
  s +=
    r(-18, 41, 36, 11, "#0f1728") +
    each(3, (i) => r(-15.5, 42.8 + i * 2.8, 31, 1.7, "#58677d")) +
    r(21, 42, 6, 7.5, "#93a1b5");
  s +=
    r(-24.5, -1, 49, 33, "#0b1222") +
    r(-24.5, -1.5, 49, 1.5, "#3b4960") +
    r(-22.5, 1.5, 45, 26, lit ? screen : "#15203a");
  if (lit)
    s +=
      r(-22.5, 1.5, 45, 1, glow, 'opacity=".55"') +
      r(-22.5, 1.5, 1, 26, glow, 'opacity=".35"') +
      (st === "error"
        ? ERROR_SCREEN
        : st === "waiting"
          ? WAIT_SCREEN
          : st === "done"
            ? DONE_SCREEN
            : SCREEN[kind](d.accent));
  else s += p("3,1.5 8,1.5 -10,27.5 -15,27.5", "#24314c") + p("11,1.5 13,1.5 -5,27.5 -7,27.5", "#24314c");
  s += r(-19, 29, 2, 1.6, lit ? glow : "#33415a");
  // the chair's foot
  s +=
    r(-4, 90, 8, 6, "#070c17") +
    r(-18, 94, 36, 4, "#070c17") +
    r(-18, 98, 5, 4.5, "#151c2b") +
    r(13, 98, 5, 4.5, "#151c2b");
  const leather = kind === "board";
  if (leather && !here) {
    s +=
      r(-18, 54, 36, 5, "#1a0f10") +
      r(-21, 58, 42, 33, "#1a0f10") +
      r(-16, 56, 32, 4, "#7d3b36") +
      r(-18, 60, 36, 28, "#63292a") +
      r(-18, 60, 36, 2.4, "#94504a") +
      [-9, 0, 9].map((x) => r(x - 1, 68, 2, 2, "#d9b36a") + r(x - 1, 77, 2, 2, "#d9b36a")).join("");
  } else if (!here || !seat) {
    // nobody in: the chair pushed up to the desk
    s +=
      r(-17, 58, 34, 12, "#2d394c") +
      r(-20, 68, 40, 22, "#0a101d") +
      r(-17, 60, 34, 27, "#2f3c50") +
      r(-14, 67, 28, 2.4, "#53637a") +
      r(-17, 84, 34, 3, "#232e40");
  } else {
    const {
        hair: [hair, shine],
        skin,
        shirt,
        long,
        beat,
      } = looks(seat.id),
      sl = shirt?.[0] || d.sleeve,
      sd = shirt?.[1] || d.sleeveDark;
    // (m: -1 the left arm, 1 the right; drawn as the left one, turned over for the right)
    const arm = (m: -1 | 1, how: "type" | "up" | "head") => {
      const X = (x: number, w: number) => (m < 0 ? x : -x - w);
      const q = (pts: string) =>
        p(
          m < 0
            ? pts
            : pts
                .split(" ")
                .map((a) => {
                  const [x, y] = a.split(",");
                  return `${-Number(x)},${y}`;
                })
                .join(" "),
          sl,
        );
      if (how === "up")
        return (
          r(X(-24, 6), 30, 6, 36, sl) +
          r(X(-24, 6), 22, 6, 9, skin) +
          r(X(-23, 4), 19, 4, 3, skin) +
          q("-18,60 -10,62 -10,70 -24,66")
        );
      if (how === "head")
        return (
          q("-14,60 -26,52 -26,45 -20,45 -12,55") + q("-26,45 -17,33 -12,36 -19,47") + r(X(-16, 7), 31, 7, 6, skin)
        );
      return (
        `<g class="${st === "working" ? (m < 0 ? "of-typeL" : "of-typeR") : ""}">${r(X(-23.5, 5.5), 43, 5.5, 8, skin)}</g>` +
        q("-23.5,50 -18,50 -14,62 -14,68 -17,68 -17,76 -20,76 -20,67 -23.5,67")
      );
    };
    const hands =
      st === "error" ? arm(-1, "head") + arm(1, "head") : arm(-1, "type") + arm(1, st === "waiting" ? "up" : "type");
    // shoulders, then the head from behind with its headphones
    s += p("-17,61 -9,58 9,58 17,61 18,71 -18,71", sd) + (st === "error" ? "" : hands);
    let h =
      r(-10, 30, 20, 4, shine) +
      r(-13, 33, 26, 6, shine) +
      r(-13, 37, 26, 20, hair) +
      r(-10, 56, 20, 4, hair) +
      r(-11, 41, 6, 1.8, shine) +
      r(5, 41, 6, 1.8, shine);
    h += long
      ? r(-11, 58, 22, 10, hair) + r(-7, 67, 14, 2.5, hair)
      : r(-6.5, 59, 13, 8.5, hair) + r(-5.5, 57.2, 11, 2.8, sl);
    h +=
      r(-15.5, 36.6, 31, 3, "#0d1220") +
      r(-16.5, 41, 5.5, 13.5, "#0d1220") +
      r(11, 41, 5.5, 13.5, "#0d1220") +
      r(-17, 43, 4, 9, d.accent) +
      r(13, 43, 4, 9, d.accent);
    s += `<g ${st === "working" ? moves("nod", beat * 0.6) : ""}>${h}</g>` + (st === "error" ? hands : "");
    // the chair's back, in front of them
    s +=
      r(-19.5, 71, 39, 21, "#0a101d") +
      r(-17, 69, 34, 3, "#0a101d") +
      (leather
        ? r(-16, 69, 32, 20, "#63292a") +
          r(-16, 69, 32, 2.4, "#94504a") +
          [-9, 0, 9].map((x) => r(x - 1, 75, 2, 2, "#d9b36a") + r(x - 1, 82, 2, 2, "#d9b36a")).join("")
        : r(-14, 70, 28, 18, "#2c3a4d") +
          r(-14, 69.5, 28, 2.4, d.accent, 'opacity=".75"') +
          r(-7, 76, 14, 2.6, "#0e1524") +
          r(-3, 82.5, 6, 2.2, "#60718a"));
  }
  // who needs the person: a bubble above the desk
  if (st === "waiting" || st === "error") {
    s +=
      `<g class="of-hop">${r(19, -17, 22, 20, "#0a101d") + r(20.5, -19, 19, 24, "#0a101d") + p("22,3 30,3 22,10", "#0a101d") + r(21, -15, 18, 16, glow) + r(22.5, -17, 15, 20, glow)}` +
      (st === "waiting"
        ? r(26, -14, 8, 2.8, "#33200a") +
          r(31.6, -12, 2.8, 5, "#33200a") +
          r(28.6, -8.4, 4, 2.8, "#33200a") +
          r(28.6, -7, 2.8, 3.4, "#33200a") +
          r(28.6, -2.2, 2.8, 2.8, "#33200a")
        : r(28.4, -14, 3.4, 9.4, "#3a0d12") + r(28.4, -2.8, 3.4, 3.2, "#3a0d12")) +
      `</g>`;
  }
  return s;
}
