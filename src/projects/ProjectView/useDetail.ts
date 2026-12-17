// The project as the server keeps it (what a new chat starts with, its other folders, what's kept from the model, its
// tests, its office), and changing it; with the folder picker for another folder.
import { useEffect, useState } from "react";
import { DEFAULT_HIDE, type Project, type ProjectSummary } from "../../../shared/projects";
import type { CodeInfo } from "../../../shared/code";
import type { ProjectTests } from "../../../shared/tests";
import { api } from "../../api";

export function useDetail(project: ProjectSummary, refresh: () => void) {
  // What a new chat of the project starts with (its model and mode), when the project says.
  // (And its other folders, and which files are kept from the model.)
  const [detail, setDetail] = useState<Project | null>(null);
  useEffect(() => {
    api<Project>(`/api/projects/${project.id}`)
      .then(setDetail)
      .catch(() => {});
  }, [project.id]);
  const defaults = detail?.defaults || null,
    folders = detail?.folders || project.folders || [],
    hide = detail ? (detail.hide ?? DEFAULT_HIDE) : DEFAULT_HIDE;
  const [note, setNote] = useState("");
  /** Changes the project (its other folders, what's kept from the model). */
  const change = async (what: {
    folders?: Project["folders"];
    hide?: string[] | null;
    tests?: ProjectTests | null;
    office?: Project["office"];
  }) => {
    setNote("");
    try {
      setDetail(await api<Project>(`/api/projects/${project.id}`, { method: "PATCH", body: JSON.stringify(what) }));
      refresh();
      return true;
    } catch (e) {
      setNote((e as Error).message);
      window.setTimeout(() => setNote(""), 9000);
      return false;
    }
  };
  const [picking, setPicking] = useState<string[] | null>(null);
  const addFolder = () => {
    api<CodeInfo>("/api/code").then(
      (i) => setPicking(i.recent || []),
      () => setPicking([]),
    );
  };
  const dropFolder = (path: string) => change({ folders: folders.filter((f) => f.path !== path) });
  return { detail, defaults, folders, hide, note, change, picking, setPicking, addFolder, dropFolder };
}
