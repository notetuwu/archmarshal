// Settings → Language servers: what makes the code editor understand a kind of file (completion, problems as you
// type, go to definition, rename). Those that are a download are installed here (or from the editor's status bar);
// the others are programs of the person's own, found on the PATH. server/code/editor/ does the work.
import { askConfirm } from "../../Ask";
import { useCallback, useEffect, useState } from "react";
import { Check, Download, LoaderCircle, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import type { LspList, LspServerInfo } from "../../../shared/editor";
import { useTranslation } from "react-i18next";
import { api, post } from "../../api";
import { formatList } from "../../i18n/format";

export function LspTab() {
  const { t } = useTranslation("settings");
  const [list, setList] = useState<LspList | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(
    () => api<LspList>("/api/code/lsp").then(setList, (e) => setError((e as Error).message)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  // (While one is installed elsewhere, from the editor's status bar, this follows it.)
  useEffect(() => {
    if (!list?.servers.some((s) => s.installing)) return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [list, load]);
  const act = async (s: LspServerInfo, how: "install" | "remove") => {
    setBusy(s.id);
    setError("");
    try {
      setList(
        how === "install"
          ? await post<LspList>(`/api/code/lsp/${s.id}/install`, {})
          : await api<LspList>(`/api/code/lsp/${s.id}`, { method: "DELETE" }),
      );
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
  };
  // (Several share one download: the web one is CSS, HTML and JSON.)
  const shares = (s: LspServerInfo) =>
    list?.servers.filter((x) => x.id !== s.id && x.source === "download" && x.what === s.what).map((x) => x.name) || [];

  return (
    <>
      <p className="lead">{t("lsp.lead")}</p>
      <div className="row">
        <span className="fill" />
        <button className="icon-btn" title={t("common:actions.refresh")} onClick={load}>
          <RefreshCw />
        </button>
      </div>
      {!list && !error && (
        <p className="muted">
          <LoaderCircle className="spin" /> {t("lsp.loading")}
        </p>
      )}
      {list && (
        <div className="box links">
          {list.servers.map((s) => {
            const other = shares(s);
            return (
              <div key={s.id} className="lsp-row">
                <span className="lsp-name">
                  <b>{s.name}</b>
                  <small className="muted">.{s.exts.join(", .")}</small>
                </span>
                <span className="lsp-state">
                  {s.installing || busy === s.id ? (
                    <span className="state">
                      <LoaderCircle className="spin" /> {s.installing ? t("installing") : t("lsp.working")}
                    </span>
                  ) : s.ready ? (
                    <span className="state up">{s.source === "path" ? t("lsp.found") : t("installed")}</span>
                  ) : (
                    <span className="state">
                      {s.source === "path" ? t("status.notFound") : t("strata.state.notInstalled")}
                    </span>
                  )}
                  <small className="muted">
                    {s.source === "path"
                      ? s.ready
                        ? t("lsp.fromPath", { what: s.what })
                        : t("lsp.installYourself", { what: s.what })
                      : s.ready
                        ? s.what
                        : other.length
                          ? t("lsp.downloadWith", { size: s.size, others: formatList(other) })
                          : t("lsp.download", { size: s.size })}
                  </small>
                  {s.error && !s.installing && s.source === "download" && (
                    <small className="msg-error">
                      <TriangleAlert /> {s.error}
                    </small>
                  )}
                </span>
                <span className="lsp-acts">
                  {s.source === "download" && !s.ready && !s.installing && (
                    <button
                      className="btn small"
                      disabled={!!busy || !list.npm}
                      title={list.npm ? undefined : t("lsp.needsNpm")}
                      onClick={() => act(s, "install")}
                    >
                      <Download /> {t("common:actions.install")}
                    </button>
                  )}
                  {s.source === "download" && s.ready && !s.installing && (
                    <button
                      className="icon-btn"
                      disabled={!!busy}
                      title={t("removeNameTip", { name: s.name })}
                      onClick={async () => {
                        if (
                          await askConfirm({
                            ask: other.length
                              ? t("lsp.removeConfirmWith", { name: s.name, others: formatList(other) })
                              : t("lsp.removeConfirm", { name: s.name }),
                            ok: t("common:actions.remove"),
                            danger: true,
                          })
                        )
                          act(s, "remove");
                      }}
                    >
                      <Trash2 />
                    </button>
                  )}
                  {s.ready && s.source === "path" && <Check className="lsp-tick" />}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {list && !list.npm && <p className="muted small">{t("lsp.noNpm")}</p>}
      {error && (
        <span className="msg-error">
          <TriangleAlert /> {error}
        </span>
      )}
    </>
  );
}
