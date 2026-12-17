// Settings → Apps, an app found by its address and not added yet: what it is, what it would like (the person picks
// what it gets), and whether the portal starts it.
import { Trans, useTranslation } from "react-i18next";
import { Plus, TriangleAlert } from "lucide-react";
import { AppIcon } from "../../../icons";
import type { AddApp } from "./useAddApp";
import { WANTS, type Check } from "./words";

interface Props {
  adding: AddApp;
  found: Check & { manifest: NonNullable<Check["manifest"]> };
  brand: string;
}

export function FoundApp({ adding, found, brand }: Props) {
  const { t } = useTranslation("settings");
  const { give, setGive, startToo, setStartToo, setFound, add } = adding;
  return (
    <div className="box inset">
      <div className="box-head">
        <b>
          <AppIcon name={found.manifest.icon} /> {found.manifest.name}
        </b>
        {found.manifest.version && <span className="muted">{found.manifest.version}</span>}
      </div>
      <span>{found.manifest.description}</span>
      <span className="muted" style={{ fontSize: ".9em" }}>
        {t(found.manifest.page ? "apps.add.toolsPage" : "apps.add.tools", {
          count: (found.manifest.tools || []).filter((x) => !x.hidden).length,
        })}
      </span>
      {!found.local && (
        <span className="warn">
          <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {t("apps.add.remote")}
        </span>
      )}
      {(found.manifest.wants || []).length > 0 && (
        <>
          <span className="sub">{t("apps.add.wants")}</span>
          <div className="grants">
            {(found.manifest.wants || []).map((w) => (
              <label className="check" key={w}>
                <input
                  type="checkbox"
                  checked={give[w]}
                  onChange={(e) => setGive({ ...give, [w]: e.target.checked })}
                />
                <span>
                  {t(WANTS[w].label)} <span className="muted">{t(WANTS[w].what)}</span>
                </span>
              </label>
            ))}
          </div>
          <span className="muted" style={{ fontSize: ".88em" }}>
            {t("apps.add.trust")}
          </span>
        </>
      )}
      {found.local && found.manifest.launch && (
        <label className="check">
          <input type="checkbox" checked={startToo} onChange={(e) => setStartToo(e.target.checked)} />
          <span>
            {t("apps.start.withStart", { brand })}{" "}
            <span className="muted">
              <Trans
                t={t}
                i18nKey="apps.add.startHint"
                values={{ command: found.manifest.launch.command }}
                components={{ code: <code /> }}
              />
            </span>
          </span>
        </label>
      )}
      <div className="row">
        <button className="btn primary small" onClick={add}>
          <Plus /> {t("apps.add.addName", { name: found.manifest.name })}
        </button>
        <button className="btn small" onClick={() => setFound(null)}>
          {t("common:actions.cancel")}
        </button>
      </div>
    </div>
  );
}
