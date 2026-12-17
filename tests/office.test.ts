// A project's office (shared/office.ts, server/office.ts, src/projects/office-art.ts): what's kept of what was sent,
// which room a chat sits in, the rooms read out of a model's answer, and the desks fitting the room at any width.
// Run: npx tsx tests/office.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { officeOf, onBoard, ROOM_COLOURS, ROOM_KINDS, roomFor, seatOf } from "../shared/office";
import { cellFor, pixelLayout, pixelRoom } from "../src/projects/office-pixel";
import { layout, roomSvg, SIZES, sizeFor, unitsFor } from "../src/projects/office-art";

let failed = 0;
const same = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failed++;
    console.log(`WRONG ${name}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  }
};

// ---- What's kept ----
same("nothing sent", officeOf(undefined), { rooms: [] });
same(
  "unknown looks, no name, a double id",
  officeOf({
    rooms: [
      { id: "a", name: " Left  bar ", kind: "castle", colour: "gold", words: ["CSS", "css", 4, ""] },
      { name: "" },
      { id: "a", name: "Mail", kind: "mail", colour: "rose" },
    ],
  }).rooms,
  [
    { id: "a", name: "Left bar", kind: "general", colour: "green", words: ["css"] },
    { id: "r3", name: "Mail", kind: "mail", colour: "rose", words: [] },
  ],
);
same(
  "seats of chats and rooms that are there",
  officeOf({ rooms: [{ id: "a", name: "A" }], seats: { one: "a", two: "gone", three: "a", four: "" } }, [
    "one",
    "two",
    "four",
  ]).seats,
  { one: "a", four: "" },
);
same("too many rooms", officeOf({ rooms: Array.from({ length: 20 }, (_, i) => ({ name: `R${i}` })) }).rooms.length, 8);

// ---- Who sits where ----
const office = officeOf(
  {
    rooms: [
      { id: "ui", name: "Interface", words: ["ui", "left bar", "wallpaper"] },
      { id: "qa", name: "Tests", words: ["test", "flaky"] },
    ],
    seats: { moved: "qa" },
  },
  ["moved"],
);
for (const [title, want] of [
  ["Fix the UI", "ui"],
  ["build the thing", ""],
  ["The left bar jumps", "ui"],
  ["left a bar", ""],
  ["Two flaky tests in the left bar", "qa"],
  ["Wallpapers", "ui"],
  ["", ""],
] as const)
  same(`"${title}"`, roomFor(title, office.rooms), want);
const chats = [
  { id: "moved", title: "the ui" },
  { id: "boss", title: "flaky" },
  { id: "helper", title: "look at this", startedBy: "boss" },
  { id: "loop", title: "x", startedBy: "loop" },
];
const byId = new Map(chats.map((c) => [c.id, c]));
same(
  "seats",
  chats.map((c) => seatOf(c, office, byId)),
  ["qa", "qa", "qa", ""],
);

same(
  "the board: who nobody else started",
  chats.filter(onBoard).map((c) => c.id),
  ["moved", "boss"],
);

// ---- A model's answer (the module reads the data folder as it loads: an empty one) ----
const data = fs.mkdtempSync(path.join(os.tmpdir(), "office-test-"));
process.env.PORTAL_DATA = data;
const { roomsIn } = await import("../server/office");
same(
  "an answer in a fence",
  roomsIn('Here:\n```json\n{"rooms":[{"name":"Trips","kind":"maps","colour":"teal","words":["day"]}]}\n```')?.map(
    (r) => r.name,
  ),
  ["Trips"],
);
const { helpersIn } = await import("../server/runs");
const step = (id: string, o: object) =>
  ({ type: "code", part: { id, kind: "read", tool: "Read", label: id, status: "done", ...o } }) as any;
const agent = (id: string, status: string, note?: string) =>
  step(id, { kind: "agent", tool: "Agent", name: `Look at ${id}`, status, note });
same(
  "helpers as they stand",
  helpersIn([
    agent("a", "running"),
    step("Reading x.ts", { parent: "a" }),
    step("Reading y.ts", { parent: "a", status: "running" }),
    agent("b", "done"),
    agent("c", "error", "Stopped"),
    agent("d", "asking"),
    agent("e", "running"),
    step("Run npm i", { parent: "e", status: "asking" }),
    step("own", {}),
  ]).map(({ since: _, ...h }) => h),
  [
    { id: "a", name: "Look at a", state: "working", doing: "Reading y.ts" },
    { id: "b", name: "Look at b", state: "done" },
    { id: "c", name: "Look at c", state: "error", doing: "Stopped" },
    { id: "e", name: "Look at e", state: "waiting", doing: "Run npm i" },
  ],
);
same(
  "since when stays while the state does",
  helpersIn([agent("a", "running")], [{ id: "a", name: "", state: "working", since: 5 }])[0].since,
  5,
);
same("no rooms needed", roomsIn('{"rooms":[]}'), []);
same("not an answer", roomsIn("I can't do that {sorry}"), null);

// ---- The desks fit: between the walls, not on each other, none missing ----
for (const px of [150, 190, 234, 300, 360, 500])
  for (const size of SIZES)
    for (let n = 0; n <= 30; n++) {
      const W = unitsFor(px),
        { at, s, height } = layout(n, W, size),
        rows = new Map<number, number[]>();
      for (const [x, y] of at) rows.set(y, [...(rows.get(y) || []), x]);
      if (at.length < n) {
        failed++;
        console.log(`WRONG ${n} chats at ${px}px: ${at.length} desks`);
      }
      for (const xs of rows.values()) {
        if (xs[0] - 46 * s < 44 || xs[xs.length - 1] + 46 * s > W - 44) {
          failed++;
          console.log(`WRONG ${n} at ${px}px: a desk in the furniture`);
        }
        for (let i = 1; i < xs.length; i++)
          if (xs[i] - xs[i - 1] < 93 * s) {
            failed++;
            console.log(`WRONG ${n} at ${px}px: desks overlap`);
          }
      }
      if (at[at.length - 1][1] + 103 * s > height - 9) {
        failed++;
        console.log(`WRONG ${n} at ${px}px: a desk below the floor`);
      }
    }
same("big desks when there's height", sizeFor([11], 300, 2000, 8), 1);
same("smaller ones when there's less", sizeFor([11], 300, 420, 8) < 1, true);
same("never tiny when it scrolls anyway", sizeFor([40, 40], 300, 300, 8), 0.62);
for (const px of [150, 234, 300, 500])
  for (let n = 0; n <= 12; n++) {
    const W = Math.floor(px / cellFor(px, 1)),
      at = pixelLayout(n, W, true).at,
      neon = layout(n, unitsFor(px), 1, true).at;
    if (at.length !== Math.max(1, n) || neon.length !== Math.max(1, n) || at.some(([x]) => x < 2 || x + 29 > W - 2)) {
      failed++;
      console.log(`WRONG board of ${n} at ${px}px: ${at.length} and ${neon.length} seats`);
    }
    if (n === 1 && Math.abs(at[0][0] + 14.5 - W / 2) > 1) {
      failed++;
      console.log(`WRONG board of one at ${px}px: not in the middle`);
    }
  }
const board = roomSvg({ name: "Board", kind: "board", colour: "gold" }, [], 300, 1, "b", (w, z) => w.length * z * 0.6);
same("an empty board is drawn whole", /undefined|NaN/.test(board), false);
for (const px of [150, 190, 234, 300, 360, 500])
  for (const ratio of [1, 1.25, 2])
    for (let n = 0; n <= 30; n++) {
      const W = Math.floor(px / cellFor(px, ratio)),
        { at, height } = pixelLayout(n, W);
      if (at.length < n || at.some(([x, y]) => x < 2 || x + 29 > W - 2 || y + 36 > height - 2)) {
        failed++;
        console.log(`WRONG pixel art, ${n} at ${px}px (${ratio}): ${JSON.stringify(at)} in ${W} x ${height}`);
      }
    }
for (const kind of [...ROOM_KINDS, "board"] as const)
  for (const name of ["Größe", "<b>日本", "A very long name for a room"]) {
    const svg = pixelRoom(
      { name, kind, colour: "gold" },
      (["working", "waiting", "error", "done", "idle"] as const).map((state) => ({
        id: `"<${state}`,
        state,
        label: "<script>",
      })),
      117,
      2,
    );
    if (/undefined|NaN|<script|<b>/.test(svg)) {
      failed++;
      console.log(`WRONG pixel ${kind} ${name}: ${/.{30}(undefined|NaN|<script|<b>).{10}/.exec(svg)?.[0]}`);
    }
  }
// ---- Every look is drawn, and a title can't put markup in the page ----
for (const kind of ROOM_KINDS)
  for (const colour of ROOM_COLOURS) {
    const svg = roomSvg(
      { name: '<b>"x"', kind, colour },
      [{ id: 'a"b', state: "working", label: "<script>" }],
      389,
      1,
      "t",
      (w, z) => w.length * z * 0.6,
    );
    if (/undefined|NaN|<script|<b>/.test(svg)) {
      failed++;
      console.log(`WRONG ${kind} ${colour}: ${/.{30}(undefined|NaN|<script|<b>).{10}/.exec(svg)?.[0]}`);
    }
  }

fs.rmSync(data, { recursive: true, force: true });
console.log(failed ? `${failed} wrong` : "office: all right");
process.exit(failed ? 1 : 0);
