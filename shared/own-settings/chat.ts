// The settings of chats a chat may read and change (the model a new chat starts with, helpers and the like).
import type { SettingDef } from "./types";

export const CHAT: SettingDef[] = [
  // ---- Chat ----
  {
    id: "chat.defaultModel",
    title: "Model a new chat starts with",
    place: "Chat",
    index: "Model a new chat starts with",
    where: "server",
    path: "ai.defaultModel",
    kind: "model",
    risk: "changes Archmarshal",
    about: "The model a new chat starts with (none: the first that can use tools).",
  },
  {
    id: "chat.helpers",
    title: "Helpers at once for a model on this computer",
    place: "Chat",
    index: "Model a new chat starts with",
    where: "server",
    path: "ai.localHelpers",
    kind: "choice",
    choices: [
      [1, "1: one after another"],
      [2, "2 at the same time"],
      [3, "3 at the same time"],
      [4, "4 at the same time"],
      [6, "6 at the same time"],
      [8, "8 at the same time"],
    ],
    risk: "changes Archmarshal",
    about:
      "How many helpers a local model may have at work at once in code mode (more needs the memory, and a server set to answer several).",
  },
  {
    id: "chat.ollamaContext",
    title: "Context for Ollama models",
    place: "Chat",
    index: "Context for Ollama models",
    where: "server",
    path: "ai.numCtx",
    kind: "choice",
    choices: [
      [4096, "4,096"],
      [8192, "8,192"],
      [16384, "16,384"],
      [32768, "32,768"],
      [65536, "65,536"],
      [131072, "131,072"],
    ],
    unit: "tokens",
    risk: "changes Archmarshal",
    about: "The context asked of Ollama for every chat with one of its models, in tokens.",
  },
  {
    id: "chat.suggestNext",
    title: "Suggest what I might write next",
    place: "Chat",
    index: "Suggest what I might write next",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "After an answer, the empty message box shows what the person would likely write next (Tab takes it): one short extra request per answer.",
  },
  {
    id: "chat.instructions",
    title: "Anything it should always know or do",
    place: "Chat",
    index: "Anything it should always know or do",
    where: "server",
    path: "ai.instructions",
    kind: "text",
    most: 4000,
    risk: "changes Archmarshal",
    about:
      "What every chat is told about the person and how to answer (the person's standing instructions). Changing it replaces the whole text.",
  },
  {
    id: "chat.alerts",
    title: "Tell me when a chat needs me",
    place: "Chat",
    index: "Tell me when a chat needs me",
    where: "browser",
    kind: "choice",
    choices: [
      ["off", "Not at all"],
      ["app", "In the window"],
      ["desktop", "In the window and on the desktop"],
    ],
    risk: "changes Archmarshal",
    about:
      "How the person is told that a chat finished, asks something or wants an OK. Turning it off is theirs to choose; the asking in the chat itself stays.",
  },
];
