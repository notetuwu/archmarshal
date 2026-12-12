// The question box in the text (inlineAsk.tsx) is drawn by a React root of its own, outside the page's tree, so it
// can't read the projects' context there. The code view renders this, which keeps it at hand: the box uses it to show
// the chat it made ("Continue in a chat"), in its project's tile or as an ordinary chat.
import { useContext } from "react";
import { Projects, type ProjectsValue } from "../../projects/runs";

let now: ProjectsValue | null = null;
export const projectsNow = () => now;
export function AskBridge() {
  now = useContext(Projects);
  return null;
}
