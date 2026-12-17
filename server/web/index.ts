// The web, for the chat: searching through the SearXNG set up here (Settings → Web search), and reading a page as
// plain text. Used by the chat's web tools (apps/web.ts) and by deep research (research.ts). Pages are fetched by
// this computer, so only public addresses are opened: a page (or a model misled by one) can't make the portal read
// something on this computer or the home network.
// Parts: types.ts, search.ts (searching), read.ts (opening a page), extract.ts (HTML to text).
export type { Hit, Page } from "./types";
export { siteOf } from "./types";
export { searchWeb } from "./search";
export { readPage } from "./read";
