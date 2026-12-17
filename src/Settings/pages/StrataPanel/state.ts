// Strata's page, what its parts share: the state as every view says it, the download under way, which model runs,
// and the actions (each says what went wrong in the page's note).
import type { StrataNow } from "../../../StrataStart";
import { post } from "../../../api";
import type { Info } from "./types";
import { same } from "./words";

/** Runs one of the page's actions: the note cleared, the work done, the lists read again. */
export type Act = (work: () => Promise<unknown>) => Promise<void>;

export function strataState(info: Info, now: StrataNow | null, act: Act, setNote: (s: string) => void) {
  // The state as every view says it; until the first look is back, what the page was loaded with.
  const status = now || info.status,
    st = status.state;
  const job = now?.job ?? info.job,
    working = st === "downloading" || st === "starting",
    paused = st === "paused",
    dl = status.download;
  const isJob = (family: string, model: string) =>
    !!job &&
    (working || paused) &&
    job.model.toLowerCase() === model.toLowerCase() &&
    (!family || !job.family || job.family === family);
  /** The one running: the model Strata says it has loaded. */
  const isOn = (m: { id: string }) => st === "running" && same(status.model, m.id);
  const run = (family: string, model: string) => act(() => post("/api/strata/run", { family, model }));
  const startLast = () => act(() => post("/api/strata/start", {}));
  const stop = () => act(() => post("/api/strata/stop", {}));
  const restart = () => act(() => post("/api/strata/restart", {}));
  const pause = () => act(() => post("/api/strata/pause", {}));
  return {
    info,
    status,
    st,
    job,
    working,
    paused,
    dl,
    isJob,
    isOn,
    act,
    run,
    startLast,
    stop,
    restart,
    pause,
    setNote,
  };
}
/** What the page's parts are given: the state, and what can be done. */
export type Strata = ReturnType<typeof strataState>;
