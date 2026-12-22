// The panel's parts in its bar (the terminals, and what a code view gives: its problems and to-dos), and the place
// where the one in front shows. Each is drawn by the code view into an element of its own, which is put in here.
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { setPanel, type PanelFront, type PanelTab } from "../panel";

export function PartTabs({ front, tab }: { front: PanelFront | null; tab: PanelTab }) {
  const { t } = useTranslation("projects");
  // (Only the terminals: their own tabs say it.)
  if (!front) return null;
  const parts = [...front.parts, { id: "terminal" as const, name: t("drawer.terminal"), tip: "Ctrl+`", badge: 0 }];
  return (
    <div className="panel-tabs" role="tablist" aria-label={t("drawer.partsAria")}>
      {parts.map((p) => (
        <button
          key={p.id}
          type="button"
          role="tab"
          aria-selected={p.id === tab}
          className={`panel-tab${p.id === tab ? " on" : ""}`}
          title={p.tip}
          onClick={() => setPanel({ tab: p.id })}
        >
          {p.name}
          {p.badge > 0 && <b>{p.badge > 99 ? "99+" : p.badge}</b>}
        </button>
      ))}
    </div>
  );
}

export function PartSlot({ front, tab }: { front: PanelFront | null; tab: PanelTab }) {
  const slot = useRef<HTMLDivElement>(null);
  const el = front?.parts.find((p) => p.id === tab)?.el;
  useLayoutEffect(() => {
    slot.current?.replaceChildren(...(el ? [el] : []));
  }, [el]);
  return <div className="panel-slot" ref={slot} hidden={!el} />;
}
