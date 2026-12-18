// The copy of Archmarshal that's used day to day ("live"), apart from the one being worked on: a built copy of this
// folder in ../archmarshal-live (a git worktree, detached): its page built, its program built with cargo (release),
// run hidden (--prod --no-window) without watching files, on the usual address (http://127.0.0.1:5180) and with the
// usual data (this folder's data/). So Archmarshal can be worked on from inside it (a Code chat in this folder): changes made here don't touch it until it's rebuilt (its Rebuild button, or
// `update`). `npm run dev` works with data of its own (data-dev/, see scripts/dev.mjs).
//
//   node scripts/live.mjs update   takes this folder as it is now (see snapshot()), installs what changed, builds the
//                                  page and the program, and starts it again (what the person uses is then the new version)
//   node scripts/live.mjs start    starts it (hidden, in the background), if it isn't running
//   node scripts/live.mjs stop     stops it
//   node scripts/live.mjs status   says whether it runs, and which version it is
//   node scripts/live.mjs open     starts it if needed and opens it in a window of its own
//   node scripts/live.mjs rebuild  update, apart from the running copy (its Rebuild button)
//
// The parts are in scripts/live/: common.mjs (paths, state, helpers), server.mjs (start, stop, open, status),
// update.mjs (snapshot and build), rebuild.mjs (the Rebuild button).
import { rebuild } from "./live/rebuild.mjs";
import { open, start, status, stop } from "./live/server.mjs";
import { update } from "./live/update.mjs";

const what = process.argv[2] || "status";
const todo = { update, start, stop, status, open, rebuild }[what];
if (!todo) {
  console.log("node scripts/live.mjs update | start | stop | status | open | rebuild");
  process.exit(1);
}
todo().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
