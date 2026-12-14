# To do

What's planned for Archmarshal, roughly in the order it makes sense to build. Each item says what it is and what's
already decided; what isn't decided is said too, so it's asked before it's built.

## Next

- **The office view**: each project is a company, and its chats are employees, seen at their desks in a picture of the
  office (as in a game's HQ snapshot: rooms per department, agents at monitors). A separate tab in the project view.
  It shows who is working on what and each one's status, live; clicking an employee shows what they're doing — without
  the chat itself opening (that stays where it is). Not decided: what clicking shows exactly (a card in place? the last
  message?), whether departments come from the chats' subjects or are fixed, and how much of the picture is drawn vs
  animated.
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

## Known rough edges

- An empty answer (the model only thought, then stopped) should say so instead of ending silently.
- Strata keeps one conversation warm: switching between projects reads the other conversation in from scratch.
- A Strata download that stops by itself (a dropped connection) just disappears from the panel: it should say so and
  offer to resume, or resume by itself a couple of times.
- A restart button beside the running local model in the chat's model menu, so a stuck or crawling model can be
  started afresh without going to Settings.
- The trip planner's Strata page lacks the restart button and the idle stop (a port of server/strata.ts).
