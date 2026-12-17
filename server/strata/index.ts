// Strata, managed from Settings → AI models beside Ollama: whether its Terminal is installed, installing it (on
// Windows, by running the command its README gives), the models it has, getting one and running it, stopping it, and
// starting the model last run when Archmarshal starts (if Settings says so).
//
// Strata differs from Ollama in two ways that shape this file. It serves ONE model at a time, loaded when it starts
// (the OpenAI chat API on port 8080), so "running Strata" always means "running a model". And it has no API for
// its models: everything goes through its command, `strata` (github.com/Niko1221/Strata, docs/TERMINAL_LAUNCH.md):
//   strata launch --family F --model M --yes --no-tui    download what's missing, serve, print the address, return
//   strata launch --family F --model M --plan --output json   what that would do and download; changes nothing
//   strata launch --stop                                  stop what it serves
//   strata models list --installed --output json          the models set up on this computer
//   strata update --check --output json                   what the signed update feed offers that is newer
//   strata update --yes --output jsonl                    get and put in place a newer Terminal and engine
//
// The parts: cli.ts (the command), state.ts (what's cached, the job), serving.ts, catalog.ts, customs.ts (builds from
// Hugging Face), download.ts, plan.ts, launch.ts, adopt.ts, control.ts (what the rest of Archmarshal asks), idle.ts,
// install.ts, update.ts, status.ts, files.ts and remove.ts, info.ts, routes.ts and run-routes.ts.
// (Loaded for what they do as the server starts: a start under way taken up again, and the idle model stopped.)
import "./adopt";
import "./idle";

export { strataUrl } from "./cli";
export { strataState } from "./serving";
export { downloadNow } from "./download";
export {
  ensureStrata,
  stopStrata,
  strataInstalled,
  strataInUse,
  strataNow,
  strataReady,
  strataRunning,
} from "./control";
export { strataNewer, strataUpdate } from "./update";
export { strataStatus } from "./status";
export { handleStrata } from "./routes";
