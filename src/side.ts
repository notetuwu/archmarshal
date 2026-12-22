// What the person sees of Archmarshal (Settings → Features; shared/types SideSettings): whether AI is used at all, and
// which parts the left bar shows. The App says what the settings hold (noteAi) before it draws, so whatever draws
// something of the AI's asks here without being handed the settings.
import type { SidePart, SideSettings } from "../shared/types";
import type { View } from "./App/types";

export const SIDE_PARTS: SidePart[] = ["newChat", "search", "projects", "chats", "terminals", "apps", "games"];
/** The parts there are only with AI. */
export const AI_PARTS: SidePart[] = ["newChat", "search", "projects", "chats"];
export const shows = (s: SideSettings, p: SidePart) => !s.hide.includes(p) && (s.ai || !AI_PARTS.includes(p));

let ai = true;
export const noteAi = (on: boolean) => {
  ai = on;
};
export const aiOn = () => ai;
/** A place there is only with AI. */
export const aiPlace = (v: View) => v.kind === "chat" || v.kind === "project" || v.kind === "search";
