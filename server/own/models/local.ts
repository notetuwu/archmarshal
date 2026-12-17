// The models on this computer: Strata's started, stopped or started again (strata_start, strata_stop, strata_restart),
// and Ollama started (ollama_start).
import { readSettings, writeSettings } from "../../store";
import { reach } from "../reach";
import type { OwnResult, OwnTool, Proposal } from "../tools";
import { Refused } from "../where";
import { text, str } from "./helpers";
import { strataNow, managed, contextOf, thinkingOf, withWhat, guardBusy } from "./strata-state";
import { pickModel } from "./pick";

const BUSY_PARAM = {
  type: "boolean",
  description:
    "Only true when the user said in their own words to do it even though a chat is working with Strata's model (it would be cut off). Never on your own.",
};

export const start: OwnTool = {
  name: "strata_start",
  label: ["Start a model in Strata", "Starting a model in Strata", "Started a model in Strata"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  about: (a) => text(a.model),
  description:
    "Starts one of Strata's installed models on this computer (Strata serves one model at a time: it takes the place of the one loaded), with a context size and thinking level when the user says them (else as Settings has them). It fills the graphics card's memory. The user is asked first. Refused while a chat works with Strata's model, unless the user's words said to go ahead.",
  parameters: {
    type: "object",
    properties: {
      model: str("The installed Strata model (models_list): its name or id."),
      context: str("The context size, like 32k, 128k, 256k or 1M (left out: Settings' one)."),
      thinking: {
        type: "string",
        enum: ["off", "low", "high", "most"],
        description: "How long it thinks before each answer (left out: Settings' one).",
      },
      even_if_working: BUSY_PARAM,
    },
    required: ["model"],
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const now = await strataNow();
    managed(now);
    const installed = (await reach.models()).models.filter((m) => m.providerId === "strata");
    if (!installed.length)
      throw new Refused("Strata has no model installed. The user gets one in Settings → Local models → Strata.");
    const m = await pickModel(a.model, "strata::", installed),
      name = m.id.slice(m.id.indexOf("::") + 2);
    const ai = readSettings().ai,
      ctxT = contextOf(a.context) ?? ai.strataCtx,
      effort = thinkingOf(a.thinking) ?? ai.strataEffort;
    const changes = ctxT !== ai.strataCtx || effort !== ai.strataEffort,
      serving = now.serving.some((s) => s.toLowerCase() === name.toLowerCase());
    if (serving && !changes)
      return { text: `Strata serves ${name} already (${withWhat(ai.strataCtx, ai.strataEffort)}).` };
    const busy = now.serving.length
      ? guardBusy(a, ctx, serving ? `starting it again` : `starting ${name} in place of ${now.serving[0]}`)
      : "";
    return {
      ask: `${serving ? `Start ${name} in Strata again` : `Start ${name} in Strata`} (${withWhat(ctxT, effort)})? It loads into the graphics card's memory${now.serving.length && !serving ? `, in place of ${now.serving[0]}, which stops` : ""}, and takes about 20 seconds (longer the first time).${busy}`,
      go: async () => {
        if (changes) writeSettings({ ai: { strataCtx: ctxT, strataEffort: effort } });
        const r = serving
          ? await reach.route("POST", "/api/strata/restart", {})
          : await reach.route("POST", "/api/strata/use", { id: m.id.slice(m.id.indexOf("::") + 2), force: true });
        if (r.status >= 300)
          throw new Refused(
            `Strata didn't start it: ${r.body?.error || `status ${r.status}`}${changes ? " (the context and thinking were saved in Settings for the next start)" : ""}.`,
          );
        return {
          text: `Strata is starting ${name} (${withWhat(ctxT, effort)}): about 20 seconds, longer the first time. Settings → Local models → Strata shows how far it is; a chat that asks it meanwhile waits for it.`,
        };
      },
    };
  },
};

export const stop: OwnTool = {
  name: "strata_stop",
  label: ["Stop Strata's model", "Stopping Strata's model", "Stopped Strata's model"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  description:
    "Stops the model Strata serves, which frees the graphics card's memory (a chat that asks it later starts it again, in about 20 seconds). The user is asked first. Refused while a chat works with it, unless the user's words said to go ahead.",
  parameters: { type: "object", properties: { even_if_working: BUSY_PARAM } },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const now = await strataNow();
    if (!now.managed)
      throw new Refused(
        "Strata isn't installed here, or its address in Settings is another computer: it's stopped there.",
      );
    const starting = now.job?.phase === "running";
    if (!now.serving.length && !starting) return { text: "Strata serves no model: nothing to stop." };
    const what = now.serving[0] || now.job?.model || "its model";
    const busy = guardBusy(a, ctx, `stopping ${what}`);
    return {
      ask: `Stop ${what} in Strata${starting ? " (it's being started right now: that's cancelled)" : ""}? That frees the graphics card's memory; a chat that asks it later starts it again (about 20 seconds).${busy}`,
      go: async () => {
        const r = await reach.route("POST", "/api/strata/stop", {});
        if (r.status >= 300) throw new Refused(`Strata didn't stop it: ${r.body?.error || `status ${r.status}`}.`);
        return { text: `Stopped ${what}: the graphics card's memory is free.` };
      },
    };
  },
};

export const restart: OwnTool = {
  name: "strata_restart",
  label: ["Start Strata's model again", "Starting Strata's model again", "Started Strata's model again"],
  kinds: ["chat", "code", "talk"],
  risk: "changes Archmarshal",
  description:
    "Starts the model Strata runs (or ran last) again, with a new context size or thinking level when the user says them (a change of those only applies when a model starts), or to lay it out anew on the memory that's free now when it got slow. The user is asked first. Refused while a chat works with it, unless the user's words said to go ahead.",
  parameters: {
    type: "object",
    properties: {
      context: str("The context size, like 32k, 128k, 256k or 1M (left out: Settings' one)."),
      thinking: {
        type: "string",
        enum: ["off", "low", "high", "most"],
        description: "How long it thinks before each answer (left out: Settings' one).",
      },
      even_if_working: BUSY_PARAM,
    },
  },
  run: async (a, ctx): Promise<OwnResult | Proposal> => {
    const now = await strataNow();
    managed(now);
    const ai = readSettings().ai,
      last = ai.strataModel.split("/")[1];
    if (!last) throw new Refused("No Strata model was run here yet: start one with strata_start.");
    const ctxT = contextOf(a.context) ?? ai.strataCtx,
      effort = thinkingOf(a.thinking) ?? ai.strataEffort,
      what = now.serving[0] || last;
    const busy = now.serving.length ? guardBusy(a, ctx, `starting ${what} again`) : "";
    return {
      ask: `Start ${what} in Strata again (${withWhat(ctxT, effort)})? It's stopped and loaded anew into the graphics card's memory, which takes about 20 seconds.${busy}`,
      go: async () => {
        if (ctxT !== ai.strataCtx || effort !== ai.strataEffort)
          writeSettings({ ai: { strataCtx: ctxT, strataEffort: effort } });
        const r = await reach.route("POST", "/api/strata/restart", {});
        if (r.status >= 300)
          throw new Refused(`Strata didn't start it again: ${r.body?.error || `status ${r.status}`}.`);
        return {
          text: `Strata is starting ${r.body?.model || what} again (${withWhat(ctxT, effort)}): about 20 seconds. Settings → Local models → Strata shows how far it is.`,
        };
      },
    };
  },
};

export const ollamaStart: OwnTool = {
  name: "ollama_start",
  label: ["Start Ollama", "Starting Ollama", "Started Ollama"],
  kinds: ["chat", "code", "talk"],
  risk: "changes the computer",
  description:
    "Starts Ollama, the program, hidden in the background, when it's installed and not running. It loads a model into the graphics card only when a chat asks one, and lets go of it by itself after a while. The user is asked first.",
  parameters: { type: "object", properties: {} },
  run: async (): Promise<OwnResult | Proposal> => {
    if (await reach.ollamaLoaded()) return { text: "Ollama is running already." };
    return {
      ask: "Start Ollama (hidden, in the background)? It loads a model into the graphics card only when a chat asks one.",
      go: async () => {
        const r = await reach.route("POST", "/api/ollama/start", {});
        if (r.status >= 300) throw new Refused(`Ollama didn't start: ${r.body?.error || `status ${r.status}`}`);
        return { text: "Ollama is running." };
      },
    };
  },
};
