// The shapes of what Ollama's page reads from the server (/api/ollama and its library lookups).

export interface Pull {
  name: string;
  status: string;
  total: number;
  completed: number;
  error?: string;
  done: boolean;
}
export interface Install {
  phase: "idle" | "running" | "done" | "error";
  log: string[];
  error: string;
  command: string;
  canRun: boolean;
}
export interface Info {
  installed: boolean;
  running: boolean;
  version: string;
  gpu: { name: string; memGb: number; unified?: boolean } | null;
  url: string;
  models: { name: string; size: number; params: string; quant: string; loaded: boolean }[];
  pulls: Pull[];
  install: Install;
  /** Its address is another computer's: nothing here starts or installs it. */ remote?: boolean;
}
export interface Rec {
  model: string;
  tag: string;
  sizeGb: number;
  context: string;
  caps: string[];
  description: string;
}
export interface Lib {
  name: string;
  description: string;
  caps: string[];
  sizes: string[];
  downloads: number;
  cloudOnly: boolean;
}
export interface Tag {
  name: string;
  sizeGb: number;
  context: string;
}
