// Source control, in code mode's side bar (the Source control tab, CodeSpace/SidePanes.tsx), as VS Code's Source Control view:
// - At the top, the branch (a click opens the branch picker; beside it what's to pull ↓ and to push ↑) and a ⋯ menu
//   with pull, push, fetch, sync, stash and the branch actions.
// - The message box ("Message"; Ctrl+Enter commits) and the Commit button with its menu (Commit, Commit (Amend),
//   Commit & Push, Commit & Sync). With nothing to commit it offers what's next: "Sync Changes 2↓ 1↑", or "Publish
//   Branch" for a branch the remote doesn't have yet.
// - The files: Merge changes (conflicts), Staged changes and Changes, each folding, with buttons on a row's hover to
//   open the file, throw its changes away (asking first), stage (+) or unstage (−), and the same for the whole group.
//   A click on a row shows what changed. A commit takes what's staged, or every change when nothing is (smart commit).
// - Under them, the history (history/): the commit graph, its height dragged at its upper edge and kept.
// - Review changes (ScanEye, in the bar and the commit menu): a model reads what a commit would take and lists what
//   looks wrong, each a way to its line; it can be stopped while it works (server/code/gitdo/: review).
// What git does is the server's (server/code/gitdo/); what it changes comes back by itself through the folder's
// watcher (gitN), and is read again right after each doing too. What worked is said in a toast, what failed under the
// message box in git's own words.
// Another folder of a project (FolderSection.tsx) shows the same as two parts that fold, under its tree.
// The parts: GitPanels.tsx reads the state and runs git; Changes.tsx and its pieces (ChangesBar, CommitBox, Review,
// ChangeGroups, Group, MoreMenu, CommitMenu) are the top; history/ is the graph and the timeline; branches/ is the
// branch picker. common.ts holds what they share. The look is in ../css/git*.css.
export { GitPanels } from "./GitPanels";
