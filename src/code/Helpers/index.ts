// The helpers of a chat in code mode (the harness's Task tool), as Claude Code shows its agents: a pill in the message
// box that says how many there are, and a map that opens from it. The chat is at the left, each helper at the right
// with how long it took and how many tokens it used; a click on a helper shows what it reported, what it was told and
// the steps it took. In the answer, each helper is a card of its own (HelperStep): what it's called, what it was told,
// and what it's doing right now, as Claude Code's VS Code extension shows its agents.
export {
  HelperMapHost,
  helperCard,
  helpersOf,
  isHelper,
  ofHelper,
  useHelperMap,
  type Helper,
  type HelperMapValue,
} from "./model";
export { HelpersPill } from "./HelpersPill";
export { HelperStep } from "./HelperStep";
