// Settings → Web search, the steps SearXNG goes through (Docker installed, running, SearXNG downloaded, running,
// answering), what the server says of it, and each step's state.

export interface Info {
  installed: boolean;
  running: boolean;
  answering: boolean;
  container: string;
  docker: "missing" | "stopped" | "ok";
  url: string;
  busy: boolean;
  platform: string;
  job: {
    action: "install" | "start" | "uninstall";
    step: string;
    stage?: string;
    done: boolean;
    error?: string;
  } | null;
}
export type StepState = "done" | "active" | "todo" | "error";
export const STEPS = [
  { stage: "docker-install", label: "searxng.steps.dockerInstalled", hint: "searxng.steps.dockerInstalledHint" },
  { stage: "docker-start", label: "searxng.steps.dockerRunning", hint: "searxng.steps.dockerRunningHint" },
  { stage: "pull", label: "searxng.steps.downloaded", hint: "searxng.steps.downloadedHint" },
  { stage: "run", label: "searxng.steps.running", hint: "searxng.steps.runningHint" },
  { stage: "wait", label: "searxng.steps.answering", hint: "searxng.steps.answeringHint" },
];

/** Each step's state: from what's there now, or while a set-up or start runs, from where it has got to. */
export function stepStates(s: Info): StepState[] {
  const there = [s.docker !== "missing", s.docker === "ok", !!s.container, s.running, s.answering];
  const job = s.job,
    at = job && job.action !== "uninstall" ? STEPS.findIndex((x) => x.stage === job.stage) : -1;
  if (job && !job.done && at >= 0)
    return STEPS.map((_, i) => (i < at ? "done" : i === at ? "active" : there[i] ? "done" : "todo"));
  if (job?.done && job.error && at >= 0) return STEPS.map((_, i) => (i < at ? "done" : i === at ? "error" : "todo"));
  return there.map((t) => (t ? "done" : "todo"));
}
