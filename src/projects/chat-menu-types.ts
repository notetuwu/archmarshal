// What a menu of a project's chats lists (ChatMenu.tsx): its entries, their groups, and the actions at its foot.
import type { ReactNode } from "react";

/** A chat (or the Overview) in the menu: what it's doing, its title, a quiet word at the right (its state when it isn't
 *  idle, else when it last did something); `front`: the one in front, ticked; `kind`: what the word says, for its colour. */
export interface ChatEntry {
  key: string;
  title: string;
  mark: ReactNode;
  hint: string;
  hintTitle?: string;
  kind?: string;
  front?: boolean;
}
export interface ChatGroup {
  name: string;
  note?: string;
  entries: ChatEntry[];
  /** How many are listed before the find field is needed. */ cap?: number;
}
export interface MenuFoot {
  icon: ReactNode;
  label: string;
  title?: string;
  run: () => void;
}
