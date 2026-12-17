// Starting a loop (POST /api/loop/start): a new chat of the project in a copy of its own, and its limits checked.
import type { LoopStart, LoopState } from "../../shared/loop";
import { LOOP_DEFAULTS } from "../../shared/loop";
import { findModel } from "../ai";
import { canCode } from "../code/harness";
import { newProjectChat, readProject } from "../projects";
import { readChat, readSettings, writeChat } from "../store";
import { cutTo, type Entry } from "./base";
import { start } from "./drive";
import { entries, save } from "./state";

const num = (v: unknown, min: number, max: number, or: number) =>
  Number.isFinite(Number(v)) && v !== null && v !== "" && v !== undefined
    ? Math.max(min, Math.min(max, Math.round(Number(v))))
    : or;

/** The limits and the judges, as a start or a change gives them; a string: what's wrong. */
export function settings(
  b: any,
  L: Pick<LoopState, "maxRounds" | "maxMinutes" | "judgeEvery" | "judge" | "finalJudge" | "quiet">,
): string {
  for (const k of ["judge", "finalJudge"] as const) {
    if (b?.[k] === undefined) continue;
    if (typeof b[k] !== "string" || (b[k] && !findModel(b[k])))
      return `The model for ${k === "judge" ? "the judge" : "the final verdict"} isn't one that's set up.`;
    L[k] = b[k];
  }
  L.maxRounds = num(b?.maxRounds, 1, 200, L.maxRounds);
  L.maxMinutes = num(b?.maxMinutes, 1, 7 * 24 * 60, L.maxMinutes);
  L.judgeEvery = num(b?.judgeEvery, 1, 20, L.judgeEvery);
  if (typeof b?.quiet === "boolean") L.quiet = b.quiet;
  return "";
}

/** POST /api/loop/start. */
export async function begin(b: LoopStart): Promise<{ status: number; body: object }> {
  const goal = String(b?.text || "")
    .trim()
    .slice(0, 40_000);
  if (!goal) return { status: 400, body: { error: "Say what it should build first." } };
  const project = readProject(String(b?.project || ""));
  if (!project) return { status: 404, body: { error: "That project isn't there (anymore)." } };
  const model = String(b?.model || project.defaults.model || readSettings().ai.defaultModel || ""),
    found = findModel(model);
  if (!found) return { status: 400, body: { error: "Pick a model first." } };
  if (!canCode(found.provider))
    return {
      status: 400,
      body: {
        error: `${found.provider.name} can't work in a folder: Keep going needs a model from your Claude plan, Strata, Ollama (on this computer or another), an Anthropic key or OpenRouter.`,
      },
    };
  const L: LoopState = {
    goal,
    status: "planning",
    items: [],
    rounds: [],
    assumptions: [],
    questions: [],
    maxRounds: LOOP_DEFAULTS.maxRounds,
    maxMinutes: LOOP_DEFAULTS.maxMinutes,
    judgeEvery: LOOP_DEFAULTS.judgeEvery,
    judge: "",
    finalJudge: "",
    quiet: LOOP_DEFAULTS.quiet,
    startedAt: Date.now(),
    workedMinutes: 0,
  };
  const wrong = settings(b, L);
  if (wrong) return { status: 400, body: { error: wrong } };
  let chatId: string;
  // (Refused in plain words when the folder isn't a git repository with a commit: there is nothing to copy, and
  // nowhere to commit the rounds to.)
  try {
    chatId = await newProjectChat(project.id, { model, allow: "loop", place: "worktree", title: cutTo(goal, 60) });
  } catch (err) {
    return {
      status: Number((err as any)?.status) || 500,
      body: {
        error: String((err as Error)?.message || err).replace(
          "so a chat can't get a copy of its own. Start it in the folder itself, or run",
          "and Keep going works in a copy of its own, committing every round. Run",
        ),
      },
    };
  }
  const chat = readChat(chatId);
  if (!chat) return { status: 500, body: { error: "The chat couldn't be made." } };
  const images = (Array.isArray(b.images) ? b.images : [])
    .filter((i) => /^image\/(jpeg|png|webp|gif)$/.test(i?.type) && typeof i?.data === "string" && i.data.length < 8e6)
    .slice(0, 6)
    .map((i) => ({ type: i.type, data: i.data }));
  chat.loop = L;
  if (L.quiet) chat.quiet = true;
  // The ask stands in the chat as the person's own first message. (Only for the page: the model reads it in every
  // round's message, so it isn't in what the model is sent of the conversation.)
  chat.messages.push({ role: "user", text: goal, ...(images.length ? { images } : {}), at: Date.now() });
  writeChat(chat);
  const e: Entry = {
    chatId,
    loop: L,
    mine: {
      model,
      says: [],
      claims: {},
      opens: [],
      ...(images.length ? { images } : {}),
      ...(b.maxRounds !== undefined && b.maxRounds !== null ? { roundsGiven: true } : {}),
    },
    driving: false,
    workSince: 0,
  };
  entries.set(chatId, e);
  save(e);
  start(e);
  return { status: 200, body: { chatId } };
}
