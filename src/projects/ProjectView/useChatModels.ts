// Each chat of a project has its own model: the one it was started with, until another is picked for it on the page
// (kept in the browser, by project).
import { useState } from "react";
import type { ModelList } from "../../../shared/types";
import { kept, type PChat } from "./types";

export function useChatModels({
  projectId,
  models,
  model,
  defaultModel,
  byId,
  chatOf,
}: {
  projectId: string;
  models: ModelList;
  model: string;
  /** What a new chat of the project starts with, when the project says. */
  defaultModel?: string;
  byId: Map<string, PChat>;
  chatOf: (key: string) => string;
}) {
  // Each chat has its own model: the one it was started with, until another is picked for it here.
  const [picked, setPicked] = useState<Record<string, string>>(
    () => kept<Record<string, string>>(`portal-pj-models:${projectId}`) || {},
  );
  const able = (m?: string) => !!m && models.models.some((x) => x.id === m);
  const modelOf = (key: string) =>
    [picked[chatOf(key) || key], chatOf(key) ? byId.get(chatOf(key))?.model : defaultModel, model].find(able) || model;
  const pick = (key: string, m: string) =>
    setPicked((p) => {
      const next = { ...p, [chatOf(key) || key]: m };
      localStorage.setItem(`portal-pj-models:${projectId}`, JSON.stringify(next));
      return next;
    });
  return { able, modelOf, pick };
}
