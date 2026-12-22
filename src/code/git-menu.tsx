// The Source control tab's menus (the ⋯ menus, a commit's right-click menu, the branch picker) are the page's right-click
// menu's box (../ContextMenu), in this tab's own width (css/git-card.css).
import { Pop as Box } from "../ContextMenu";
import type { ComponentProps } from "react";

export { Item, under, type Place } from "../ContextMenu";

export const Pop = ({ className = "", ...p }: ComponentProps<typeof Box>) => (
  <Box {...p} className={`gt-pop ${className}`} />
);
