// How a model is started (the arguments of `strata launch`), and what Strata's --plan says of a context size.
import { readSettings } from "../store";
import { jsonOf, localPort, strata, strataBin, strataContext } from "./cli";
import { customOf, specOf } from "./customs";
import { installedModels } from "./serving";

/** A model is started with a set context and one request at a time. Left to itself Strata takes two requests at once,
 *  and the memory two conversations of 131k tokens need no longer fits a 24 GB card beside the model: measured on an
 *  RTX 4090 with Qwen4 Balanced, 4 GB then spilled into shared system memory and answers came at 0.1 tokens a second.
 *  With one request it fits: 97 tokens a second at 32k and at 131k alike. */
// (Its picture reader on the processor: on the card it takes 1 to 1.4 GB the model needs, and with the computer's own
// windows on the card too, Windows then moves part of the model to main memory and every word waits on the bus. On the
// processor pictures still work, read a little slower. If the model stops reusing what it read (every request reading
// the whole conversation again: "reused 0" in Strata's /metrics), the reader is the first suspect; the start that showed
// that on 2026-12-10 also had STRATA_VRAM_FREE=1 set, and it reused again without it: that setting did it.
// The conversation memory at half the size (--kv q4_0): it grows on the card with the conversation, and a long one
// (48k tokens) pushed the model off the card again; reading it went from about 2,000 tokens a second to 150.)
export const launchArgs = (family: string, model: string) => [
  "launch",
  ...((c) =>
    c && !family
      ? ["--model-path", c.path, "--custom-label", c.label]
      : [...(family ? ["--family", family] : []), "--model", model])(customOf(model)),
  "--context",
  String(strataContext()),
  "--parallel",
  "1",
  "--vision",
  "cpu",
  "--kv",
  "q4_0",
  // (How hard it thinks: Qwen4-35B-A3B's own levels. Other families take the word and leave it be; checked with --plan.)
  "--effort",
  readSettings().ai.strataEffort,
  ...(localPort() && localPort() !== 8080 ? ["--port", String(localPort())] : []),
];

/** What Strata's `--plan` says of starting the model last run (else the first installed) with this context, for the
 *  line under Settings' Context row: its warnings, and nothing else, because that is all it gives. Asked on 2026-12-12
 *  of Strata 0.2.29 at 32k to 1M: no figure for the card, the RAM or the model's parts that leave the card, and no word
 *  on speed; Qwen4's builds leave their memory notes out of the plan on purpose (its check_qwen4 says so), so the only
 *  thing that changes with the size is "more than the model was trained on (256K)" past 256k. The plan reads the
 *  computer's whole memory, not what is free, so a model that is loaded doesn't change it. null: no line (Strata isn't
 *  installed, no model was set up, or it is too old to plan in JSON). Kept per model and size for ten minutes. */
export const ctxPlans = new Map<
  string,
  { at: number; plan: Promise<{ model: string; context: number; warnings: string[] } | null> }
>();
export async function contextPlan(context: number) {
  if (!strataBin()) return null;
  let [family, model] = readSettings().ai.strataModel.split("/");
  if (!model) {
    const first = (await installedModels()).find((m) => !m.problem);
    if (!first) return null;
    ({ family, model } = await specOf(first.id));
  }
  const args = launchArgs(family, model).map((a, i, all) => (all[i - 1] === "--context" ? String(context) : a)),
    key = args.join(" ");
  const kept = ctxPlans.get(key);
  if (kept && Date.now() - kept.at < 10 * 60_000) return kept.plan;
  const plan = strata([...args, "--plan", "--output", "json"], 90_000).then((r) => {
    const d = jsonOf(r.out);
    if (!d?.ok || !d.plan) {
      ctxPlans.delete(key);
      return null;
    }
    return {
      model: String(d.plan.model?.model || model),
      context,
      warnings: (Array.isArray(d.plan.warnings) ? d.plan.warnings : []).map(String).slice(0, 4),
    };
  });
  ctxPlans.set(key, { at: Date.now(), plan });
  return plan;
}
