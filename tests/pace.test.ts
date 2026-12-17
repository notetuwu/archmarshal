// Conversation mode draws a reply as the voice says it (src/voice/pace.ts): the pieces a reply is said in, and what is
// drawn at each moment.
// Run: npx tsx tests/pace.test.ts
import { cutAt, drawn, mdPieces, Pace, segsOf } from "../src/voice/pace";
import { speakable } from "../src/voice/speak";
import type { Part } from "../shared/types";

let failed = 0;
const same = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failed++;
    console.log(`WRONG ${name}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  }
};
const slices = (t: string, whole = true) => mdPieces(t, whole).map((p) => t.slice(p.from, p.to));

// Pieces: sentences, blocks, a code block whole, a table whole; together they are the text.
const md =
  "Sure, here it is. It has two parts.\n\n```js\nconst a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- First item. Still first.\n- Second item\n\n## A heading\nThe end.";
same("pieces", slices(md), [
  "Sure, here it is. ",
  "It has two parts.\n\n",
  "```js\nconst a = 1;\n```\n\n",
  "| a | b |\n|---|---|\n| 1 | 2 |\n\n",
  "- First item. ",
  "Still first.\n",
  "- Second item\n\n",
  "## A heading\n",
  "The end.",
]);
same("pieces cover the text", slices(md).join(""), md);
same("being written: the last piece waits", slices("One sentence here. And another one", false), [
  "One sentence here. ",
]);
same("not cut after e.g.", slices("Take e.g. the first. Then go."), ["Take e.g. the first. ", "Then go."]);
same("an open code block isn't whole", slices("Look:\n```py\nx = 1", false), ["Look:\n"]);
same(
  "code and tables show at once",
  mdPieces(md, true).map((p) => p.atOnce),
  [false, false, true, true, false, false, false, false, false],
);

// Segments of a reply: a tool with its own line, a thinking part, and the text being written.
const parts: Part[] = [
  { type: "thinking", text: "hm" } as Part,
  { type: "text", text: "I'll open Finance. " } as Part,
  { type: "tool", id: "t1", app: "own", name: "go_to", label: "Going to a place", status: "done" } as Part,
  {
    type: "tool",
    id: "t2",
    app: "own",
    name: "go_to",
    label: "Going to a place",
    status: "running",
    say: "Opening Mail.",
  } as Part,
  { type: "text", text: "Done. Here is **your** list of things and more" } as Part,
];
const segs = segsOf(parts, false, speakable);
same(
  "segments",
  segs.map((s) => [s.part, s.say]),
  [
    [0, ""],
    [1, "I'll open Finance."],
    [2, ""],
    [3, "Opening Mail."],
    [4, "Done."],
  ],
);
same(
  "short last sentence waits for more",
  segsOf(parts, true, speakable)
    .slice(4)
    .map((s) => s.say),
  ["Done.", "Here is your list of things and more."],
);

// Drawing: nothing said yet shows only the silent thinking; then the first line word by word; then on.
let t = 0;
const clock = () => t;
const pace = new Pace();
pace.attach("test:1");
pace.add(0, segs);
same(
  "before the voice: only the thinking",
  drawn(parts, pace).map((p) => p.type),
  ["thinking"],
);
pace.begin(1, 1, "I'll open Finance.", { start: 0, dur: 2, clock });
t = 0.6;
same("half way: some words", (drawn(parts, pace)[1] as { text: string }).text, "I'll open");
t = 2;
same("its end: the sentence", (drawn(parts, pace)[1] as { text: string }).text, "I'll open Finance. ");
pace.end(1);
same(
  "over: the silent tool shows, not the next one",
  drawn(parts, pace).map((p) => p.type),
  ["thinking", "text", "tool"],
);
pace.begin(3, 3, "Opening Mail.", { start: 2, dur: 1, clock });
same("the tool with its line shows as it's said", drawn(parts, pace).length, 4);
pace.reveal();
same("stopped: everything", drawn(parts, pace).length, 5);

// Cutting Markdown between words: marks closed, never inside a link.
const s = "Here is **bold text** and [a link](http://x.y/z) end.";
same(
  "cut closes bold",
  (() => {
    const c = cutAt(s, 0, 12);
    return s.slice(0, c.at) + c.close;
  })(),
  "Here is **bold**",
);
same(
  "cut never inside a link",
  (() => {
    const c = cutAt(s, 0, 30);
    return s.slice(0, c.at) + c.close;
  })(),
  "Here is **bold text** and [a link](http://x.y/z)",
);
same(
  "the first word at the start",
  (() => {
    const c = cutAt(s, 0, 0);
    return s.slice(0, c.at);
  })(),
  "Here",
);

console.log(failed ? `${failed} wrong` : "All right.");
process.exit(failed ? 1 : 0);
