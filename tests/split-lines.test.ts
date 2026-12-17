// The harness's output cut into lines (server/code/harness/split-lines.ts): whole lines handed on as they come, however
// the chunks fall, the unfinished rest kept for the next chunk.
// Run: npx tsx --test tests/split-lines.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitLines } from "../server/code/harness/split-lines";

/** Feeds `chunks` one by one: the lines handed on, and what's left. */
function feed(chunks: string[]): { lines: string[]; rest: string } {
  const lines: string[] = [];
  let rest = "";
  for (const c of chunks) rest = splitLines(rest, c, (l) => lines.push(l));
  return { lines, rest };
}

describe("cutting output into lines", () => {
  it("hands on each whole line of a chunk, keeping the unfinished one", () => {
    assert.deepEqual(feed(['{"a":1}\n{"b":2}\n{"c"']), { lines: ['{"a":1}', '{"b":2}'], rest: '{"c"' });
  });

  it("joins a line that comes in many chunks", () => {
    assert.deepEqual(feed(["ab", "cd", "e\nf", "g", "\n"]), { lines: ["abcde", "fg"], rest: "" });
  });

  it("keeps empty lines and a chunk without any", () => {
    assert.deepEqual(feed(["\n\nx\n", "", "y"]), { lines: ["", "", "x"], rest: "y" });
  });

  it("gives the same lines however the text is cut", () => {
    const text = Array.from({ length: 200 }, (_, i) => `line ${i} ${"é".repeat(i % 7)}`).join("\n") + "\ntail";
    for (const size of [1, 3, 17, 4096]) {
      const chunks = [];
      for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
      const got = feed(chunks);
      assert.deepEqual(got.lines, text.split("\n").slice(0, -1));
      assert.equal(got.rest, "tail");
    }
  });

  it("takes a long line in many chunks without searching it again each time", () => {
    const piece = "y".repeat(65536);
    const t = performance.now();
    const got = feed([...Array.from({ length: 300 }, () => piece), "\n"]);
    assert.equal(got.lines[0].length, 300 * 65536);
    assert.ok(performance.now() - t < 200, "a 20 MB line takes well under a fifth of a second");
  });
});
