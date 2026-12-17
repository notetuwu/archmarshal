// Writing an email (MailCompose.tsx): a new one, a reply, a forward, or a draft that's continued, kept under Gmail's
// Drafts while it's written, with the model's help and the chat's mail tools reaching it.
//   types.ts           — the draft, the files, the handle of the chat's tools
//   html.ts            — the message box's words as HTML and back, the signature
//   useDraft.ts        — the email's state, and saving it under Drafts
//   useComposeAi.ts    — the model writing into the message box
//   useComposeDesk.ts  — what the chat's mail tools read, change and send
//   useSending.ts      — send, close, discard
//   usePictures.ts, PictureFrame.tsx — pictures in the text, and resizing one
//   useFileDrag.ts, DropVeil.tsx — files dragged over the window
//   ComposeTop, ComposeFields, FormatBar, ComposeFiles, ComposeAi, ComposeFoot — the window's parts, top to bottom
//   Addresses.tsx      — a field for addresses that suggests people
export { MailCompose } from "./MailCompose";
export { emptyDraft, type ComposeHandle, type Draft, type Kept } from "./types";
