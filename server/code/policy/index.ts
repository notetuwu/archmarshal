// What a chat in "Keep going" (CodeAllow "loop", shared/loop.ts) may do without asking. It runs unattended in a copy of
// its own, so the usual work there is never asked: reading, changing files, the project's own tools (package managers,
// node, python, cargo, build and test runners), git that stays on this computer, starting the app here. Anything that
// leaves the copy or this computer, or changes the computer itself, is asked first, and the run waits for the answer.
// Claude Code's own judgement of that doesn't run with a local model, so this is ours.
//
// It is a reading of the command's text, not a sandbox: a program of the project (node -e "…", npm test, ./build.sh)
// can do whatever its code does, as it could when the person runs it themselves; and a link inside the copy that
// points outside it isn't seen. What it does see: every program named in a command (through &&, ;, |, bash -c,
// cmd /c, powershell -c, find -exec, xargs), every path and address given to them, every redirect. What it can't read
// with certainty ($(…), backticks, a variable in a path, a program it doesn't know) is asked.
//
// "Edit automatically" (CodeAllow "edits") is judged here too, more loosely (`attended`): the person is at the chat and
// it works in the project's own folder, so it is asked only what is risky, as Claude Code's own auto mode does. There
// reading goes anywhere but where keys and sign-ins are kept; the web may be read (searching, fetching, git fetch and
// pull, gh's looks); a command inside a command ($(…)) is read as the command it is; and a value only known when it
// runs ($NAME) is fine for a program that reads or is the project's own tool. Still asked there: sending or publishing
// (git push, a POST to another computer, deploys), throwing away work that isn't committed (git reset --hard, git
// clean, git checkout .), changing anything outside the chat's folders or the computer itself, administrator rights,
// ending programs by name, opening windows, and a program it doesn't know.
//
// All of it is pure (nothing is run or read from disk): tests/policy.test.ts.
//
// The parts: types.ts (what it's given and answers), paths.ts (where a path lies), parse*.ts (a command's text as
// words and parts), words.ts (programs by what they do), judge.ts and judge-text.ts (the answers), part.ts and
// command.ts (one part of a command), program.ts with wrappers.ts, readers.ts, git.ts, net.ts, shells.ts,
// packages.ts and runner.ts (one program), plan.ts (plan mode), ends-others.ts (ending programs by name).
export { endsOthers } from "./ends-others";
export { judge, judgeCommand, judgeLook } from "./judge";
export { isLocalUrl } from "./paths";
export type { PolicyCtx, Verdict } from "./types";
