// Code mode: a question the harness asks, with answers to pick from. It's appended to the conversation, at the end of
// the chat, and the chat scrolls to it when the question arrives. An answer picked is sent at once, several with Send;
// writing in the message box instead picks "Other", and Enter sends their own words as the answer. Several questions
// come one after another, and the answers go to the server together.
//
// The parts: useStepsAsk (the state and the sending), AskDock (the box), ask-motion (how it moves), StepsAnswers.

export { useStepsAsk } from "./useStepsAsk";
export { StepsAnswers } from "./StepsAnswers";
