// The head of the peek: where the chosen place is (or what it's looking for), how many places there are, close.
import { useTranslation } from "react-i18next";
import { LoaderCircle, X } from "lucide-react";
import type { Model } from "./model";
import type { Place } from "./types";
import { kindKeys } from "./kinds";

export function PeekHead({ m, shownPlace, count }: { m: Model; shownPlace: Place | null; count: string }) {
  const { t } = useTranslation("codeTools");
  const phase = m.phase,
    files = m.groups.length,
    k = kindKeys(m.what),
    name = m.word,
    g = shownPlace?.group;
  return (
    <div className="cs-pk-head">
      {phase === "ready" && g ? (
        <span className="cs-pk-where" title={`${g.path}:${shownPlace!.from.line + 1}`}>
          <b>{g.name}</b>
          <span className="cs-pk-dl">
            {g.dir ? `${g.dir} · ` : ""}
            {t("peek.line", { line: shownPlace!.from.line + 1 })}
          </span>
        </span>
      ) : phase === "wait" ? (
        <span className="cs-pk-where">
          <LoaderCircle className="spin" />
          <span>{name ? t(k.finding, { name }) : t(k.findingAll)}</span>
        </span>
      ) : (
        <span className="cs-pk-where">
          <span>{name ? t(k.title, { name }) : t(k.titleAll)}</span>
        </span>
      )}
      {phase === "ready" && (
        <span className="cs-pk-count">{files > 1 ? `${count} · ${t("peek.files", { count: files })}` : count}</span>
      )}
      <button
        type="button"
        className="icon-btn"
        title={t("common:actions.closeEscTip")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => m.close(true)}
      >
        <X />
      </button>
    </div>
  );
}
