// The "+" of the message box on a phone, as in the Claude app: a picture taken now, one from the photos, or a file.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, File, Image, Plus } from "lucide-react";

const FILES = "image/*,text/*,.md,.csv,.json,.yaml,.yml,.xml,.ics,.log";
export function PlusMenu({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { t } = useTranslation("chat");
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const pick = (accept: string, capture?: boolean) => (
    <input
      type="file"
      hidden
      multiple={!capture}
      accept={accept}
      {...(capture ? { capture: "environment" } : {})}
      onChange={(e) => {
        onFiles([...(e.target.files || [])]);
        e.target.value = "";
        setOpen(false);
      }}
    />
  );
  return (
    <div className="menu-wrap ph-plus" ref={wrap}>
      <button
        type="button"
        className="cp-tool ph-plus-btn"
        aria-label={t("attach.tip")}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Plus />
      </button>
      {open && (
        <div className="menu up ph-plus-menu" role="menu">
          <label className="menu-item" role="menuitem">
            <Camera /> <span className="grow">{t("attach.camera")}</span>
            {pick("image/*", true)}
          </label>
          <label className="menu-item" role="menuitem">
            <Image /> <span className="grow">{t("attach.photos")}</span>
            {pick("image/*")}
          </label>
          <label className="menu-item" role="menuitem">
            <File /> <span className="grow">{t("attach.files")}</span>
            {pick(FILES)}
          </label>
        </div>
      )}
    </div>
  );
}
