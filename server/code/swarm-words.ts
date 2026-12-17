// The person's words asking for a message's work to be split among helpers. The harness tells the model so with the
// message (code/harness.ts, SWARM); Sharpen writes that every worker's brief repeats the shared rules (sharpen.ts).
/** The person's words asking for a message's work to be split among helpers: "swarm it", "zerg it", "split it into
 *  helpers/agents", "use helpers", or "swarm"/"zerg" alone at the start or the end (and German: "teil es auf", "mit
 *  Helfern"); never the word in passing ("a swarm of bees"). The model is then told so with the message
 *  itself (SWARM), right where it reads the request, not in the instructions before the conversation (they'd change
 *  for one message, and a model on this computer would have to read them all again). */
const SWARM_WORDS =
  /\b(swarm|zerg)\s+(it|this|that|mode|rush)\b|^\W*(swarm|zerg)\b|\b(swarm|zerg)\W*$|\bsplit\s+(it|this|that|the\s+work)(\s+up)?\s+(into|among|between|across)\s+(several\s+)?(helpers|agents|sub-?agents)\b|\buse\s+(helpers|sub-?agents|several\s+agents)\b|\bteil\s+es\s+auf\b|\bmit\s+helfern\b/i;
export const asksSwarm = (text: string) => SWARM_WORDS.test(text);
