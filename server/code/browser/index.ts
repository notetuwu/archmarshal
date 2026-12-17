// A browser of its own for a code chat, so the model can look at what it builds: open a page, take a picture of it,
// click, type, read what's written and what the console says (the tools of code/mcp.ts; shared/loop.ts lists them).
//
// It is Microsoft Edge without a window (Chrome if there's no Edge), one per chat, started when first used and ended
// after three idle minutes, when asked (closeBrowser) and with the server. It is driven over the DevTools protocol on
// a port of its own, through Node's own WebSocket: nothing is installed for it. Only pages on this computer are
// opened (localhost, 127.0.0.1, a file in the chat's folders); a page that leads elsewhere is left again.
// Every call waits for the page to settle (nothing loading for a moment, five seconds at most) and none can hang:
// each step to the browser has its own time limit. Each start gets a new folder (its profile) and a port the browser
// picks itself, so other browsers and other copies of Archmarshal can't get in its way; when it can't be started, the
// model is told plainly that it's not its fault and not to try again (start).

export { BrowserSays } from "./state";
export { closeBrowser, pagesOf } from "./session";
export { type Opened, open } from "./open";
export { type Shot, screenshot } from "./shot";
export { click, type, scroll } from "./act";
export { text, consoleOf, viewport } from "./read";
export { inspect } from "./inspect";
export { look } from "./look";
export { pageCheck } from "./check";
