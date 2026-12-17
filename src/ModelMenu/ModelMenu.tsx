// The model picker in the message box: a button with the model's name, and a menu of every model by where it comes
// from. It opens upwards when the box is at the bottom of the page, downwards when there's more room below.
// Strata serves one model at a time: its other installed models are listed too, and picking one starts Strata with
// it (asked first when the running one is answering somebody). How the start goes is said above the text (StrataStart).
// Strata's heading says what it's doing (the same words as Settings) and starts, restarts and stops its model, or
// pauses and cancels a download, right there.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ModelInfo, ModelList } from "../../shared/types";
import { post } from "../api";
import { shortModel } from "../modelName";
import { strataLook, useStrataNow } from "../StrataStart";
import { pct, share } from "../strataWords";
import { strataModels } from "./strataModels";
import { MenuAsk, type Ask } from "./MenuAsk";
import { ModelOption } from "./ModelOption";
import { StrataHead } from "./StrataHead";
import { useMenuPlace } from "./useMenuPlace";

interface Props {
  models: ModelList;
  value: string;
  onChange: (id: string) => void;
  onOpenSettings: () => void;
}

export function ModelMenu({ models, value, onChange, onOpenSettings }: Props) {
  const { t } = useTranslation("chat");
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(true);
  const [find, setFind] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const picked = models.models.find((m) => m.id === value);
  /** What needs asking first because Strata is answering somebody: a model picked in place of the running one, or a
   *  stop or restart from Strata's heading. And what went wrong. */
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState("");
  const hasStrata = models.models.some((m) => m.providerId === "strata" && (m.starts || m.running));
  /** What Strata is doing this moment (the list the page has may be from before one was started): the same look the
   *  chat's line and Settings use. */
  const strata = useStrataNow(open && hasStrata);
  useEffect(() => {
    if (!open) {
      setAsk(null);
      setNote("");
    }
  }, [open]);
  const { coming, nameIn, asleep, runs } = strataModels(strata);
  /** Start, restart, stop, pause, cancel from Strata's heading: the menu stays open and shows how it goes. */
  const act = async (path: string, body: object = {}) => {
    setNote("");
    setAsk(null);
    const done = post(path, body)
      .catch((e) => setNote((e as Error).message))
      .finally(strataLook);
    // (A stop takes a while; it says "Stopping" meanwhile, so it's looked at at once, not when it's done.)
    setTimeout(strataLook, 250);
    await done;
  };
  useMenuPlace(open, setOpen, wrap, setUp);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = models.models.filter((m) => words.every((w) => `${m.name} ${m.provider}`.toLowerCase().includes(w)));
  const groups = [...new Set(shown.map((m) => m.providerId))];
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setFind("");
  };
  /** Starts Strata with this model, then it's the chat's. */
  const start = async (m: ModelInfo, force: boolean) => {
    setNote("");
    try {
      const res = await fetch("/api/strata/use", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.id.slice(m.id.indexOf("::") + 2), force }),
      });
      const d = await res.json().catch(() => null);
      if (res.status === 409 && d?.busy) {
        setAsk({ kind: "switch", m });
        return;
      }
      if (!res.ok) throw new Error(d?.error || `${res.status} ${res.statusText}`);
      strataLook();
      choose(m.id);
    } catch (e) {
      setAsk(null);
      setNote((e as Error).message);
    }
  };
  const pick = (id: string) => {
    const m = models.models.find((x) => x.id === id);
    if (m && asleep(m)) void start(m, false);
    else choose(id);
  };

  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        className={`cp-tool model-btn${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        title={picked ? t("models.tipNow", { model: picked.name, provider: picked.provider }) : t("models.tip")}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span>
          {picked
            ? shortModel(
                picked.name,
                models.models.map((m) => m.name),
              )
            : t("models.pick")}
        </span>
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          {models.models.length > 8 && (
            <input
              className="menu-find"
              autoFocus={!matchMedia("(pointer: coarse)").matches}
              placeholder={t("models.findPlaceholder")}
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown[0]) {
                  e.preventDefault();
                  pick(shown[0].id);
                }
              }}
            />
          )}
          <div className="menu-list">
            {groups.map((g) => {
              const list = shown.filter((m) => m.providerId === g);
              return (
                <div key={g}>
                  <div className="menu-head">
                    <span>{list[0].provider}</span>
                    <small>
                      {list[0].local
                        ? t("models.local")
                        : list[0].place === "network"
                          ? t("models.network")
                          : t("models.online")}
                    </small>
                  </div>
                  {g === "strata" && strata && (
                    <StrataHead
                      strata={strata}
                      chats={picked?.providerId === "strata" && !runs(picked) ? picked : null}
                      start={start}
                      act={act}
                      setAsk={setAsk}
                    />
                  )}
                  {list.map((m) => (
                    <ModelOption
                      key={m.id}
                      m={m}
                      on={m.id === value}
                      onPick={() => pick(m.id)}
                      sleeping={!!asleep(m) && nameIn(m) !== coming}
                      running={!!runs(m)}
                      coming={
                        !runs(m) && coming && nameIn(m) === coming
                          ? strata!.download
                            ? pct(share(strata!.download))
                            : t("models.starting")
                          : null
                      }
                    />
                  ))}
                </div>
              );
            })}
            {ask && <MenuAsk ask={ask} onCancel={() => setAsk(null)} start={start} act={act} />}
            {note && <div className="menu-ask warn">{note}</div>}
            {!shown.length && (
              <div className="menu-empty">{models.models.length ? t("models.noMatch") : t("models.none")}</div>
            )}
          </div>
          <button
            type="button"
            className="menu-item foot"
            onClick={() => {
              setOpen(false);
              onOpenSettings();
            }}
          >
            <Settings /> <span className="grow">{t("models.settings")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
