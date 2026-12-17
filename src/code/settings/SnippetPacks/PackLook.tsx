// A look inside a pack found on Open VSX, before it's installed: its languages, how many snippets, some of them, its
// version and licence, and Install.
import { useTranslation } from "react-i18next";
import { Download, ExternalLink, LoaderCircle, TriangleAlert } from "lucide-react";
import { installPack } from "../../ext/snippets/store";
import { langsOf, type Look } from "./packs";
import type { Packs } from "./useSnippetPacks";

export function PackLook({
  id,
  l,
  s,
  installed,
}: {
  id: string;
  l: Look | "loading" | { error: string } | undefined;
  s: Packs;
  installed: Set<string>;
}) {
  const { t } = useTranslation("codeTools");
  const { setLooks, setOpen, look, working, act } = s;
  return (
    <div className="snip-look">
      {l === "loading" && (
        <p className="muted">
          <LoaderCircle className="spin" /> {t("packs.downloading")}
        </p>
      )}
      {l && l !== "loading" && "error" in l && (
        <p className="msg-error">
          <TriangleAlert /> {l.error}{" "}
          <button
            className="link-btn"
            onClick={() => {
              setLooks(({ [id]: _gone, ...rest }) => rest);
              setOpen(null);
              setTimeout(() => look(id));
            }}
          >
            {t("common:actions.tryAgain")}
          </button>
        </p>
      )}
      {l && l !== "loading" && !("error" in l) && (
        <>
          {l.total ? (
            <p>
              {l.files.length > 1
                ? t("packs.snippetsInFiles", {
                    count: l.total,
                    langs: langsOf(l.files),
                    files: l.files.length,
                  })
                : t("packs.snippetsFor", { count: l.total, langs: langsOf(l.files) })}
            </p>
          ) : (
            <p className="warn">{t("packs.noSnippets")}</p>
          )}
          {l.sample.length > 0 && (
            <div className="snip-sample">
              {l.sample.map((s, i) => (
                <span key={i} title={s.languages.join(", ")}>
                  <code>{s.prefix}</code> {s.name}
                </span>
              ))}
              {l.total > l.sample.length && (
                <span className="muted">{t("packs.andMore", { count: l.total - l.sample.length })}</span>
              )}
            </div>
          )}
          <div className="snip-look-foot">
            <small className="muted">
              {[
                l.version && t("packs.version", { version: l.version }),
                l.license && t("packs.license", { license: l.license }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {l.homepage && /^https:\/\//.test(l.homepage) && (
              <a className="link-btn" href={l.homepage} target="_blank" rel="noreferrer">
                {t("packs.homepage")} <ExternalLink />
              </a>
            )}
            <span className="fill" />
            {installed.has(l.id) ? (
              <span className="state up">{t("packs.installedState")}</span>
            ) : (
              <button
                className="btn small primary"
                disabled={!l.total || working === l.id}
                title={t("packs.installTip")}
                onClick={() => void act(l.id, () => installPack(l.id), t("packs.installedToast", { title: l.title }))}
              >
                {working === l.id ? <LoaderCircle className="spin" /> : <Download />}{" "}
                {working === l.id ? t("packs.installing") : t("common:actions.install")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
