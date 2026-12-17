// One model's button on Ollama's page: install it, or how far its download is (with cancel), or that it's there.
import { useTranslation } from "react-i18next";
import { Download, X } from "lucide-react";
import { post } from "../../../api";
import { formatNumber } from "../../../i18n/format";
import type { Ollama } from "./state";

/** Install, or its progress, or that it's there. */
export function GetButton({ o, name }: { o: Ollama; name: string }) {
  const { t } = useTranslation("settings");
  const { info, have, pullOf, act, pull } = o;
  const p = pullOf(name);
  if (p && !p.done)
    return (
      <span className="pull">
        <i>
          <em style={{ width: `${p.total ? (p.completed / p.total) * 100 : 3}%` }} />
        </i>
        <small>
          {p.status}
          {p.total ? ` ${formatNumber(p.completed / p.total, { style: "percent", maximumFractionDigits: 0 })}` : ""}
        </small>
        <button
          className="icon-btn"
          title={t("strata.cancelTip")}
          onClick={() => act(() => post("/api/ollama/cancel", { name }))}
        >
          <X />
        </button>
      </span>
    );
  if (have.has(name)) return <span className="state up">{t("installed")}</span>;
  return (
    <span className="row" style={{ flexWrap: "nowrap" }}>
      {p?.error && <small className="warn">{p.error}</small>}
      <button className="btn small" disabled={!info.running} onClick={() => pull(name)}>
        <Download /> {t("common:actions.install")}
      </button>
    </span>
  );
}
