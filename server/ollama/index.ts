// Ollama, managed from Settings → AI models: whether it's installed and running (an installed one that isn't running
// is started), installing it (on Windows, by running the command ollama.com gives), the graphics card, the models
// installed, models from ollama.com that fit this computer, a search of its library, downloading a model in the
// background with its progress, cancelling, and deleting one. This is the trip planner's local-model manager
// (its server/ai/ollama-start.ts, ollama-library.ts and routes/ollama.ts), moved here with little changed.
//
// The parts: common.ts, program.ts (installed, running, started, the graphics card), library.ts and recommend.ts
// (ollama.com's library), pulls.ts (downloads), install.ts, system.ts and update.ts, and routes.ts.
export { gpuInfo } from "./program";
export type { GpuInfo } from "./program";
export { ensureOllama, ollamaUpdate } from "./update";
export { ollamaSystem } from "./system";
export { handleOllama } from "./routes";
