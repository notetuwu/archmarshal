// Turns that run on the server by themselves (shared/projects.ts, "Runs"): a turn of any chat goes on until it's
// done whether or not a page is watching, so several chats can work at the same time and closing the tab stops
// nothing. Every event of the turn that runs now is kept, so a page that comes (back) gets it from its start and then
// live; and what each chat is doing (working, waiting for the person, stopped with an error) is told to whoever
// watches, for the dots in the left bar.
//
//   POST /api/runs {the same as /api/chat}  → {chatId}        409: that chat is still working
//   GET  /api/runs/:chatId/events           → ndjson: the turn's events from its start, then live, ending with done/error
//   POST /api/runs/:chatId/stop             → {ok}
//   GET  /api/runs                          → ChatRun[]
//   GET  /api/runs/watch                    → server-sent events: a ChatRun whenever one changes
//
// The parts: inbox.ts (what waits), state.ts (the one place the runs' state lives), events.ts, start.ts,
// access.ts (what the rest of the server asks), turn-of.ts (a turn checked) and routes.ts.
export { Inbox } from "./inbox";
export { Busy, pagesWatching } from "./state";
export { helpersIn } from "./events";
export { startRun } from "./start";
export {
  lastAnswer,
  liveStep,
  projectsChanged,
  queueRun,
  runDone,
  runStates,
  stopRun,
  tellTurn,
  toPage,
  turnByPerson,
  watchRun,
} from "./access";
export { turnOf } from "./turn-of";
export { handleRuns } from "./routes";
