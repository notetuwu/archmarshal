// A model of the family Strata runs that isn't in its list, checked by name and got from there (shown while Strata's
// catalog holds only some of what it can run).
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { post } from "../../../api";
import { formatNumber } from "../../../i18n/format";
import { GetButton } from "./GetButton";
import type { Strata } from "./state";
import type { Plan } from "./types";
import type { FindState } from "./useFindState";

export function OtherModel({ s, f: { q, setQ, plan, setPlan } }: { s: Strata; f: FindState }) {
  const { t } = useTranslation("settings");
  const { setNote } = s;
  const typed = q.trim().split(/\s+/).filter(Boolean),
    [tFamily, tModel] = typed.length > 1 ? typed : ["", typed[0] || ""];
  const check = () => {
    setNote("");
    setPlan("loading");
    post<Plan>("/api/strata/plan", { family: tFamily, model: tModel })
      .then(setPlan)
      .catch((e) => {
        setPlan(null);
        setNote((e as Error).message);
      });
  };
  return (
    <>
      <span className="sub">{t("strata.other.title")}</span>
      <span className="muted">{t("strata.other.about")}</span>
      <form
        className="search-box"
        onSubmit={(e) => {
          e.preventDefault();
          if (tModel) check();
        }}
      >
        <Search />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPlan(null);
          }}
          placeholder={t("strata.other.placeholder")}
        />
      </form>
      {plan === "loading" && <small className="muted">{t("strata.other.checking")}</small>}
      {plan && plan !== "loading" && (
        <div className="src">
          <b>{plan.title}</b>
          <GetButton s={s} family={plan.family} model={plan.model} have={false} />
          <small>
            {[
              plan.sizeGb
                ? t("strata.gb", {
                    size: formatNumber(plan.sizeGb, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
                  })
                : "",
              plan.download,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
          {plan.warnings.map((w) => (
            <small className="warn" key={w} style={{ whiteSpace: "normal" }}>
              {w}
            </small>
          ))}
        </div>
      )}
    </>
  );
}
