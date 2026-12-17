// One turn of the chat: the model answers, calling the apps' tools as it needs them, and everything streams to the
// page as it happens. The chat is saved after every step, so a turn that's cancelled keeps what it had.
//
// The parts: turn.ts runs a turn (begin.ts opens its chat, rounds.ts asks the model round after round, ask.ts asks once,
// tool-call.ts runs a call, end.ts closes it); prompt.ts and offer.ts make what the model is told and offered;
// context.ts keeps long chats short; history.ts forks and mends chats; screen.ts, action.ts and ahead.ts serve the page.
export { lastAsked } from "./rounds";
export { compactChat, contextUse } from "./context";
export { runAction } from "./action";
export { screenOf, type Screen } from "./screen";
export type { TurnRequest } from "./types";
export { forkChat, markCutOff } from "./history";
export { readAhead } from "./ahead";
export { runTurn } from "./turn";
