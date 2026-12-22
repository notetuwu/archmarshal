// The code's place with no file open (only in a project's own side bar, where the code can show without one): the
// files opened lately, and the way to find another.
import { useTranslation } from "react-i18next";
import { FileCode2, Globe, Search } from "lucide-react";
import { baseName, dirName, kept } from "../files";
import type { Core } from "./core";

export function NoFile({ c }: { c: Core }) {
  const { t } = useTranslation("code");
  const recent = kept.get<string[]>(`code-recent:${c.folder}`, []).slice(0, 5);
  return (
    <div className="ins-none">
      <FileCode2 className="ins-none-ico" />
      <b>{t("inside.noFile")}</b>
      <button type="button" className="btn" onClick={c.goToFile}>
        <Search /> {t("inside.findFile")}
      </button>
      <button type="button" className="btn" onClick={() => c.openSite()}>
        <Globe /> {t("site.open")}
      </button>
      {recent.length > 0 && (
        <div className="cs-recent">
          <div className="menu-head">{t("codeSpace.start.recent")}</div>
          {recent.map((p) => (
            <button type="button" key={p} className="cs-recent-row" title={p} onClick={() => c.openAt(p)}>
              <FileCode2 />
              <span>
                <b>{baseName(p)}</b>
                <small>{dirName(p)}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
