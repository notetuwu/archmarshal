// The chat whose tab was just closed: a toast offers to delete it, with its data, for a few seconds (ClosedToast.tsx).
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { removeTab, type Space } from "../../code/space";
import { api } from "../../api";
import type { PChat } from "./types";

/** What closing a tab needs of the page: the tiles, the chats, whether one works, and what to tell once one's deleted. */
export function useClosed({
  setSpace,
  byId,
  chatOf,
  working,
  refresh,
  onChatsChanged,
}: {
  setSpace: (f: (s: Space) => Space) => void;
  byId: Map<string, PChat>;
  chatOf: (key: string) => string;
  working: (id?: string) => boolean;
  refresh: () => void;
  onChatsChanged?: () => void;
}) {
  const { t } = useTranslation("projects");
  const [closed, setClosed] = useState<{
    id: string;
    title: string;
    copy: boolean;
    error?: string;
    deleting?: boolean;
  } | null>(null);
  const closedTimer = useRef(0);
  const close = (key: string) => {
    setSpace((s) => removeTab(s, key));
    const c = byId.get(chatOf(key));
    // (Not one that's still at work: stopping it comes first.)
    if (!c || working(c.id)) return;
    window.clearTimeout(closedTimer.current);
    setClosed({ id: c.id, title: c.title || t("page.newChat"), copy: c.place.kind === "worktree" && !c.place.ended });
    closedTimer.current = window.setTimeout(() => setClosed(null), 10_000);
  };
  const deleteClosed = async () => {
    if (!closed) return;
    window.clearTimeout(closedTimer.current);
    setClosed({ ...closed, deleting: true });
    try {
      await api(`/api/chats/${closed.id}`, { method: "DELETE" });
      setClosed(null);
      refresh();
      onChatsChanged?.();
    } catch (e) {
      setClosed({ ...closed, error: (e as Error).message });
      closedTimer.current = window.setTimeout(() => setClosed(null), 9000);
    }
  };
  /** Keep: the toast goes, the chat stays. */
  const keep = () => {
    window.clearTimeout(closedTimer.current);
    setClosed(null);
  };
  return { closed, close, deleteClosed, keep };
}
