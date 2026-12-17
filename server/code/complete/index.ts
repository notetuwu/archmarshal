// Suggestions from a model as you type (the page's side is src/code/ext/inlineAi/): the text before and after the
// cursor goes to one of Archmarshal's models, and what belongs at the cursor comes back. Off until the person
// switches it on (Settings → Code editor); what they chose is kept in data/code/suggest.json.
//
//   GET  /api/code/x/complete                 → {settings}
//   PUT  /api/code/x/complete {on?, model?, delay?, size?}   → {settings}
//   POST /api/code/x/complete {id, path, language, before, after, root?, rel?}  → {text} ("" when nothing fits,
//        with `cancelled` when it was stopped); an error says in plain words why no suggestion came
//   POST /api/code/x/complete/cancel {id}     → {ok}: the request with that id is dropped (typing went on)
//
// Ollama is asked to fill in the middle (/api/generate with a suffix), which models made for it do well and fast. A
// model that can't (Ollama says so), and every other kind of server, gets a chat prompt that asks for nothing but
// the text to insert. A suggestion never starts Strata's model (it's only asked while it serves the one picked);
// Ollama loads the picked model if it isn't loaded yet, with the chats' own context size, so a model the chats
// loaded isn't loaded again with another.
//
// A file kept from the model (the project's patterns) is never sent by the page; this looks again where it can tell
// which project a folder belongs to, and refuses.
//
// The parts: settings.ts (what was chosen, sizes, limits), request.ts (a Job and its prompt), ollama.ts and openai.ts
// (asking), tidy.ts (the answer made fit), handle.ts (a suggestion, the routes). Files kept from the model: ../kept-away.ts.
export { handle } from "./handle";
