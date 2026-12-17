// A pane of the editor area (a group of tabs), or a split of panes with a splitter to drag between each two.
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Node } from "../space";
import type { EditorCtx } from "./types";
import { GroupView } from "./GroupView";

/** A pane, or a split with its children and a splitter to drag between each two. */
export function NodeView({
  ctx,
  node,
  dragging,
  setDragging,
}: {
  ctx: EditorCtx;
  node: Node;
  dragging: string | null;
  setDragging: (path: string | null) => void;
}) {
  const { t } = useTranslation("code");
  const box = useRef<HTMLDivElement>(null);
  if (node.kind === "pane") return <GroupView ctx={ctx} group={node} dragging={dragging} setDragging={setDragging} />;
  const row = node.dir === "row";
  const drag = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    const area = box.current?.getBoundingClientRect();
    if (e.button !== 0 || !area) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: PointerEvent) =>
      ctx.resize(node.id, i, row ? (ev.clientX - area.left) / area.width : (ev.clientY - area.top) / area.height);
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div className={`cs-splitbox${row ? "" : " stacked"}`} ref={box}>
      {node.kids.map((kid, i) => (
        <div key={kid.id} className="cs-kid" style={{ flex: `${node.sizes[i] || 1} 1 0` }}>
          {i > 0 && (
            <div
              className={`cs-split${row ? "" : " flat"}`}
              role="separator"
              aria-orientation={row ? "vertical" : "horizontal"}
              title={t("codeSpace.resizeTip")}
              onPointerDown={drag(i - 1)}
              onDoubleClick={() => ctx.evenOut(node.id, i - 1)}
            />
          )}
          <NodeView ctx={ctx} node={kid} dragging={dragging} setDragging={setDragging} />
        </div>
      ))}
    </div>
  );
}
