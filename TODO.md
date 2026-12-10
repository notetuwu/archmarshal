# To do

What's planned for Archmarshal, roughly in the order it makes sense to build. Each item says what it is and what's
already decided; what isn't decided is said too, so it's asked before it's built.

## First: the self-improvement mode

So later items can be handed to a project chat as one sentence each.

- **Keep going until it's done** (a mode of a project chat, beside Ask / Edit automatically / Plan / Bypass): from one
  big ask ("a fully working commission app, modern design, good UI/UX") the chat builds, runs, looks at the result,
  judges it against the ask, and goes round again until it's complete.
  - Before the first round it writes down what "done" means (a checklist the person can edit).
  - It can see what it built: browser tools given to it through Archmarshal's own MCP server (open a page, take a
    screenshot, click, read the console), not shell scripts it writes itself. Needs the model to read pictures: check
    that Qwen4 sees screenshots through Strata (picture reader on the processor, `--vision cpu`).
  - Every round is a git commit, so a bad round can be undone; rounds and time are capped.
  - Every few rounds a judge looks at the result against the checklist; a local model on its own tends to stall,
    repeat a fix, or call it done too early. The judge can be a second Qwen chat that starts fresh each time (only the
    checklist, screenshots, test output and the diff; never the builder's reasoning), told to find what's missing and
    to show evidence for every point. Claude as the judge of the final "done", when the limits allow.
  - As much of the judging as can be is checks, not opinions: tests pass, no errors in the console, pages load,
    links work, contrast and sizes are within bounds.
  - Long runs rely on Claude Code's own automatic compaction of the context.
  - **It runs unattended**: the point is to give it a task and walk away. So:
    - it works in a separate copy (a worktree); the usual work there (editing files, installing packages, building,
      testing, starting the app locally) goes on without asking; anything that looks dangerous (outside the copy, a
      server, deleting, anything with keys or the network beyond packages) is still asked, and the run waits for that
      answer and says so with a notification. Claude Code's own "auto" judgement doesn't run with a local model, so
      Archmarshal decides what counts as usual work; its result is brought over by the person;
    - it never stops to ask: it writes down what it assumed and why, and keeps the questions for the end;
    - it survives what goes wrong meanwhile: a stuck or crawling model is restarted, a failed request is tried again,
      and a run that Archmarshal's own restart cut off picks up where it was (runs are kept on disk, not only in
      memory);
    - it says when it's done or needs the person (an approval, a notification on the PC, maybe the phone), and otherwise
      leaves them alone;
    - one page shows how it's going at a glance: the round it's on, the checklist ticked off, a screenshot per round,
      what it assumed;
    - while the person games, the card is shared: it should notice the model crawling and wait or slow down rather
      than grind on at 5 tokens a second.
- **Quiet mode**: the chat says only what's necessary, or nothing until it's done unless something is critical, to
  save context. Its in-between text is hidden in the chat.
- **Sharpen** (prompt improver): a button in the message box that turns a rough message into a clear ask (the goal,
  the constraints, what counts as finished, the questions it couldn't answer) for the person to edit before sending.
  Can use a cheap Claude model even when Qwen does the work. Also the first step of the self-improvement mode.

## Then

- **A better picture viewer in Keep going's panel**: the one for a round's screenshots is tiresome to click through.
  Make it like the trip planner's photo viewer (look at how that one works first: big picture, a strip of the others,
  keys, swipe), across all rounds at once, and with the newest pictures first.
- **A richer project page**: it recognises the project's own notes and gives them a place: a `TODO.md` (or similar)
  as a tab in the side bar with its items to tick off, and asks to send one to a chat; an overview of the project's
  memory and standing instructions (see Memory below); the files and links the chats shared, gathered in one
  list. Which files it recognises, and what else belongs there, isn't decided.
- **Retry**: a button on the person's message when the model didn't answer.
- **A terminal in the chat / project page**: a shell for the person beside the files and chats. Shape not decided.
- **SSH to Grace's Hetzner server**: at least a one-click terminal to it. Pinned terminals that keep what was in them
  last, or a small SSH browser, are ideas, not decided.
- **The AI working on that server through a terminal**: design first. It's a live server with customer data and a
  deploy key: approval prompts always (never Bypass), a narrow allowance, and the project's "kept from the model"
  rules on the server too.
- **Memory**: one per project and one global, for the chats. Not decided: what's remembered, who writes it (the
  model, the person, both), where it's kept.
- **More of a look of one's own** (Settings → Theme): a theme made from a picture (its colours picked out for the
  accent, the background and the text, checked for contrast), a background picture behind the app, and more to set
  by hand. What exactly beyond that isn't decided. The look still has to carry into the apps (the shared kit).
- **A desktop window** (WebView2, as the trip planner has: its own window, taskbar and tray, optional start with
  Windows) instead of a tab in Zen. A native shell (GPUI) for just the chat and left bar could come after.

## Known rough edges

- An empty answer (the model only thought, then stopped) should say so instead of ending silently.
- Strata fills the graphics card as if nothing else used it; with Zen, Discord and Windows on the card it spills
  over the bus and crawls. Being tried: a smaller build of Qwen4 (UD-IQ4_XS) that leaves room.
- Strata keeps one conversation warm: switching between projects reads the other conversation in from scratch.
- A Strata download that stops by itself (a dropped connection) just disappears from the panel: it should say so and
  offer to resume, or resume by itself a couple of times.
- A restart button beside the running local model in the chat's model menu, so a stuck or crawling model can be
  started afresh without going to Settings.
- The trip planner's Strata page lacks the restart button and the idle stop (a port of server/strata.ts).
