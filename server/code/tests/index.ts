// A project's tests as a step (shared/tests.ts): the person's own command, run as them, by hand in the project's
// folder or, when a code turn of the project ends that changed files, in that chat's folder. One run at a time per
// project: a new one stops the one still going. Its output's end is kept (data/tests/<project>.json, the last runs),
// the chat says under the answer whether they passed, and a failure can go back to the chat: by the person's hand, or
// by itself a few times per message the person sent, so the model can fix what it broke without going round forever.
//
// The command is read from the project's own file, which only the project's page sets (server/projects/): nothing a
// model's tool or an app sends reaches it.
//
// The parts: settings.ts (the command checked), kept.ts (the runs kept), run.ts (running them), send-back.ts (a
// failure back to the chat), routes.ts (after a turn, for the own tools, the routes).
export { testsOf } from "./settings";
export { stopTests } from "./run";
export { afterTurn, handleTests, runTestsByHand, testRuns } from "./routes";
