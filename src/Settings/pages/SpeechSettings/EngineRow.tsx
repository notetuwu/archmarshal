// One voice engine of reading aloud (Kokoro or Supertonic): what it is, its download with how far it is, and once
// there, deleting it (or getting the voice engine it still needs).
import { useTranslation } from "react-i18next";
import { Download, LoaderCircle, Trash2, TriangleAlert, X } from "lucide-react";
import { stopSpeaking, type SpeechState } from "../../../voice/speak";
import { call, mb, type Engine } from "./voices";

interface Props {
  m: { id: Engine; name: string; about: string };
  s: SpeechState | null;
  act: (p: Promise<SpeechState>) => void;
}

export function EngineRow({ m, s, act }: Props) {
  const { t } = useTranslation("voice");
  const d = s?.download,
    fetching = !!d && !d.error;
  const engineToo = !!s && !s.voiceEngine.installed && !!s.voiceEngine.size;
  /** Where a download comes from and how big it is, a whole sentence per case. */
  const download = (e: Engine, size: number) => {
    const o = { size: mb(size), engine: mb(s?.voiceEngine.size || 0) };
    return e === "kokoro"
      ? engineToo
        ? t("download.hfGithubEngine", o)
        : t("download.hfGithub", o)
      : engineToo
        ? t("download.hfEngine", o)
        : t("download.hf", o);
  };
  const info = (e: Engine) => (!s ? null : e === "kokoro" ? s.kokoro : { installed: s.installed, size: s.size });
  const it = info(m.id),
    mine = d?.model === m.id;
  return (
    <div className="voice-model">
      <span>
        <b>{m.name}</b>
        <br />
        <span className="muted small">
          {t(m.about)}
          {it?.installed ? "" : ` ${download(m.id, it?.size || 0)}`}
        </span>
      </span>
      {s && !it?.installed && !(fetching && mine) && (
        <div className="row">
          <button type="button" className="btn small" disabled={fetching} onClick={() => act(call("POST", `/${m.id}`))}>
            <Download /> {mine && d?.error ? t("common:actions.tryAgain") : t("download.button", { name: m.name })}
          </button>
        </div>
      )}
      {fetching && mine && d && (
        <div className="row">
          <div className="bar grow">
            <span>
              <LoaderCircle className="spin" />{" "}
              {d.stage === "engine" ? t("download.progressEngine") : t("download.progress", { name: m.name })}
            </span>
            <i>
              <em style={{ width: `${d.total ? (d.received / d.total) * 100 : 0}%` }} />
            </i>
            <b>{d.total ? t("download.received", { received: mb(d.received), total: mb(d.total) }) : mb(d.received)}</b>
          </div>
          <button
            type="button"
            className="icon-btn"
            title={t("download.stopTip")}
            onClick={() => act(call("DELETE", `/${m.id}`))}
          >
            <X />
          </button>
        </div>
      )}
      {mine && d?.error && (
        <span className="msg-error">
          <TriangleAlert /> {d.error}
        </span>
      )}
      {it?.installed && (
        <div className="row">
          <span className="muted small">
            {t("download.done", { size: mb(it.size) })}
            {!s?.voiceEngine.installed ? ` ${t("download.engineMissing")}` : ""}
          </span>
          <span className="fill" />
          {!s?.voiceEngine.installed && (
            <button
              type="button"
              className="btn small"
              disabled={fetching}
              onClick={() => act(call("POST", `/${m.id}`))}
            >
              <Download /> {t("download.getEngine", { size: mb(s?.voiceEngine.size || 0) })}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title={t("download.deleteTip", { name: m.name })}
            onClick={() => {
              stopSpeaking();
              act(call("DELETE", `/${m.id}`));
            }}
          >
            <Trash2 />
          </button>
        </div>
      )}
    </div>
  );
}
