// The one gate an added app's request for a model goes through (share.ts hands out the addresses; main.ts has the
// routes). Two models at once on this computer don't fit the graphics card and can bring the computer down, and the
// model servers don't know of each other: Strata keeps its model loaded while Ollama loads another at a request. So an
// app asks here first, and Archmarshal's own chats do too: the model that was picked takes the place of the one that is
// loaded, once that one is out and only when a person asked for an answer. Work that starts by itself changes nothing.
// Parts: loaded.ts (what's loaded, taking it out), room.ts (making room), apps.ts (what apps ask).
export { LocalBusy, inUse, loadedLocal, unload } from "./loaded";
export { readyForApp, roomFor, roomForStrata } from "./room";
export { chatForApp, modelsForApp, providerAt, readyRequest } from "./apps";
