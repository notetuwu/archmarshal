// Commands and their keyboard shortcuts, as in an editor: every action that has a key is a command here, with a name
// the command palette (Ctrl+Shift+P, CommandPalette.tsx) finds it by, and keys the person can change (Settings →
// Keyboard shortcuts, KeysTab.tsx; saved on the server, server/code/editor/). One listener on the window, ahead of
// everything else on the page, turns keys into commands, so a key means the same everywhere and nothing else on the
// page has its own hidden one.
//
// What a command does is given by the part of the page it belongs to while it's there (`useCommands`): the frame
// (App/useFrame.ts) for its own commands, each code view (CodeSpace.tsx) for its files, and the editor (code/cm.ts, loaded
// when first needed) for what's done to the text. A command whose part isn't on the page can't be run, and the
// palette doesn't offer it.
//
// The folder: the commands' list (types.ts, list.ts and the data in table-*.ts), the keys (keys.ts, custom.ts),
// what runs them (handlers.ts), the window's listener (listener.ts) and the pick list (pick.ts).
export type { When, CommandDef } from "./types";
export { COMMANDS } from "./list";
export { comboOf, normalize, label } from "./keys";
export { useKeysVersion, bump as commandsChanged } from "./store";
export { keysOf, isChanged, setKeys, resetAllKeys, usedBy } from "./custom";
export { setEditorCommands, setFindView, useCommands, available, run, recent } from "./handlers";
export { onPending, setRecording } from "./listener";
export { onPick, pick, repick, type PickItem } from "./pick";
