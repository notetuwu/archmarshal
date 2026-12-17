// One model of Ollama's library on the Find tab: what it is, and opened, its sizes with whether each fits the card.
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../api";
import { formatNumber } from "../../../i18n/format";
import { GetButton } from "./GetButton";
import type { Ollama } from "./state";
import type { Lib, Tag } from "./types";

interface Props {
  o: Ollama;
  m: Lib;
  /** Its sizes once asked (or being asked); not there while closed. */
  tg: Tag[] | "loading" | undefined;
  setTags: Dispatch<SetStateAction<Record<string, Tag[] | "loading">>>;
}

export function LibraryModel({ o, m, tg, setTags }: Props) {
  const { t } = useTranslation("settings");
  const { fits } = o;
  return (
    <div className="lib">
      <div className="src">
        <b>{m.name}</b>
        <button
          className="link-btn"
          style={{ gridRow: "1 / span 2", gridColumn: 2 }}
          onClick={() => {
            if (tg) return setTags(({ [m.name]: _gone, ...rest }) => rest);
            setTags((x) => ({ ...x, [m.name]: "loading" }));
            api<Tag[]>(`/api/ollama/tags?model=${encodeURIComponent(m.name)}`)
              .then((list) => setTags((x) => ({ ...x, [m.name]: list })))
              .catch(() => setTags((x) => ({ ...x, [m.name]: [] })));
          }}
        >
          {tg ? t("hideSizes") : t("sizes")}
        </button>
        <small>
          {[
            m.caps.join(", "),
            m.sizes.join(" "),
            t("ollama.downloads", {
              count: m.downloads,
              n: formatNumber(m.downloads, { notation: "compact", maximumFractionDigits: 1 }),
            }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
        <small>{m.description}</small>
      </div>
      {tg === "loading" && <small className="muted">{t("ollama.loadingSizes")}</small>}
      {Array.isArray(tg) &&
        (tg.length ? (
          tg
            .filter((x) => !/:latest$/.test(x.name) && !x.name.split(":")[1].includes("-"))
            .map((x) => (
              <div className="src size" key={x.name}>
                <span>{x.name}</span>
                <GetButton o={o} name={x.name} />
                <small className={fits(x.sizeGb) ? "" : "warn"}>
                  {[
                    t("strata.gb", { size: formatNumber(x.sizeGb) }),
                    x.context ? t("ollama.context", { size: x.context }) : "",
                    fits(x.sizeGb) ? "" : t("ollama.tooBig"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
            ))
        ) : (
          <small className="muted">{t("ollama.noSizes")}</small>
        ))}
    </div>
  );
}
