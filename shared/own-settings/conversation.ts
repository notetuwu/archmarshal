// The settings of conversation mode a chat may read and change (its model, manner, pauses).
import { ADDRESS_MOST, MANNERS, OWN_MOST } from "../manner";
import type { SettingDef } from "./types";

export const CONVERSATION: SettingDef[] = [
  {
    id: "talk.model",
    title: "Model for conversation",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "model",
    risk: "changes Archmarshal",
    about: "The model the person talks with in conversation mode (none: the chat's own model).",
  },
  {
    id: "talk.listenAlways",
    title: "Listen all the time",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "In conversation mode the microphone stays on and hears when the person starts and stops talking. Off: they hold a key or click to talk.",
  },
  {
    id: "talk.deafWhileSpeaking",
    title: "Don't listen while it speaks",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "For open speakers: while a reply is spoken the microphone isn't listened to, so it can't hear itself; the person interrupts with a key or a click.",
  },
  {
    id: "talk.manner",
    title: "Manner",
    place: "Conversation mode",
    index: "Manner of the conversation",
    where: "browser",
    kind: "text",
    most: 40,
    risk: "changes Archmarshal",
    about: `How conversation mode sounds: its tone, wit and brevity, never what it may do. One of the presets (${MANNERS.map((m) => `${m.name}: ${m.about.replace(/\.$/, "")}`).join("; ")}) or one of the user's own by its name (talk.ownManners).`,
  },
  {
    id: "talk.callMe",
    title: "How it addresses me",
    place: "Conversation mode",
    index: "Manner of the conversation",
    where: "browser",
    kind: "text",
    most: ADDRESS_MOST,
    risk: "changes Archmarshal",
    about:
      'What conversation mode calls the user now and then, in every manner: a name, or a word like "sir" (empty: nothing).',
  },
  {
    id: "talk.mannerWords",
    title: "The words of my own manner",
    place: "Conversation mode",
    index: "Manner of the conversation",
    where: "browser",
    kind: "text",
    most: OWN_MOST,
    risk: "changes Archmarshal",
    about:
      "The instructions of the user's own manner in use: how it sounds (tone, how brief, how it confirms), in a few sentences; changing it replaces them. With a preset in use, a manner of the user's own is made from these words (named after the preset, \"mine\") and used.",
  },
  {
    id: "talk.ownManners",
    title: "My own manners",
    place: "Conversation mode",
    index: "Manner of the conversation",
    where: "browser",
    kind: "info",
    readOnly: true,
    risk: "changes Archmarshal",
    about:
      "The names of the user's own manners, separated by semicolons. They make, rename and delete them in Settings.",
  },
  {
    id: "talk.tidy",
    title: "Tidy what I say",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      'In conversation mode, "um", "uh", "äh" and a word said twice at once are left out of what\'s sent. Off: sent word for word. Dictation into the message box is always word for word.',
  },
  {
    id: "talk.wait",
    title: "Pause before it answers",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "choice",
    choices: [
      ["quick", "Quick"],
      ["normal", "Normal"],
      ["patient", "Patient"],
    ],
    risk: "changes Archmarshal",
    about:
      "How long a pause sends what the user said in conversation mode: Quick (about half a second after a sentence), Normal (about a second), Patient (about two, for thinking aloud). When it answers before they've finished, make it more patient.",
  },
  {
    id: "talk.replies",
    title: "Replies",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "choice",
    choices: [
      ["always", "Always"],
      ["needed", "When needed"],
      ["rarely", "Rarely"],
    ],
    risk: "changes Archmarshal",
    about:
      'What conversation mode replies to: everything the user says; only what needs a reply (it doesn\'t say "Done" for something they can see); or rarely (only a question, an OK it needs, something that failed).',
  },
];
