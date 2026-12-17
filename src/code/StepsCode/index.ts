// Code mode: one thing the Claude Code harness did in an answer, as a step of the trail (Trail.tsx) that opens to show
// what it did: the command and what came back, the change to a file line by line, the to-do list, the question asked.
//
// The parts: StepsCode (a step), StepMore (what it shows opened), StepsOutput, StepsChange (with useColours),
// StepsChecklist, ShotThumb, and for a whole answer StepsSummary and StepsFiles; step-kinds holds what they share.

export { StepsCode } from "./StepsCode";
export { stepStays } from "./step-kinds";
export { StepsOutput } from "./StepsOutput";
export { StepsChecklist } from "./StepsChecklist";
export { StepsSummary } from "./StepsSummary";
export { StepsFiles } from "./StepsFiles";
