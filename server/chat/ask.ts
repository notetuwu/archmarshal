// Asking the model one round of a turn, with the trail saying what keeps it: loading on another computer, or Strata busy.
import type { ModelMessage, Part } from "../../shared/types";
import { askModel, type ToolDef } from "../ai";
import { phaseWords } from "../code/harness";
import { readSettings } from "../store";
import { ahead } from "./ahead";
import { LOADING_AFTER_MS, talkLevel } from "./prompt";
import type { Turn } from "./types";

// (A model on another computer, a small one especially, may take long to load before its first word: the trail
// says so after a few seconds, instead of nothing. Stop cancels it as any answer.)
export async function askRound(t: Turn, messages: ModelMessage[], defs: ToolDef[]) {
  const { chat, found, signal, send, save, parts, grow, noThink, talk } = t;
  let loading: Extract<Part, { type: "tool" }> | null = null;
  const since = Date.now();
  // (Strata says what it is at: reading the conversation in is the slow part, and it has one reader for everything.)
  let quiet = found.provider.id !== "strata",
    said = "";
  const strata = () =>
    fetch(`${readSettings().ai.strataUrl}/metrics`, { signal: AbortSignal.timeout(800) }).then(
      (r) => r.json(),
      () => null,
    ) as Promise<any>;
  const tell = (doing: string) => {
    if (doing !== said) {
      said = doing;
      send({ type: "rate", tokS: 0, doing });
    }
  };
  const watch = quiet
    ? undefined
    : setInterval(async () => {
        const live = (await strata())?.live;
        if (quiet || !live) return;
        // (At it for longer than this was asked: another request. Reading this very conversation ahead counts as ours.)
        const theirs =
          live.state !== "idle" &&
          Number(live.elapsed_s) * 1000 > Date.now() - since + 500 &&
          !(ahead.busy && ahead.chatId === chat.id);
        tell(theirs ? "Waiting: the model is busy with something else" : phaseWords(live));
      }, 400);
  const loaded = () => {
    clearTimeout(timer);
    if (!quiet) {
      quiet = true;
      clearInterval(watch);
      tell("");
    }
    if (!loading || loading.status !== "running") return;
    loading.status = "done";
    loading.label = `Loaded the model on ${found.provider.name} (${Math.round((Date.now() - since) / 1000)} s)`;
    send({ type: "tool", part: loading });
    save();
  };
  const timer = setTimeout(() => {
    if (found.provider.place !== "network" || signal.aborted) return;
    loading = {
      type: "tool",
      id: `load-${Date.now().toString(36)}`,
      app: "",
      name: "load_model",
      label: `Loading the model on ${found.provider.name}`,
      status: "running",
    };
    parts.push(loading);
    send({ type: "tool", part: loading });
    save();
  }, LOADING_AFTER_MS);
  let ok = false;
  try {
    const got = await askModel({
      ...found,
      messages,
      signal,
      noThink,
      ...talkLevel(talk),
      tools: defs.map(({ name, description, parameters }) => ({ name, description, parameters })),
      onText: (d) => {
        loaded();
        grow("text", d);
      },
      onThinking: (d) => {
        loaded();
        if (!noThink) grow("thinking", d);
      },
    });
    ok = true;
    return got;
  } finally {
    clearTimeout(timer);
    if (!quiet) {
      quiet = true;
      clearInterval(watch);
      tell("");
    }
    // (Stopped or failed while it loaded: the step says it didn't finish.)
    const l = loading as Extract<Part, { type: "tool" }> | null;
    if (l && l.status === "running") {
      if (ok) loaded();
      else {
        l.status = "error";
        l.note = signal.aborted ? "Stopped" : `${found.provider.name} didn't answer`;
        send({ type: "tool", part: l });
      }
    }
  }
}
