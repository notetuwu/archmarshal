// The harness's output cut into lines as it comes (turn/pipes.ts, processes.ts's side). Each chunk is scanned once,
// from where the last line ended: re-slicing the whole rest for every line took time that grew with the square of a
// big chunk's size, and a long line coming in many chunks is only joined, not searched again each time.

/** Hands each whole line of `rest` + `chunk` to `each` (without its "\n"); answers what's left of an unfinished one. */
export function splitLines(rest: string, chunk: string, each: (line: string) => void): string {
  let i = chunk.indexOf("\n");
  if (i < 0) return rest + chunk;
  each(rest + chunk.slice(0, i));
  let from = i + 1;
  while ((i = chunk.indexOf("\n", from)) >= 0) {
    each(chunk.slice(from, i));
    from = i + 1;
  }
  return chunk.slice(from);
}
