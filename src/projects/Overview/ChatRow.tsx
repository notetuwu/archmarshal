// One line of a chat in the Overview's list: where it stands, its title, its last message (or what it does), when,
// and its actions (open at the right, rename, delete). A chat's helpers are lines of their own under it.
import type { MouseEvent } from "react";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { Columns2, MessageSquare, Pencil, Trash2 } from "lucide-react";
import type { ChatRun } from "../../../shared/projects";
import { openMenu } from "../../ContextMenu";
import { RunMark, shortAgo } from "../parts";
import { RenameField } from "../Rename";
import { agoWords, type standing, type Sort } from "./helpers";
import type { PChat } from "./types";

/** What the line needs of the Overview: the chat, and how the list stands (its sort, what's open, who's renamed). */
export interface RowProps {
  c: PChat;
  helper?: boolean;
  st: (c: PChat) => ReturnType<typeof standing>;
  activeAt: (c: PChat) => number;
  modelName: (id?: string) => string;
  runs: Record<string, ChatRun>;
  opened: Record<string, number>;
  inSight: Set<string>;
  sort: Sort;
  naming: string;
  setNaming: (id: string) => void;
  onOpen: (chat: string) => void;
  onBeside: (chat: string) => void;
  onRename: (chat: string, title: string) => void;
  del: (c: PChat) => void;
}

/** A chat's right-click menu on the Overview, on its line and its card. */
export const chatMenu = (
  e: MouseEvent,
  c: PChat,
  {
    onOpen,
    onBeside,
    setNaming,
    del,
    runs,
  }: Pick<RowProps, "onOpen" | "onBeside" | "del" | "runs"> & {
    /** (Its line in the list has the field for the new name.) */ setNaming?: RowProps["setNaming"];
  },
) => {
  const state = runs[c.id]?.state,
    busy = state === "working" || state === "waiting";
  const t = (key: string) => i18n.t(key);
  openMenu(e, [
    { icon: MessageSquare, label: t("common:contextMenu.open"), run: () => onOpen(c.id) },
    { icon: Columns2, label: t("projects:overview.openRightTip"), run: () => onBeside(c.id) },
    setNaming && { icon: Pencil, label: t("common:actions.rename"), run: () => setNaming(c.id) },
    "-",
    {
      icon: Trash2,
      label: t("common:actions.delete"),
      off: busy,
      title: busy ? t("projects:overview.busyDeleteTip") : undefined,
      run: () => del(c),
    },
  ]);
};

/** One line of a chat: where it stands, its title, its last message (or what it does), when, and its actions. */
export function ChatRow({
  c,
  helper,
  st,
  activeAt,
  modelName,
  runs,
  opened,
  inSight,
  sort,
  naming,
  setNaming,
  onOpen,
  onBeside,
  onRename,
  del,
}: RowProps) {
  const { t } = useTranslation("projects");
  const s = st(c),
    busy = s.kind === "working" || s.kind === "waiting",
    apart = c.place.kind === "worktree" && !c.place.ended;
  const line =
    s.doing ||
    (c.last
      ? c.last.from === "user"
        ? t("overview.lastYou", { text: c.last.text })
        : c.last.from === "chat"
          ? t("overview.lastChat", { text: c.last.text })
          : c.last.text
      : "");
  const at = sort === "opened" && opened[c.id] ? opened[c.id] : activeAt(c),
    renaming = naming === c.id;
  // (While it's renamed the line is no button: the field is in it.)
  const Line = renaming ? "div" : "button";
  return (
    <div
      className={`pj-ov-line${helper ? " helper" : ""}${renaming ? " naming" : ""}`}
      onContextMenu={(e) => chatMenu(e, c, { onOpen, onBeside, setNaming, del, runs })}
    >
      <Line
        {...(renaming
          ? {}
          : {
              type: "button" as const,
              onClick: () => onOpen(c.id),
              title: helper
                ? t("overview.helperTip", { title: c.title || t("page.newChat") })
                : c.title || t("page.newChat"),
            })}
        className="pj-over-chat"
      >
        <RunMark run={runs[c.id]} unread={s.kind === "new"} />
        <span className="pj-over-main">
          {renaming ? (
            <RenameField
              title={c.title || t("page.newChat")}
              onDone={(n) => {
                setNaming("");
                if (n) onRename(c.id, n);
              }}
            />
          ) : (
            <b>{c.title || t("page.newChat")}</b>
          )}
          {!helper && (
            <small>
              {s.kind !== "done" && <span className={`pj-ov-state ${s.kind}`}>{s.word}</span>}
              {line && (
                <span className="pj-ov-said" title={c.last?.text}>
                  {line}
                </span>
              )}
              {!line && c.model && <span>{modelName(c.model)}</span>}
              {apart && <span>{t("overview.inCopy")}</span>}
            </small>
          )}
        </span>
        <span
          className="row-time"
          title={
            sort === "opened" && opened[c.id]
              ? t("overview.openedTip", { when: agoWords(opened[c.id]) })
              : t("overview.activeTip", { when: agoWords(activeAt(c)) })
          }
        >
          {inSight.has(c.id) ? t("overview.open") : shortAgo(at)}
        </span>
      </Line>
      {!renaming && (
        <span className="pj-ov-acts">
          <button type="button" className="icon-btn" title={t("overview.openRightTip")} onClick={() => onBeside(c.id)}>
            <Columns2 />
          </button>
          <button type="button" className="icon-btn" title={t("common:actions.rename")} onClick={() => setNaming(c.id)}>
            <Pencil />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={busy}
            title={busy ? t("overview.busyDeleteTip") : t("overview.deleteTip")}
            onClick={() => del(c)}
          >
            <Trash2 />
          </button>
        </span>
      )}
    </div>
  );
}
