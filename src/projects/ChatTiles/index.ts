// A project's chats tiled like the files beside them (code/EditorGroups.tsx): one tile or several, side by side or
// one above the other, each with a strip of tabs of its own. A tab is dragged to another tile's strip to move it
// there, or to an edge of a tile (or of the whole area) to give it a tile of its own; the lines between tiles are
// dragged to share the room. The layout is the same tree as the files' (code/space/), with a tab's `path` being the
// tab's key here. What a tab shows is made by whoever uses this (`host` gives the element that holds it), so a chat
// moved to another tile is the same chat, with what was typed in it.
//   ChatTiles.tsx — the whole area;  NodeView.tsx — a split or a tile;  Tile.tsx — one tile
//   Tab.tsx, TabMenu.tsx, useCrowded.ts — its tabs, a tab's menu, whether the strip is crowded
//   types.ts — what the tiles are given (TilesCtx)
export { ChatTiles } from "./ChatTiles";
export type { TilesCtx } from "./types";
