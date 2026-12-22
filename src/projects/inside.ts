// Being inside a project (Settings → Theme → Layout → "The project's own"): the project's side bar takes the left bar's
// place. What the frame tells the project's page: whether that's on, whether the left bar was asked back for now, and
// what the project's bar can do of the left bar's.
import { createContext } from "react";
import { DEFAULT_LAYOUT, type Layout } from "../../shared/theme";

export interface Inside {
  layout: Layout;
  /** The left bar is shown instead, to go somewhere else (the page stays). */
  out: boolean;
  goOut: () => void;
  /** A chat outside this project that waits for the person or failed: its title. */
  calling: (project: string) => string;
  termOpen: boolean;
  onTerm: () => void;
  /** A project's page stands, or went away. */
  onReady: (project: string, on: boolean) => void;
  onSettings: () => void;
}
export const InsideProject = createContext<Inside>({
  layout: DEFAULT_LAYOUT,
  out: false,
  goOut: () => {},
  calling: () => "",
  termOpen: false,
  onTerm: () => {},
  onReady: () => {},
  onSettings: () => {},
});
