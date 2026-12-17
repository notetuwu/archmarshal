// A message of theirs being changed in its place (Edit).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MOST_TYPED } from "./helpers";
import type { Editing } from "./types";

/** A message of theirs being changed, in its place: Enter (or Send) sends it anew, Escape (or Cancel) leaves it as it was. */
export function EditAsked({ said, edit }: { said: string; edit: Editing }) {
  const { t } = useTranslation("chat");
  const [now, setNow] = useState(said);
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(320, el.scrollHeight + 2)}px`;
    }
  }, [now]);
  useEffect(() => {
    const el = box.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []);
  return (
    <form
      className="rc-msg me editing"
      onSubmit={(e) => {
        e.preventDefault();
        edit.send(now);
      }}
    >
      <textarea
        ref={box}
        rows={1}
        value={now}
        maxLength={MOST_TYPED}
        aria-label={t("edit.aria")}
        onChange={(e) => setNow(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            edit.cancel();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            edit.send(now);
          }
        }}
      />
      <div className="rc-edit-foot">
        {edit.coding && <span className="muted">{t("edit.filesNote")}</span>}
        <span className="fill" />
        <button type="button" className="btn small" title={t("common:actions.cancelEscTip")} onClick={edit.cancel}>
          {t("common:actions.cancel")}
        </button>
        <button type="submit" className="btn small primary" disabled={!now.trim() && !!said} title={t("edit.sendTip")}>
          {t("common:actions.send")}
        </button>
      </div>
    </form>
  );
}
