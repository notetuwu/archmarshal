// Keep going as the page knows it (shared/loop.ts): every chat's loop, kept up to date by the server (GET
// /api/loop/watch), the words for how one is going, what the person can do to it, and telling them when one is done or
// needs them while they're elsewhere. The entry for the rest of the page; the parts sit beside it:
// store.ts (the loops), actions.ts (what the person does), words.ts, opts.ts (starting one, quiet), alerts.ts.
export { askLoop, setLoop, useLoop, useLoops } from "./store";
export { loopChange, loopDo, loopSay, loopStart, ownItem, sharpenText, shotUrl } from "./actions";
export {
  CATCH_UP,
  loopBusy,
  loopLikely,
  loopLine,
  loopOpen,
  loopRun,
  loopWords,
  metOf,
  roundOf,
  roundTitle,
  worked,
} from "./words";
export { judgeOf, keepLoopOpts, loopOpts, useLoud, type LoopOpts } from "./opts";
export { alertsState, askAlerts, useLoopAlerts } from "./alerts";
