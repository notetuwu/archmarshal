// Under a researched answer: the pages it was written from, and those that gave nothing.
import { useTranslation } from "react-i18next";
import type { Research } from "../../shared/types";

/** Under a researched answer: every page it was written from, by its number in the text, and the pages that were
 *  opened but gave nothing. */
export function Sources({ r }: { r: Research }) {
  const { t } = useTranslation("chat");
  if (!r.sources.length && !r.skipped.length) return null;
  const done = r.status === "done",
    uncited = done ? r.sources.filter((s) => !s.cited).length : 0;
  return (
    <div className="sources">
      {r.sources.length > 0 && (
        <>
          <h4>
            {t("sources.title")}{" "}
            <span>
              {t("sources.read", { count: r.sources.length })}
              {uncited ? ` · ${t("sources.uncited", { count: uncited })}` : ""}
            </span>
          </h4>
          <ol>
            {r.sources.map((s) => (
              <li key={s.n} value={s.n} className={done && !s.cited ? "uncited" : ""}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title || s.url}
                </a>
                <small>
                  {[s.site, s.date].filter(Boolean).join(" · ")}
                  {done && !s.cited ? ` · ${t("sources.notCited")}` : ""}
                </small>
              </li>
            ))}
          </ol>
        </>
      )}
      {r.skipped.length > 0 && (
        <details>
          <summary>{t("sources.skipped", { count: r.skipped.length })}</summary>
          <ul>
            {r.skipped.map((s, i) => (
              <li key={i}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title || s.url}
                </a>
                <small>{s.why}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
