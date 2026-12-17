// The snippet packs installed: each with its switch and Remove.
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { removePack, switchPack } from "../../ext/snippets/store";
import { langsOf } from "./packs";
import type { Packs } from "./useSnippetPacks";

export function InstalledPacks({ s, noteEl }: { s: Packs; noteEl: React.ReactNode }) {
  const { t } = useTranslation("codeTools");
  const { working, act } = s;
  const packs = s.packs!;
  return (
    <>
      <div className="snip-head snip-sub">
        <h3>{t("packs.installed")}</h3>
        <span className="fill" />
        {noteEl}
      </div>
      <div className="box links">
        <div className="rows">
          {packs.map((p) => {
            const n = p.files.reduce((a, f) => a + f.count, 0);
            return (
              <div className={`snip-pack${p.on ? "" : " off"}`} key={p.id}>
                <span className="snip-what">
                  <span>
                    <b>{p.title}</b>{" "}
                    <small>{t("packs.byVersion", { publisher: p.publisher, version: p.version })}</small>
                  </span>
                  <small>{t("packs.snippetsFor", { count: n, langs: langsOf(p.files) })}</small>
                </span>
                <span className="snip-acts">
                  <label className="check" title={t("packs.onTip")}>
                    <input
                      type="checkbox"
                      checked={p.on}
                      disabled={working === p.id}
                      onChange={(e) =>
                        void act(
                          p.id,
                          () => switchPack(p.id, e.target.checked),
                          e.target.checked
                            ? t("packs.onToast", { title: p.title })
                            : t("packs.offToast", { title: p.title }),
                        )
                      }
                    />{" "}
                    {t("builtIn.on")}
                  </label>
                  <button
                    className="icon-btn"
                    title={t("packs.removeTip")}
                    disabled={working === p.id}
                    onClick={() =>
                      void act(p.id, () => removePack(p.id), t("packs.removedToast", { title: p.title }), p.id)
                    }
                  >
                    <Trash2 />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
