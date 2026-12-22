// Settings' Local models: the models on this computer that are loaded onto the graphics card by hand (Strata's and
// Basalt's), each with whether it's loaded and a button that loads or unloads it. The same starts and stops as the
// message box's model menu (ModelMenu/), which asks first when one is answering somebody.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle } from "lucide-react";
import type { ModelInfo, ModelList } from "../../shared/types";
import { post } from "../api";
import { MenuAsk, type Ask } from "../ModelMenu/MenuAsk";
import { strataModels } from "../ModelMenu/strataModels";
import { useBasaltMenu } from "../ModelMenu/useBasaltMenu";
import { useStrataStart } from "../ModelMenu/useStrataStart";
import { strataLook, useStrataNow } from "../StrataStart";

const nothing = () => {};

export function LocalModels({ models }: { models: ModelList }) {
  const { t } = useTranslation(["settings", "chat"]);
  const list = models.models.filter((m) => m.local && (m.starts || m.running));
  const [ask, setAsk] = useState<Ask | null>(null),
    [note, setNote] = useState("");
  const strata = useStrataNow(list.some((m) => m.providerId === "strata")),
    s = strataModels(strata),
    b = useBasaltMenu(true, models, nothing);
  const start = useStrataStart(() => setAsk(null), setAsk, setNote);
  const act = (path: string) => {
    setNote("");
    setAsk(null);
    void post(path, {})
      .catch((e) => setNote((e as Error).message))
      .finally(strataLook);
    setTimeout(strataLook, 250);
  };
  if (!list.length) return null;
  const load = (m: ModelInfo) => (m.providerId === "basalt" ? void b.start(m) : void start(m, false));
  const unload = (m: ModelInfo) => {
    if (m.providerId === "basalt") void b.run({ path: "stop", body: {} });
    else if (strata?.busy) setAsk({ kind: "stop" });
    else act("/api/strata/stop");
  };
  return (
    <>
      <h2>{t("local.models.title")}</h2>
      <div className="box links">
        {list.map((m) => {
          const on = !!s.runs(m) || b.runs(m),
            coming = !on && ((!!s.coming && s.nameIn(m) === s.coming) || b.coming(m));
          return (
            <div className="set-link still" key={m.id}>
              <b>{m.name}</b>
              <small>{m.provider}</small>
              <span className="set-act">
                {on && <span className="state up">{t("local.models.isLoaded")}</span>}
                {coming ? (
                  <span className="row">
                    <LoaderCircle className="spin" /> {t("chat:models.starting")}
                  </span>
                ) : (
                  <button type="button" className="btn small" onClick={() => (on ? unload(m) : load(m))}>
                    {on ? t("local.models.unload") : t("local.models.load")}
                  </button>
                )}
              </span>
            </div>
          );
        })}
        {ask && <MenuAsk ask={ask} onCancel={() => setAsk(null)} start={start} act={act} />}
        {b.ask && (
          <div className="menu-ask" role="alertdialog">
            <span>{t("chat:models.busyConfirm")}</span>
            <span className="row">
              <button type="button" className="btn small" onClick={b.cancel}>
                {t("common:actions.cancel")}
              </button>
              <button type="button" className="btn small primary" onClick={() => void b.run(b.ask!, true)}>
                {b.ask.path === "stop" ? t("local.models.unload") : t("local.models.load")}
              </button>
            </span>
          </div>
        )}
        {(note || b.note) && <div className="menu-ask warn">{note || b.note}</div>}
      </div>
    </>
  );
}
