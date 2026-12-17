// Keep going: the loop of a project's chat (shared/loops). From one ask the chat works unattended in a copy of its
// own, round after round:
//
//   plan     one call to the model: the ask as a checklist of what "done" means (the person can edit it at any time)
//   build    a turn of the chat, as any (runs/): told the goal, the list as it stands, what the checks and the judge
//            found, the person's notes, and how to work
//   check    no opinions: the round is committed in the copy, the project's own tests and build are run, the pages
//            the builder had open are loaded once more (console errors, a picture)
//   judge    some rounds, and whenever the builder says it's done: a fresh call that is given only the goal, the list,
//            the checks, the diff and the pictures, never the builder's conversation; its verdict sets the list
//
// until the judge says everything is met ("done"), a limit is reached or it stalls ("stopped"), or it can't go on
// ("failed"). The loop's state is in the chat (Chat.loop), a little more that only this module needs beside it in
// data/loops/<chat>/state.json, the pictures in data/loops/<chat>/shots/. A loop that was under way when the server
// stopped is taken up again when it starts, at the step it was at.
//
// The routes are listed in shared/loops.
//
// The parts: base and state (a loop's state, kept in one place), lock, drive (the loop itself), plan, build, check
// (with command, pages, look and commit), judge (with judge_input), model and strata_gate (asking the model), tools
// (what the builder's tools call), begin, control and routes.
mod base;
mod begin;
mod build;
mod check;
mod command;
mod commit;
mod control;
mod diff;
mod drive;
mod judge;
mod judge_ask;
mod judge_input;
mod judge_prompt;
mod lock;
mod look;
mod message;
mod model;
mod pages;
mod plan;
mod progress;
mod routes;
mod state;
mod strata_gate;
#[cfg(test)]
mod tests;
mod text;
mod tools;
mod trail;

pub use drive::take_up_soon;
pub use routes::handle_loop;
pub use tools::{loop_item, loop_list_text, loop_note, loop_says_done, loop_shot};
