// One part of another folder's Source control that folds (FolderSection.tsx shows two, under the folder's tree).
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { kept } from "../files";

/** One part that folds: a head to click, and under it a list as high as its upper edge is dragged. */
export function Section({
  id,
  title,
  hint,
  count,
  children,
}: {
  id: string;
  title: string;
  hint?: string;
  count?: number;
  children: ReactNode;
}) {
  const { t } = useTranslation("codeTools");
  const [open, setOpen] = useState(() => kept.get(`code-sec-open:${id}`, false));
  const [h, setH] = useState(() => kept.get(`code-sec-h:${id}`, 170));
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !open) return;
    e.preventDefault();
    const el = e.currentTarget,
      y0 = e.clientY,
      h0 = h,
      room = (el.closest(".cs-side")?.clientHeight || 600) - 220;
    let now = h0;
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: PointerEvent) => {
      now = Math.max(60, Math.min(Math.max(60, room), h0 - (ev.clientY - y0)));
      setH(now);
    };
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      kept.set(`code-sec-h:${id}`, now);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div className={`cs-sec${open ? " open" : ""}`}>
      <div className="cs-sec-grip" onPointerDown={drag} title={open ? t("git.resizeTip") : undefined} />
      <button
        type="button"
        className="cs-sec-head"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          kept.set(`code-sec-open:${id}`, !open);
        }}
      >
        <ChevronRight className={`cs-chev${open ? " open" : ""}`} />
        <span>{title}</span>
        {hint && <small>{hint}</small>}
        {!!count && <b>{count}</b>}
      </button>
      {open && (
        <div className="cs-sec-body" style={{ height: h }}>
          {children}
        </div>
      )}
    </div>
  );
}
