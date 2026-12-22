// The terminals saved to the sidebar, as the sidebar lists them: opened with a click, changed or removed from their
// line (Saved.tsx has the dialog they're made in).
import { useTranslation } from "react-i18next";
import { Pencil, Server, Terminal as TerminalIcon, Trash2 } from "lucide-react";
import type { SavedTerm } from "../../shared/term";
import { openMenu } from "../ContextMenu";

/** The sidebar's list: one line each — its icon (an SSH one wears a server), its name, and whether a session of it
 *  is running; its actions under the pointer. */
export function SavedList({
  saved,
  live,
  onOpen,
  onEdit,
  onDelete,
}: {
  saved: SavedTerm[];
  /** Which saved terminals have a session running (by their id). */ live: Record<string, boolean>;
  onOpen: (t: SavedTerm) => void;
  onEdit: (t: SavedTerm) => void;
  onDelete: (t: SavedTerm) => void;
}) {
  const { t } = useTranslation("common");
  return (
    <div className="side-list terms">
      {saved.map((e) => (
        <div
          key={e.id}
          role="button"
          tabIndex={0}
          className="nav row"
          title={[
            e.kind === "ssh"
              ? t(e.port && e.port !== 22 ? "savedTerms.sshPort" : "savedTerms.ssh", {
                  user: e.user,
                  host: e.host,
                  port: e.port,
                })
              : t("savedTerms.shell"),
            e.folder,
            live[e.id] && t("savedTerms.running"),
          ]
            .filter(Boolean)
            .join("\n")}
          onClick={() => onOpen(e)}
          onContextMenu={(k) =>
            openMenu(k, [
              { icon: TerminalIcon, label: t("contextMenu.open"), hint: "Enter", run: () => onOpen(e) },
              { icon: Pencil, label: t("savedTerms.changeTip"), run: () => onEdit(e) },
              "-",
              { icon: Trash2, label: t("savedTerms.removeTip"), run: () => onDelete(e) },
            ])
          }
          onKeyDown={(k) => {
            if (k.target === k.currentTarget && k.key === "Enter") onOpen(e);
          }}
        >
          {e.kind === "ssh" ? <Server /> : <TerminalIcon />}
          <span className="grow">{e.name}</span>
          {live[e.id] && <span className="dot up" />}
          <span className="row-acts">
            <button
              className="icon-btn"
              title={t("savedTerms.changeTip")}
              onClick={(k) => {
                k.stopPropagation();
                onEdit(e);
              }}
            >
              <Pencil />
            </button>
            <button
              className="icon-btn"
              title={t("savedTerms.removeTip")}
              onClick={(k) => {
                k.stopPropagation();
                onDelete(e);
              }}
            >
              <Trash2 />
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}
