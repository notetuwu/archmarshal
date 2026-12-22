// Where the person is, told to those who ask: the app in front and the place by name (for what a turn tells the
// model, appViews.ts), the terminal drawer, and the place kept for the next start (start.ts).
import { useEffect, type MutableRefObject } from "react";
import type { ProjectSummary } from "../../shared/projects";
import type { AppInfo, ChatSummary } from "../../shared/types";
import { setFrontApp, setOverlays, setWhere } from "../appViews";
import { reached } from "../backForward";
import { isTest, keepPlace, type Opening } from "../start";
import type { View } from "./types";

export function usePlace({
  view,
  waiting,
  chats,
  projects,
  apps,
  termOpen,
  begun,
}: {
  view: View;
  waiting: Opening | null;
  chats: ChatSummary[];
  projects: ProjectSummary[];
  apps: AppInfo[];
  termOpen: boolean;
  begun: MutableRefObject<boolean>;
}) {
  // Where the person is: kept by this tab and in the address, and (not a test's chat or project, nor one that isn't
  // known yet) as where this browser left off. Settings isn't a place: it's a window over one.
  // Which app is in front, for what a turn tells the model is on screen (appViews.ts).
  useEffect(() => {
    setFrontApp(
      waiting
        ? ""
        : view.kind === "app"
          ? view.id
          : view.kind === "mail"
            ? "mail"
            : view.kind === "drive"
              ? "drive"
              : "",
    );
  }, [view, waiting]);
  // And where the person is, by name, for the model of a turn: "which app am I in?" has an answer (appViews.ts).
  useEffect(() => {
    if (waiting) return;
    setWhere(
      view.kind === "chat"
        ? { kind: "chat", ...(view.id ? { id: view.id, name: chats.find((c) => c.id === view.id)?.title || "" } : {}) }
        : view.kind === "project"
          ? { kind: "project", id: view.id, name: projects.find((p) => p.id === view.id)?.name || "" }
          : view.kind === "app"
            ? { kind: "app", id: view.id, name: apps.find((a) => a.id === view.id)?.name || view.id }
            : view.kind === "drive"
              ? { kind: "app", id: "drive", name: "Drive" }
              : { kind: view.kind },
    );
  }, [view, waiting, chats, projects, apps]);
  useEffect(() => {
    setOverlays({ terminal: termOpen });
  }, [termOpen]);
  // (A project's page says itself which of its tabs is in front: projects/ProjectView/usePage.ts.)
  useEffect(() => {
    if (begun.current && !waiting && view.kind !== "project") reached({ view });
  }, [view, waiting]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!begun.current || waiting) return;
    const title =
      view.kind === "chat" && view.id
        ? chats.find((c) => c.id === view.id)?.title
        : view.kind === "project"
          ? projects.find((p) => p.id === view.id)?.name
          : view.kind === "app"
            ? apps.find((a) => a.id === view.id)?.name
            : "";
    keepPlace(view, title === undefined || isTest(title));
  }, [view, waiting, chats, projects, apps]);
}
