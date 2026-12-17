// A project's tests as a step (shared/tests.ts, server/code/tests/). The head of a project's page has a button for
// them once a command is set (TestsButton): it opens to the last run and runs them again; the palette's "Run the
// project's tests" does the same. Under an answer that changed files, one quiet line says how they went (TestsLine),
// drawn as a step of the trail: it opens to the command and what it printed, and when they failed it offers to send
// the end of that to the chat. The command and the rest are set in a dialog (TestsDialog), from the project's menu.
//   store.ts        — what the server says, shared by every view of it; runTests starts a run by hand
//   words.ts        — what a run says on its line
//   TestRunLine.tsx — one run as a step of the trail
//   TestsLine.tsx   — under an answer
//   TestsButton.tsx — the button in the project's head
//   TestsDialog.tsx — the settings
export { reloadTests, runTests, useTests } from "./store";
export { TestRunLine } from "./TestRunLine";
export { TestsLine } from "./TestsLine";
export { TestsButton } from "./TestsButton";
export { TestsDialog } from "./TestsDialog";
