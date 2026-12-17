// The terminal drawer's tabs along its bar: each with its icon, name (renamed in place) and chat mark, clicked to the
// front, dragged into another order, closed with its x or a middle click, and a right-click for its menu.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MessageSquare, Server, Terminal as TerminalIcon, X } from "lucide-react";
import { keepOrder } from "./store";
import type { Tabs } from "./useTabs";

/** Where a tab's menu opens, and for which tab. */
export type TabMenuAt = { x: number; y: number; id: string };

export function TabStrip({ d, setTabMenu }: { d: Tabs; setTabMenu: (m: TabMenuAt) => void }) {
  const { t: tr } = useTranslation("projects");
  const { tabs, setTabs, panes, active, renaming, setRenaming, show, close, rename } = d;
  const [drag, setDrag] = useState<{ id: string; before: string | null } | null>(null);
  return (
    <div className="term-tabs" role="tablist" aria-label={tr("drawer.tabsAria")}>
      {tabs.map((t) => {
        const inFront = panes.includes(t.id);
        return (
          <div
            key={t.id}
            role="tab"
            tabIndex={0}
            aria-selected={t.id === active}
            className={`term-tab${t.id === active ? " on" : inFront ? " beside" : ""}${drag?.before === t.id && drag.id !== t.id ? " drop" : ""}${drag?.id === t.id ? " dragging" : ""}`}
            title={tr("drawer.tabTip", { folder: t.kind === "ssh" ? t.title : t.folder })}
            draggable={renaming?.id !== t.id}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", t.id);
              setDrag({ id: t.id, before: null });
            }}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              const i = tabs.indexOf(t);
              const before = e.clientX < r.left + r.width / 2 ? t.id : (tabs[i + 1]?.id ?? "__end");
              if (before !== drag.before) setDrag({ ...drag, before });
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (!drag) return;
              setTabs((ts) => {
                const moving = ts.find((x) => x.id === drag.id);
                if (!moving) return ts;
                const rest = ts.filter((x) => x.id !== drag.id);
                const at = drag.before === "__end" ? rest.length : rest.findIndex((x) => x.id === drag.before);
                const next = [
                  ...rest.slice(0, at < 0 ? rest.length : at),
                  moving,
                  ...rest.slice(at < 0 ? rest.length : at),
                ];
                keepOrder(next);
                return next;
              });
              setDrag(null);
            }}
            onDragEnd={() => setDrag(null)}
            onClick={() => show(t.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.target === e.currentTarget) show(t.id);
              if (e.key === "F2") setRenaming({ id: t.id, text: t.title });
            }}
            onDoubleClick={() => setRenaming({ id: t.id, text: t.title })}
            onContextMenu={(e) => {
              e.preventDefault();
              setTabMenu({
                x: Math.min(e.clientX, window.innerWidth - 230),
                y: Math.min(e.clientY, window.innerHeight - 290),
                id: t.id,
              });
            }}
            onMouseDown={(e) => {
              if (e.button === 1) e.preventDefault();
            }}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.stopPropagation();
                close(t);
              }
            }}
          >
            {t.kind === "ssh" ? <Server /> : <TerminalIcon />}
            {renaming?.id === t.id ? (
              <input
                className="term-rename"
                autoFocus
                value={renaming.text}
                aria-label={tr("drawer.renameAria")}
                maxLength={60}
                onChange={(e) => setRenaming({ id: t.id, text: e.target.value })}
                onClick={(e) => e.stopPropagation()}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") void rename(t.id, renaming.text);
                  if (e.key === "Escape") setRenaming(null);
                }}
                onBlur={() => void rename(t.id, renaming.text)}
              />
            ) : (
              <span className="grow">{t.title}</span>
            )}
            {t.chat && (
              <span
                className={`term-chat${t.chat.busy ? " busy" : ""}`}
                title={tr(t.chat.busy ? "drawer.chatBusy" : "drawer.chatUsed", { chat: t.chat.title })}
              >
                <MessageSquare />
              </span>
            )}
            <span
              className="term-x"
              role="button"
              tabIndex={-1}
              title={tr("drawer.closeTip")}
              aria-label={tr("drawer.closeAria", { title: t.title })}
              onClick={(e) => {
                e.stopPropagation();
                close(t);
              }}
            >
              <X />
            </span>
          </div>
        );
      })}
      {drag && (
        <div
          className={`term-tab-end${drag.before === "__end" ? " drop" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (drag.before !== "__end") setDrag({ ...drag, before: "__end" });
          }}
          onDrop={(e) => {
            e.preventDefault();
            setTabs((ts) => {
              const moving = ts.find((x) => x.id === drag.id);
              if (!moving) return ts;
              const next = [...ts.filter((x) => x.id !== drag.id), moving];
              keepOrder(next);
              return next;
            });
            setDrag(null);
          }}
        />
      )}
    </div>
  );
}
