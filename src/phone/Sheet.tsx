// A sheet from the bottom of the phone's page (as the context meter's, Meter.tsx): a grip, a head with its title and
// Close, and what's in it, scrolling. Pulled down, tapped beside or Escape: it closes.
import { type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { useSheetPull } from "./gestures";

export function PhoneSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation("common");
  const sheet = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  useSheetPull(sheet, body, onClose);
  return (
    <div className="ph-sheet-wrap" onClick={onClose}>
      <div ref={sheet} className="ph-sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="ph-grip" />
        <div className="ph-sheet-head">
          <b>{title}</b>
          <button type="button" className="ph-round" aria-label={t("actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        <div ref={body} className="ph-sheet-body">
          {children}
        </div>
      </div>
    </div>
  );
}
