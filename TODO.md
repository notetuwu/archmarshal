# To do

What's planned for Archmarshal, roughly in the order it makes sense to build. Each item says what it is and what's
already decided; what isn't decided is said too, so it's asked before it's built.

## Next

- **A richer project page**: it recognises the project's own notes and gives them a place: a `TODO.md` (or similar)
  as a tab in the side bar with its items to tick off, and asks to send one to a chat; an overview of the project's
  memory and standing instructions (see Memory below); the files and links the chats shared, gathered in one
  list. Which files it recognises, and what else belongs there, isn't decided.
- **The AI working on Grace's server through a terminal**: design first. It's a live server with customer data and a
  deploy key: approval prompts always (never Bypass), a narrow allowance, and the project's "kept from the model"
  rules on the server too.
- **Memory**: one per project and one global, for the chats. Not decided: what's remembered, who writes it (the
  model, the person, both), where it's kept.

- **Saying where a stop is, in the trip planner**: when a stop sits in the wrong place on the map ("stop 7 on day 5 is
  in the wrong spot"), tell the chat or conversation mode where it really is (an address, a landmark, "next to the
  station") and it's moved there, with the ways to and from it worked out again.

- **Local models work for any kind of project** (after the limit resets): they shouldn't copy Archmarshal's look and habits
  into everything they make, a voxel game for example. Belongs with the Qwen finding under the bugs below.

## Bugs to fix (noted 2026-12-21)

- [x] **Chat scrolling jumps** (seen in a Quartermaster chat with its to-do bullet list working): scrolling up lands at the
  bottom, scrolling up again lands at the top and sticks there, then up again jumps to the bottom. The scroll position
  must stay where the person puts it.
- [ ] **Sending with voice dictation on doesn't stop it**: with text in the input and dictation running, send sends the
  typed and dictated text but the dictation keeps listening. Sending should stop it.
- [ ] **Dictation stops silently**: during a long dictation it ended by itself with no sign (no sound, no notice), so the
  person kept talking to nothing. It should say so (and ideally restart or offer to).
  (2026-12-22: written and type-checked, not tried with a microphone yet. The same for the line above.)
- [x] **One-pixel gap under the folder tree** at the top of the project view is still there.
- [x] **Add-terminal menu**: only three shells are offered; add more (WSL, at least, and any others found on the machine).
- [x] **Add-terminal popup has no blur** (--glass frosting): check every popup/menu/dialog for it, not just this one.
- [x] **Helpers don't show correctly**: the Quartermaster chat was told to use helpers and started one, but the view
  doesn't show it working; the helper was marked done at once, and it looks as if the top chat itself is doing the
  work. Check that a helper's start, progress and finish show in the chat, that it really runs on its own, and that
  "done" means done.
- [ ] **Keep going should work in an already started chat**: today it only starts from a new chat of a project (in a
  separate copy), and the mode isn't visible in the chat input. Make it usable in a chat that's already going (it exists:
  `src/loop/`, `server/src/loops/`, `src/ChatView/startLoop.ts`); how it handles the chat's existing history and folder
  (the separate copy) isn't decided, so ask before building.
- [ ] **Mobile version**: look it over for the same problems.
  (2026-12-22: the drawer and a chat looked at, a row with a status dot was out of line and is fixed. Mail, Settings
  and the projects are still to look at.)
- [ ] **Qwen's performance in the Quartermaster app** is bad: investigate (see "Testing local-model quality" notes: capture
  the real request through a proxy first).
  (2026-12-22: it read all of `docs/ui.md`, 160,000 characters or about 40,000 tokens, 12 times in one chat, helpers
  included. And the prompt knows "a fix: few steps" and "something new", nothing for reworking the look of an app that
  is there. To do: a short guide for apps, a prompt for reworking, then compare runs.)
- [x] not sure how the context limit for claude code is determined but it sometimes resets without summarising anything.
      also seems lower than 1M
  (Claude Code 2.1.354 sums up at about 367,000 tokens on its own; its `autoCompactWindow` setting raises that. The chat
  now says when it happened.)
- [ ] sometimes the conversation mode speechbubble pops up even when im not in conversation mode (2026-12-22: written, to be tried)
- [x] sometimes local chats just stop. guessing they get stopped or something but they just stop with no notice, dont continue after the stop or whatever
- [x] **Idle board** in the office, for chats not opened for three days while three others were started since.

## Known rough edges

- An empty answer (the model only thought, then stopped) should say so instead of ending silently.
- Strata keeps one conversation warm: switching between projects reads the other conversation in from scratch.
- A Strata download that stops by itself (a dropped connection) just disappears from the panel: it should say so and
  offer to resume, or resume by itself a couple of times.
- A restart button beside the running local model in the chat's model menu, so a stuck or crawling model can be
  started afresh without going to Settings.
- The trip planner's Strata page lacks the restart button and the idle stop (a port of server/strata.ts).
