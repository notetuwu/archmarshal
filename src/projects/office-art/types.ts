// What the office's glowing pictures are drawn from: who sits at a desk and how they're doing, what a room looks
// like, and a room colour's shades.
import type { RoomColour, RoomKind } from "../../../shared/office";

/** What an employee is doing. "done": finished since the person last looked at the chat. */
export type SeatState = "working" | "waiting" | "error" | "done" | "idle";
export interface Seat {
  id: string;
  state: SeatState;
  /** Read out for the desk, which is a button. */ label: string;
}
/** The board room (the chats the person started) has a look and a colour of its own, which no other room can be given. */
export type Kind = RoomKind | "board";
export interface RoomLook {
  name: string;
  kind: Kind;
  colour: RoomColour | "gold";
}

export interface Shades {
  accent: string;
  wall: [string, string];
  floor: [string, string, string];
  seam: string;
  rug: string;
  rugLine: string;
  box: string;
  desk: [string, string, string];
  screen: string;
  sleeve: string;
  sleeveDark: string;
}
