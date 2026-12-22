// Projects in the frame: the one shown and the one kept loaded for a conversation, opening one (with a chat or a
// file of it), and making, renaming and removing them.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import type { CodeInfo } from "../../shared/code";
import type { ProjectSummary } from "../../shared/projects";
import type { ChatSummary } from "../../shared/types";
import { askConfirm } from "../Ask";
import { api, post } from "../api";
import { projectLeft, projectOpened } from "../projects/openOnes";
import { useProjects } from "../projects/runs";
import { talkingChats } from "../voice/Talk";
import type { View } from "./types";

export function useProjectSlots({
  talking,
  chats,
  refreshChats,
  view,
  setView,
  goRef,
  freshChat,
}: {
  talking: ReadonlySet<string>;
  chats: ChatSummary[];
  refreshChats: () => unknown;
  view: View;
  setView: Dispatch<SetStateAction<View>>;
  goRef: MutableRefObject<(v: View) => void>;
  freshChat: () => void;
}) {
  const { t } = useTranslation("common");
  // Loaded behind the one shown: the project shown before it, so going between two is at once and nothing typed or
  // scrolled is lost; and one with a chat in conversation mode, as the chat is (see useChatSlot).
  const [behind, setBehind] = useState<string[]>([]);
  // Projects: the one opened last stays loaded behind the other views, like the chat; a chat of it to bring to the
  // front, "new chat" asked for from the left bar, and the chat in front there (the left bar marks it).
  const [projectId, setProjectId] = useState("");
  const [projectShow, setProjectShow] = useState<{ chat?: string; file?: string; tab?: string; n: number } | null>(
    null,
  );
  const projectNow = useRef(projectId);
  projectNow.current = projectId;
  /** The open chat, when it works in a folder and isn't in a project: it can become one (the left bar offers it). */
  const [canBeProject, setCanBeProject] = useState("");
  const openProject = useCallback((id: string, chat?: string, file?: string, tab?: string) => {
    const was = projectNow.current;
    if (was !== id)
      setBehind((all) => {
        const talks = [...talkingChats()].map((c) => byChatNow.current.get(c)?.project);
        return [was, ...all.filter((p) => p !== was && talks.includes(p))].filter((p) => p && p !== id);
      });
    projectOpened(id);
    setProjectId(id);
    if (chat || file || tab)
      setProjectShow((was) => ({
        ...(chat ? { chat } : {}),
        ...(file ? { file } : {}),
        ...(tab ? { tab } : {}),
        n: (was?.n || 0) + 1,
      }));
    // (Another project without a chat to show: one meant for the last one isn't shown in it.)
    else setProjectShow((was) => (was && id !== projectNow.current ? null : was));
    setView({ kind: "project", id });
  }, []);
  const shown = view.kind === "project" ? view.id : "";
  useEffect(() => {
    if (!shown) return;
    const leave = () => projectLeft(shown);
    addEventListener("pagehide", leave);
    return () => {
      removeEventListener("pagehide", leave);
      leave();
    };
  }, [shown]);
  const pj = useProjects((chat, project) => {
    if (project) openProject(project, chat);
    else goRef.current({ kind: "chat", id: chat });
  });
  const byChatNow = useRef(pj.byChat);
  byChatNow.current = pj.byChat;
  // (The conversation ended: what was kept for it is let go.)
  useEffect(() => {
    const talks = [...talking].map((c) => pj.byChat.get(c)?.project),
      keep = behind.filter((p, i) => !i || talks.includes(p));
    if (keep.length < behind.length) setBehind(keep);
  }); // (every render: `talking` is the same set, changed in place)
  // (A chat at work that the list doesn't have, nor a project: one another chat started, server/own/chats/.)
  const unlisted = Object.keys(pj.runs)
    .filter((id) => !pj.byChat.has(id) && !chats.some((c) => c.id === id))
    .join("|");
  useEffect(() => {
    if (unlisted) refreshChats();
  }, [unlisted, refreshChats]);
  /** "New project": the folder is picked, and the project is made and shown. */
  const [pickingFolder, setPickingFolder] = useState<string[] | null>(null);
  const newProject = () => {
    api<CodeInfo>("/api/code").then(
      (i) => setPickingFolder(i.recent || []),
      () => setPickingFolder([]),
    );
  };
  const [projectNote, setProjectNote] = useState("");
  const makeProject = async (folder: string) => {
    setPickingFolder(null);
    try {
      const p = await post<{ id: string }>("/api/projects", { folder });
      pj.refresh();
      openProject(p.id);
    } catch (e) {
      setProjectNote(t("app.projectFailed", { error: (e as Error).message }));
      setTimeout(() => setProjectNote(""), 8000);
    }
  };
  const deleteProject = async (p: ProjectSummary) => {
    if (
      !(await askConfirm({
        ask: t("app.removeProjectConfirm", { name: p.name }),
        ok: t("actions.remove"),
        danger: true,
      }))
    )
      return;
    await api(`/api/projects/${p.id}`, { method: "DELETE" }).catch(() => {});
    if (projectId === p.id) {
      setProjectId("");
      if (view.kind === "project") setView({ kind: "chat", id: null });
    }
    pj.refresh();
    refreshChats();
  };
  const shownProject = pj.projects.find((p) => p.id === projectId);
  /** The open chat became a project (it moved there): shown in it, and the main chat starts afresh. */
  const becameProject = (id: string, chat?: string) => {
    pj.refresh();
    setCanBeProject("");
    freshChat();
    openProject(id, chat);
  };
  /** "Make it a project" in the left bar, for a chat that works in a folder. */
  const makeFromChat = async (chat: string) => {
    try {
      const p = await post<{ id: string }>("/api/projects", { fromChat: chat });
      becameProject(p.id, chat);
    } catch (e) {
      setProjectNote(t("app.makeProjectFailed", { error: (e as Error).message }));
      setTimeout(() => setProjectNote(""), 8000);
    }
  };
  const renameProject = async (id: string, name: string) => {
    await api(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }).catch(() => {});
    pj.refresh();
  };
  return {
    pj,
    projectId,
    projectShow,
    shownProject,
    behind,
    canBeProject,
    setCanBeProject,
    openProject,
    pickingFolder,
    setPickingFolder,
    newProject,
    makeProject,
    deleteProject,
    projectNote,
    becameProject,
    makeFromChat,
    renameProject,
  };
}
