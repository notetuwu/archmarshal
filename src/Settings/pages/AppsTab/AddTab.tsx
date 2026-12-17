// Settings → Apps, the Add tab: an address to check, the apps found running on this computer, and the one found.
import { Trans, useTranslation } from "react-i18next";
import { Plus, Search, TriangleAlert } from "lucide-react";
import { AppIcon } from "../../../icons";
import { FoundApp } from "./FoundApp";
import type { AddApp } from "./useAddApp";
import { PROBLEMS } from "./words";

export function AddTab({ adding, brand }: { adding: AddApp; brand: string }) {
  const { t } = useTranslation("settings");
  const { around, looking, setStartToo, address, setAddress, found, setFound, setGive, look, check } = adding;
  return (
    <>
      <h2>{t("apps.add.title")}</h2>
      <div className="box">
        <p className="lead">{t("apps.add.lead")}</p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
        >
          <input
            style={{ flex: 1, minWidth: 220 }}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="http://127.0.0.1:4100"
            spellCheck={false}
          />
          <button className="btn" disabled={!address.trim()}>
            {t("apps.add.check")}
          </button>
        </form>
        <div className="row">
          <button className="btn small" disabled={looking} onClick={look}>
            <Search /> {looking ? t("searching") : t("apps.add.find")}
          </button>
          {around && !around.length && (
            <span className="muted" style={{ fontSize: ".88em" }}>
              {t("apps.add.none")}
            </span>
          )}
        </div>
        {around && around.length > 0 && (
          <div className="rows">
            {around.map((x) => (
              <div className="src" key={x.url}>
                <b>
                  <AppIcon name={x.manifest.icon} /> {x.manifest.name}
                </b>
                <button
                  className="btn small"
                  onClick={() => {
                    setFound({ url: x.url, manifest: x.manifest, problem: "", local: true });
                    setGive({ models: false, gmail: false, drive: false, cloud: false });
                    setStartToo(true);
                  }}
                >
                  <Plus /> {t("common:actions.add")}
                </button>
                <small>
                  {x.url}
                  {x.manifest.version ? ` · ${x.manifest.version}` : ""} · {x.manifest.description}
                </small>
              </div>
            ))}
          </div>
        )}
        {found && !found.manifest && (
          <span className="warn">
            <TriangleAlert style={{ verticalAlign: "-0.15em" }} />{" "}
            {t("apps.add.nothing", {
              url: found.url,
              problem: PROBLEMS[found.problem] ? t(PROBLEMS[found.problem]) : found.problem,
            })}
          </span>
        )}
        {found?.manifest && <FoundApp adding={adding} found={{ ...found, manifest: found.manifest }} brand={brand} />}
        <span className="muted" style={{ fontSize: ".88em" }}>
          <Trans t={t} i18nKey="apps.add.own" components={{ code: <code /> }} />
        </span>
      </div>
    </>
  );
}
