// The settings a fresh copy starts with, the contexts Strata offers, and the small cleaners for strings and addresses.
import { DEFAULT_THEME } from "../../shared/theme";
import type { Settings } from "../../shared/types";

/** The contexts a Strata model can be started with (Settings → Local models → Strata). These are the
 *  ones offered as buttons; any size between the two limits below can be typed. Qwen4-35B-A3B is made for 1,048,576
 *  by its model card; Strata 0.2.29 takes 256k as what it was trained on and adds rope scaling past that (which of
 *  the two is right isn't settled), and people report it getting vaguer past 256k. */
export const STRATA_CTX = [32768, 65536, 131072, 262144, 524288, 1048576];
export const STRATA_CTX_MIN = 4096,
  STRATA_CTX_MAX = 8388608;
export const DEFAULTS: Settings = {
  ai: {
    ollamaUrl: "http://127.0.0.1:11434",
    strataUrl: "http://127.0.0.1:8080",
    strataModel: "",
    strataCtx: 131072,
    strataEffort: "high",
    codeEffort: "high",
    strataIdle: 0,
    strataRate: 0,
    autoStart: { ollama: true, strata: false },
    findLocal: true,
    servers: [],
    keys: {},
    defaultModel: "",
    numCtx: 16384,
    localHelpers: 1,
    instructions: "",
    geminiProject: "",
  },
  // The trip planner at its usual address, with what it had before apps were a list. Others are added in Settings.
  apps: [
    { url: "http://127.0.0.1:5173", enabled: true, grants: { models: true, gmail: true, drive: true, cloud: true } },
  ],
  games: { on: false, stop: false, extra: [], not: [] },
  mail: { cloud: false, signatures: {} },
  theme: DEFAULT_THEME,
  // (A new chat, as it always opened.)
  start: { show: "new", project: "", app: "" },
};

export const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const url = (v: unknown, fallback: string) => {
  const s = str(v).replace(/\/+$/, "");
  return /^https?:\/\/[^\s]+$/.test(s) ? s : fallback;
};
