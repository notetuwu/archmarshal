// Keep going: the loop of a project's chat (shared/loop.ts; TODO.md says why it is shaped this way). From one ask the
// chat works unattended in a copy of its own, round after round:
//
//   plan     one call to the model: the ask as a checklist of what "done" means (the person can edit it at any time)
//   build    a turn of the chat, as any (server/runs/): told the goal, the list as it stands, what the checks and
//            the judge found, the person's notes, and how to work
//   check    no opinions: the round is committed in the copy, the project's own tests and build are run, the pages
//            the builder had open are loaded once more (console errors, a picture)
//   judge    some rounds, and whenever the builder says it's done: a fresh call that is given only the goal, the list,
//            the checks, the diff and the pictures, never the builder's conversation; its verdict sets the list
//
// until the judge says everything is met ("done"), a limit is reached or it stalls ("stopped"), or it can't go on
// ("failed"). The loop's state is in the chat (Chat.loop), a little more that only this file needs beside it in
// data/loops/<chat>/state.json, the pictures in data/loops/<chat>/shots/. A loop that was under way when the server
// stopped is taken up again when it starts, at the step it was at.
//
// The routes are listed in shared/loop.ts.
//
// The parts: base.ts and state.ts (a loop's state, kept in one place), lock.ts, drive.ts (the loop itself), plan.ts,
// build.ts, check.ts (with command.ts, pages.ts, look.ts and commit.ts), judge.ts (with judge-input.ts), model.ts and
// strata-gate.ts (asking the model), tools.ts (what the builder's tools call), begin.ts, control.ts and routes.ts.
export { loopItem, loopListText, loopNote, loopSaysDone, loopShot } from "./tools";
export { handleLoop } from "./routes";
