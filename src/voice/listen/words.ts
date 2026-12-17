// When what's said is over (endAfter: how long a quiet spell ends it, by what was heard so far), and text that is no
// words at all (noWords).
import { GOES_ON } from "../../../shared/voicetext";

/** How long a quiet spell ends what's said, by what was heard so far (ms). `patience` stretches it (the person's
 *  choice: 1 is Normal). Someone who has been describing something at length stops to think between sentences, so a
 *  long one is given longer. */
export function endAfter(text: string, patience = 1): number {
  return Math.round(endBase(text) * patience);
}
function endBase(text: string): number {
  const t = text.trim();
  if (!t) return 1200;
  const words = t.split(/\s+/),
    last = words[words.length - 1].toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  // (After a word that means more is coming, GOES_ON: "I think we should", "I was thinking about". The model puts a full
  // stop after it all the same, so that isn't taken for the end; a question mark is.)
  if (/(,|;|:|…|\.\.\.|-)$/.test(t) || (GOES_ON.has(last) && !/[?!]["')\]]*$/.test(t))) return 2500;
  if (/[.!?]["')\]]*$/.test(t)) return words.length <= 2 ? 1000 : words.length >= 25 ? 1400 : 950;
  return words.length <= 3 ? 1500 : 1400;
}
/** Text that is no words at all, or only a sound ("Hm.", "Uh"). */
export const noWords = (t: string) =>
  !/\p{L}{2,}/u.test(t) || /^\s*(h+m+|m+h+m+|u+h+m*|u+m+|ä+h+m*|e+h+|a+h+|o+h+)[.!?,…\s]*$/iu.test(t);
