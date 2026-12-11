# To do

What's planned for Archmarshal, roughly in the order it makes sense to build. Each item says what it is and what's
already decided; what isn't decided is said too, so it's asked before it's built.

## Next

- **A richer project page**: it recognises the project's own notes and gives them a place: a `TODO.md` (or similar)
  as a tab in the side bar with its items to tick off, and asks to send one to a chat; an overview of the project's
  memory and standing instructions (see Memory below); the files and links the chats shared, gathered in one
  list. Which files it recognises, and what else belongs there, isn't decided.
- **SSH to Grace's Hetzner server**: the one-click is built — saved terminals (the sidebar's **Terminals**, or a tab's
  save button) open an SSH session with a click from any page, a session keeps what was in it while the server runs,
  and a password kept for one (encrypted on this computer, never sent to the page) is typed by Enter at its question.
  What's left is adding Grace's server itself (its address and user) in the saved-terminal dialog. A small SSH
  browser is still an idea, not decided.
- **The AI working on that server through a terminal**: design first. It's a live server with customer data and a
  deploy key: approval prompts always (never Bypass), a narrow allowance, and the project's "kept from the model"
  rules on the server too.
- **Memory**: one per project and one global, for the chats. Not decided: what's remembered, who writes it (the
  model, the person, both), where it's kept.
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
