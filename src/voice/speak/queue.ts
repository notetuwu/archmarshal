// Queuing what to say: plain text cut into sentences (speak), or lines as they are, each told when its sound starts and
// ends (speakLines).
import { languageOf, type Lang } from "../../../shared/sayable";
import { clearSpeechError } from "./errors";
import { ahead, pump } from "./play";
import { firstCut, sentences } from "./sentences";
import { q, waiting, type LineToSay } from "./state";
import { stopSpeaking } from "./stop";

/** Queues plain text (no Markdown) to be spoken sentence by sentence; resolves when it has been said, or was stopped.
 *  `interrupt` drops what's queued and being said first. */
export function speak(
  text: string,
  opts: { voice?: string; rate?: number; interrupt?: boolean; lang?: Lang } = {},
): Promise<void> {
  const said = sentences(text);
  // (Nothing is playing: the first sound waits for the whole first sentence to be made, about a tenth of its length
  // with Kokoro. A long one is said in two, cut where it pauses anyway, so the voice starts sooner.)
  if (said.length && (opts.interrupt || (!q.speaking && !q.lines.length))) said.splice(0, 1, ...firstCut(said[0]));
  return speakLines(
    said.map((s) => ({ text: s })),
    opts,
  );
}

/** Queues lines as they are (no cutting into sentences), each said as one sound; `begin` and `end` are told when its
 *  sound starts and when it's over. Resolves when the last has been said, or was stopped. `lang`: the language of the
 *  text they come from (else guessed from all of them together, and what was said before): the server says a line
 *  in it when the line alone has too few words to tell. */
export function speakLines(
  items: LineToSay[],
  opts: { voice?: string; rate?: number; interrupt?: boolean; lang?: Lang } = {},
): Promise<void> {
  if (opts.interrupt) stopSpeaking();
  // (A sound can only start after the person did something on the page; the context is made now when it can be.)
  try {
    q.ctx ||= new AudioContext();
    if (q.ctx.state === "suspended" && !q.paused) void q.ctx.resume().catch(() => {});
  } catch {
    /* none */
  }
  const said = items.filter((x) => x.text.trim());
  if (!said.length) return Promise.resolve();
  clearSpeechError();
  const lang = (q.lastLang = opts.lang || languageOf(said.map((s) => s.text).join(" "), q.lastLang));
  return new Promise<void>((resolve) => {
    const done = () => {
      waiting.delete(done);
      resolve();
    };
    waiting.add(done);
    said.forEach((s, i) =>
      q.lines.push({ ...s, voice: opts.voice, rate: opts.rate, lang, last: i === said.length - 1 ? done : undefined }),
    );
    // (While a sentence plays, the ones just queued are made already.)
    if (q.pumping) ahead();
    void pump();
  });
}
