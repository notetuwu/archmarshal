// Terminals: real shells on this computer (@lydell/node-pty — ConPTY on Windows), kept running here while the page is
// on another view or being reloaded, with their output streamed over a WebSocket (`/api/term/ws?id=…`; the page's part
// is src/term/). The last half-megabyte of a session is kept to replay to a page that attaches late, so a terminal
// "keeps what was in it". Saved terminals (data/terminals.json) open from the sidebar with a click — an SSH session
// included; a password kept for one (data/term-secrets.json, encrypted with Windows' own DPAPI and never sent to the
// page) is typed into the session with Enter at the question. Only this computer's own pages reach any of it (main.ts
// checks before the API and before the WebSocket is upgraded).
export { endAllShells } from "./end";
export { termUpgrade } from "./socket";
export { handleTerm } from "./routes";
export {
  termKeep,
  termKept,
  termOpen,
  termOutput,
  termSessions,
  termShells,
  termTap,
  termType,
  termUse,
} from "./chat-tools";
