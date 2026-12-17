// Making a new chat of a project from its tab: with its first message (in the folder, or in a separate copy), or by the
// server itself (Keep going). The Overview's new chat becomes a tab of its own, and the Overview gets a new one.
import { useRef, type RefObject } from "react";
import type { CodeAllow } from "../../../shared/code";
import { post } from "../../api";
import { addTab, groupOf, type Space } from "../../code/space";
import { HOME } from "./types";

export function useCreate({
  projectId,
  homeDraft,
  setHomeDraft,
  drafts,
  setMade,
  setSpace,
  refresh,
}: {
  projectId: string;
  homeDraft: string;
  setHomeDraft: (key: string) => void;
  drafts: RefObject<number>;
  setMade: (f: (now: Record<string, string>) => Record<string, string>) => void;
  setSpace: (f: (s: Space) => Space) => void;
  refresh: () => void;
}) {
  /** A new chat is made, with its first message: in the folder, or in a separate copy. The Overview's becomes a tab
   *  of its own, and the Overview gets a new one to start. */
  const create = (key: string) => async (place: "folder" | "worktree", m: string, allow?: CodeAllow) => {
    const r = await post<{ chatId: string }>(`/api/projects/${projectId}/chats`, {
      model: m,
      place,
      ...(allow ? { allow } : {}),
    });
    setMade((now) => ({ ...now, [key]: r.chatId }));
    if (key === homeDraftNow.current) {
      setHomeDraft(`new-${++drafts.current}`);
      setSpace((s) => addTab(s, { path: key }, { group: groupOf(s, HOME)?.id }));
    }
    refresh();
    return r.chatId;
  };
  /** A new chat was made by the server itself (Keep going): the tab that asked for it becomes that chat's. */
  const started = (key: string) => (chatId: string) => {
    setMade((now) => ({ ...now, [key]: chatId }));
    if (key === homeDraftNow.current) {
      setHomeDraft(`new-${++drafts.current}`);
      setSpace((s) => addTab(s, { path: key }, { group: groupOf(s, HOME)?.id }));
    }
    refresh();
  };
  const homeDraftNow = useRef(homeDraft);
  homeDraftNow.current = homeDraft;
  return { create, started };
}
