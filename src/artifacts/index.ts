// A fenced code block in an answer: a small one stays in the text (CodeBlock.tsx); a big one becomes an artifact, a
// card in the answer that opens the code in a panel beside the conversation. A block the model gave a file name is a
// file of the chat's project, and an "edit" block changes one: the files are known to the panel by name, a page's
// preview takes its stylesheets, scripts and data from them, and its links lead from one page to the next. Nothing
// is stored for any of this: it is read out of the answers' Markdown each time they are drawn.
//
// The folder: what the chat shares with the artifacts (host.ts), reading files and edits out of the Markdown
// (names.ts, project.ts), the cards in the answer (Fence.tsx, ArtifactCard.tsx, EditCard.tsx), the panel beside the
// conversation (ArtifactPanel.tsx, FilePanel.tsx and their parts) and the preview of a page (page.ts, follow.ts).
export {
  ARTIFACT_LINES,
  ARTIFACT_WIDE,
  Artifacts,
  fileKey,
  type ArtifactHost,
  type EditDone,
  type OpenHow,
  type PanelShow,
  type Project,
  type ProjectFile,
} from "./host";
export { isPage } from "./names";
export { projectOf } from "./project";
export { sameProject } from "./same";
export { Fence } from "./Fence";
export { FilePanel } from "./FilePanel";
