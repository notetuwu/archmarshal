// A project's office, a tab of the code view's side bar: its chats as people at their desks, live. At the top is the
// board: the chats the person started. Under it the agents, the chats those started: all in one room (the sweatshop)
// until the person divides it into departments (OfficeSetup.tsx). Who works types, who waits for the person has an arm
// up, who hit an error holds their head; a finished chat's chair is empty with a tick on the screen, and an idle one's
// desk is dark. Hovering names someone; a click opens a card beside the desk with what it's doing, and Fire, which
// deletes that chat. The chat itself only opens from the card's button. A chat's helpers (Claude's subagents) stay at
// their desks after its turn, as the board's chats do (ProjectSummary's helpers), and everyone keeps their desk from one
// visit to the next (kept in the browser, per project). The pictures: office-pixel/ and office-art/.
//   Office.tsx — the tab;  OfficeHead.tsx, Floor.tsx, Room.tsx, DeskTip.tsx, DeskCard.tsx — its parts
//   everyone.ts, seat.ts, desks.ts — who is there and where they sit;  useCard.ts, useFire.ts, useFloorSize.ts — hooks
//   OfficeSetup.tsx, LookChoice.tsx, setup-rooms.ts — the dialog that divides the office into rooms
//   types.ts — what the parts share
export { Office } from "./Office";
export { Room, textWidth } from "./Room";
export type { OfficeProps } from "./types";
