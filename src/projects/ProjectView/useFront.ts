// What's in front on a project's page, for what a turn tells the model of where the person is (appViews.ts): the chat
// in the focused tile (its Overview, or a new chat not sent yet) and the file in front in the code view.
import { useEffect, type RefObject } from "react";
import type { ProjectSummary } from "../../../shared/projects";
import { setProjectFront } from "../../appViews";
import { HOME, type PChat } from "./types";

/** `at`: the tab in front of the focused tile; `atKey`: its key (the Overview's: its new chat's). */
export function useFront({
  project,
  hidden,
  at,
  atKey,
  byId,
  chatOf,
  frontFile,
  tellFront,
}: {
  project: ProjectSummary;
  hidden: boolean;
  at: string;
  atKey: string;
  byId: Map<string, PChat>;
  chatOf: (key: string) => string;
  frontFile: RefObject<string>;
  tellFront: RefObject<() => void>;
}) {
  // (What the model is told stays English.)
  const frontTitle = (key: string) => (key === HOME ? "Overview" : byId.get(chatOf(key))?.title || "New chat");
  tellFront.current = () => {
    if (hidden) return;
    const id = at === HOME ? "" : chatOf(atKey),
      file = frontFile.current;
    setProjectFront({
      id: project.id,
      chat: { id, title: frontTitle(at) },
      ...(file
        ? { file: file.startsWith(project.folder) ? file.slice(project.folder.length).replace(/^[\\/]+/, "") : file }
        : {}),
    });
  };
  useEffect(() => tellFront.current(), [hidden, at, atKey, frontTitle(at)]); // eslint-disable-line react-hooks/exhaustive-deps
}
