// What a review of the changes found, under the message box (Review changes, useReview.ts).
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Check, LoaderCircle, RefreshCw, ScanEye, Square, TriangleAlert, X } from "lucide-react";
import { formatList } from "../../i18n/format";
import { baseName } from "../files";
import type { Rev } from "./common";

/** How serious a finding is: its word and its tooltip (keys written out). */
const SEV = { high: "git.review.high", medium: "git.review.medium", low: "git.review.low" } as const;
const SEV_TIP = { high: "git.review.highTip", medium: "git.review.mediumTip", low: "git.review.lowTip" } as const;

/** What a review found, under the message box: a head (what was reviewed, with which model; Stop while it works,
 *  Review again and Close after), then a row per finding (how serious, the file and line, what's wrong), each a way to
 *  its line, and notes on what the model wasn't shown. */
export function Review({
  rev,
  onAgain,
  onClose,
  onGo,
}: {
  rev: Rev;
  onAgain: () => void;
  onClose: () => void;
  onGo: (f: { file: string; line: number }) => void;
}) {
  const { t } = useTranslation("codeTools");
  const { r } = rev;
  const files = r?.files;
  const known = useMemo(() => new Set(files || []), [files]);
  const what = rev.staged ? t("git.review.staged") : t("git.review.all");
  const left = r ? formatList(r.left.slice(0, 4).map(baseName), "unit") + (r.left.length > 4 ? ", …" : "") : "";
  return (
    <div className="gt-review" role="region" aria-label={t("git.review.title")}>
      <div className="gt-ghead gt-rhead">
        <span className="gt-rtitle">
          {rev.working ? <LoaderCircle className="spin" /> : <ScanEye />}
          <span>{t("git.review.title")}</span>
        </span>
        <small title={r ? t("git.review.filesTip", { count: r.files.length, model: r.model }) : undefined}>
          {rev.working
            ? rev.staged
              ? t("git.review.readingStaged")
              : t("git.review.readingAll")
            : r
              ? rev.staged
                ? t("git.review.stagedWithModel", { model: r.model })
                : t("git.review.allWithModel", { model: r.model })
              : what}
        </small>
        <span className="gt-tools">
          {rev.working ? (
            <button type="button" className="icon-btn" title={t("git.review.stop")} onClick={onClose}>
              <Square />
            </button>
          ) : (
            <button type="button" className="icon-btn" title={t("git.review.againTip")} onClick={onAgain}>
              <RefreshCw />
            </button>
          )}
          {!rev.working && (
            <button type="button" className="icon-btn" title={t("git.review.closeTip")} onClick={onClose}>
              <X />
            </button>
          )}
        </span>
        {r?.findings && (
          <b className="gt-count" title={t("git.review.findings", { count: r.findings.length })}>
            {r.findings.length}
          </b>
        )}
      </div>
      <div className="gt-rbody">
        {rev.working && (
          <div className="gt-say">
            <span>{t("git.review.wait")}</span>
          </div>
        )}
        {rev.error && (
          <div className="gt-say warn" role="alert">
            <TriangleAlert />
            <span>{rev.error}</span>
          </div>
        )}
        {rev.stopped && (
          <div className="gt-say">
            <span>{t("git.review.stopped")}</span>
          </div>
        )}
        {r?.findings?.map((f, i) => {
          const can = known.has(f.file);
          return (
            <div
              key={i}
              role="button"
              tabIndex={can ? 0 : -1}
              aria-disabled={!can}
              className={`gt-rf${can ? "" : " off"}`}
              title={
                can
                  ? f.line
                    ? t("git.review.atLine", { file: f.file, line: f.line })
                    : f.file
                  : f.file
                    ? t("git.review.unknownFile", { file: f.file })
                    : t("git.review.noFile")
              }
              onClick={() => {
                if (can) onGo(f);
              }}
              onKeyDown={(e) => {
                if (can && e.key === "Enter") onGo(f);
              }}
            >
              <span className={`gt-sev ${f.severity}`} title={t(SEV_TIP[f.severity])}>
                {t(SEV[f.severity])}
              </span>
              <span className="gt-rwhere">
                {baseName(f.file) || "?"}
                {f.line ? `:${f.line}` : ""}
              </span>
              <span className="gt-rissue">{f.issue}</span>
            </div>
          );
        })}
        {r?.findings && !r.findings.length && (
          <div className="gt-say">
            <Check />
            <span>{t("git.review.clean", { count: r.files.length })}</span>
          </div>
        )}
        {r && !r.findings && (
          <>
            <div className="gt-say warn">
              <TriangleAlert />
              <span>{t("git.review.unreadable")}</span>
            </div>
            <pre className="gt-rsaid">{r.said || t("git.review.empty")}</pre>
          </>
        )}
        {r && r.left.length > 0 && (
          <div className="gt-say">
            <TriangleAlert />
            <span>{t("git.review.leftOut", { count: r.left.length, files: left })}</span>
          </div>
        )}
        {r && !r.left.length && r.cutChars > 0 && (
          <div className="gt-say">
            <TriangleAlert />
            <span>{t("git.review.cut")}</span>
          </div>
        )}
        {r && r.keptAway > 0 && (
          <div className="gt-say">
            <span>{t("git.review.keptAway", { count: r.keptAway })}</span>
          </div>
        )}
      </div>
    </div>
  );
}
