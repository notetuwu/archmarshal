// A project's automations (shared/automations.ts, server/src/automations/), opened from the project's menu, the palette
// or, once there is one, the button in the project's head.
//   store.ts              what the server says, shared by the button and the dialog; the requests
//   words.ts              what starts one, what a step does and how a run went, in words
//   useAutomations.ts     whether the dialog is open, and the palette's command for it
//   AutomationsButton.tsx the button in the head
//   AutomationsDialog.tsx the dialog: the list (AutomationRow.tsx), or one being written (AutomationForm.tsx)
//   StartFields.tsx, StepFields.tsx, fields.tsx   the form's parts
export { AutomationsButton } from "./AutomationsButton";
export { AutomationsDialog } from "./AutomationsDialog";
export { useAutomations } from "./useAutomations";
