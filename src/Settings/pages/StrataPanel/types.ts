// The shapes of what Strata's page reads from the server (/api/strata and its lookups).
import type { StrataStatus } from "../../../../shared/strata";

/** file, done, total, rate: the file downloading now, its bytes here and in all, and bytes a second. */
export interface Job {
  family: string;
  model: string;
  phase: "running" | "paused" | "done" | "error";
  line: string;
  pct: number | null;
  file: string;
  done: number;
  total: number;
  rate: number;
  /** Which of the model's files this is, the bytes of all of them here, and the whole download (0: not known). */ nth?: number;
  allDone?: number;
  allTotal?: number;
  log: string[];
  error: string;
}
export interface Install {
  phase: "idle" | "running" | "done" | "error";
  log: string[];
  error: string;
  command: string;
  canRun: boolean;
}
/** One model of Strata's catalog. fit: Strata's word for this computer (fits, tight, slower, disk). */
export interface Model {
  family: string;
  familyTitle: string;
  model: string;
  id: string;
  about: string;
  sizeGb: number;
  fit: string;
  fitWords: string;
  installed: boolean;
  recommended: boolean;
  experimental: boolean;
}
export interface Info {
  installed: boolean;
  version: string;
  running: boolean;
  serving: string[];
  url: string;
  managed: boolean;
  gpu: { name: string; memGb: number } | null;
  /** The context the running model was started with (0: none running), and the one the settings ask for. */
  context: number;
  wanted: number;
  models: { id: string; problem: string; family: string; model: string }[];
  catalog: Model[];
  catalogWhole: boolean;
  last: string;
  job: Job | null;
  install: Install;
  /** When the running model is stopped if nobody uses it until then (0: it isn't), and after how many minutes unused that is. */
  stopsAt: number;
  idle: number;
  /** Builds others made, on Hugging Face (uncensored ones), and those got already. */
  suggested: { repo: string; title: string; about: string }[];
  customs: { label: string; repo: string; file: string }[];
  /** What it's doing, as every view says it (shared/strata.ts). */
  status: StrataStatus;
}
/** A model file of a Hugging Face repository (server/strata-hf.ts): its size's name, its bytes, the name Strata will
 *  list it as, and whether it's here already. */
export interface HfFile {
  file: string;
  size: number;
  quant: string;
  label: string;
  here: boolean;
}
export interface Plan {
  family: string;
  model: string;
  title: string;
  sizeGb: number;
  download: string;
  warnings: string[];
}
