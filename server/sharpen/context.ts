// Everything Sharpen tells the model about where a message will be worked on and what it names.
import type { Project } from "../../shared/projects";
import { cut, docsOf, folderFacts, guardOf, rulesOf } from "./folder";
import { namedPaths } from "./paths";
import { namedPlaces } from "./places";

/** Everything Sharpen is told about where the message will be worked on, and what it names. "" when nothing is known. */
export function sharpenContext(text: string, folder: string, project: Project | null): string {
  const parts: string[] = [];
  const guard = guardOf(folder, project);
  if (folder || project) {
    const facts = folder ? folderFacts(folder) : "";
    const rules = folder ? rulesOf(folder, guard, 3500) : "";
    parts.push(
      `Where it will be worked on:\n${project ? `Project: ${project.name}\n` : ""}${facts}${project?.instructions?.trim() ? `\nThe project's standing instructions:\n${cut(project.instructions.trim(), 1200)}` : ""}${rules ? `\n\n${rules}` : ""}`,
    );
  }
  const places = namedPlaces(text, folder);
  for (const p of places) {
    const g = guardOf(p.folder, p.project),
      rules = rulesOf(p.folder, g, 2500),
      docs = docsOf(p.folder);
    parts.push(
      `The message names "${p.said}": the ${p.project ? "project" : "folder"} ${p.name} at ${p.folder}${p.project ? "" : " (beside the person's projects)"}.\n${folderFacts(p.folder, p.name)}${docs ? `\n${docs}` : ""}${rules ? `\n\n${rules}` : ""}`,
    );
  }
  const paths = namedPaths(text, [
    ...(folder ? [{ folder, guard }] : []),
    ...places.map((p) => ({ folder: p.folder, guard: guardOf(p.folder, p.project) })),
  ]);
  if (paths.length)
    parts.push(`Paths the message names, as they are on this computer:\n${paths.map((p) => `- ${p}`).join("\n")}`);
  return cut(parts.join("\n\n---\n\n"), 14_000);
}
