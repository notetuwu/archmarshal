// Settings → Voice input: which model turns speech into text (server/voice.ts). Nothing of it comes with the app: each
// model is a download here, and the first one also brings the engine both run on. The one picked is used; removing the
// last one removes the engine too.
import { useEffect, useState } from "react";
import { Download, LoaderCircle, Trash2, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatList, formatNumber } from "./i18n/format";

type Model = "whisper" | "parakeet" | "ultra";
interface Engines {
  engine: Model | null;
  chosen: Model;
  available: boolean;
  voiceEngine: { installed: boolean; size: number; bundled: boolean };
  whisper: { installed: boolean; size: number };
  parakeet: { installed: boolean; size: number };
  ultra: { installed: boolean; size: number };
  download?: { model: Model; stage: "engine" | "model"; received: number; total: number; error?: string };
}
const mb = (n: number) => formatNumber(Math.round(n / 1e6), { style: "unit", unit: "megabyte" });
const call = async (method: string, path: string, body?: unknown): Promise<Engines> => {
  const r = await fetch(`/api/voice${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};

/** `name`: a key, or the name itself when it needs no words around it; `short`: the name in buttons and tooltips. */
const MODELS: { id: Model; name: string; short: string; about: string }[] = [
  { id: "ultra", name: "voiceSettings.ultra", short: "Parakeet Ultra", about: "voiceSettings.ultraAbout" },
  { id: "parakeet", name: "voiceSettings.parakeet", short: "Parakeet", about: "voiceSettings.parakeetAbout" },
  { id: "whisper", name: "voiceSettings.whisper", short: "Whisper", about: "voiceSettings.whisperAbout" },
];

export function VoiceSettings({ brand }: { brand: string }) {
  const { t } = useTranslation("voice");
  const [e, setE] = useState<Engines | null>(null);
  const [error, setError] = useState("");
  const d = e?.download,
    fetching = !!d && !d.error;

  useEffect(() => {
    call("GET", "").then(setE, (x) => setError((x as Error).message));
  }, []);
  // While it downloads, the bar follows along.
  useEffect(() => {
    if (!fetching) return;
    const t = setInterval(() => call("GET", "").then(setE, () => {}), 700);
    return () => clearInterval(t);
  }, [fetching]);
  const act = (p: Promise<Engines>) => {
    setError("");
    p.then(setE, (x) => setError((x as Error).message));
  };
  // (The engine comes along with the first model, once: said beside each download while it isn't here.)
  const engineToo = !!e && !e.voiceEngine.installed && !!e.voiceEngine.size;

  return (
    <>
      <p className="lead">{t("voiceSettings.lead")}</p>
      <div className="box">
        {MODELS.map((m) => {
          const info = e?.[m.id],
            mine = d?.model === m.id;
          return (
            <div className="voice-model" key={m.id}>
              <label className="check">
                <input
                  type="radio"
                  name="voice-engine"
                  disabled={!info?.installed}
                  checked={!!info?.installed && e?.engine === m.id}
                  onChange={() => act(call("PUT", "/engine", { engine: m.id }))}
                />
                <span>
                  <b>{t(m.name)}</b>
                  <br />
                  <span className="muted small">
                    {t(m.about)}{" "}
                    {info?.installed
                      ? t("download.done", { size: mb(info.size) })
                      : engineToo
                        ? t("download.hfEngine", { size: mb(info?.size || 0), engine: mb(e?.voiceEngine.size || 0) })
                        : t("download.hf", { size: mb(info?.size || 0) })}
                  </span>
                </span>
              </label>
              {e && !info?.installed && !(fetching && mine) && (
                <div className="row">
                  <button className="btn small" disabled={fetching} onClick={() => act(call("POST", `/${m.id}`))}>
                    <Download />{" "}
                    {mine && d?.error ? t("common:actions.tryAgain") : t("download.button", { name: m.short })}
                  </button>
                </div>
              )}
              {fetching && mine && d && (
                <div className="row">
                  <div className="bar grow">
                    <span>
                      <LoaderCircle className="spin" />{" "}
                      {d.stage === "engine" ? t("download.progressEngine") : t("download.progress", { name: m.short })}
                    </span>
                    <i>
                      <em style={{ width: `${d.total ? (d.received / d.total) * 100 : 0}%` }} />
                    </i>
                    <b>
                      {d.total
                        ? t("download.received", { received: mb(d.received), total: mb(d.total) })
                        : mb(d.received)}
                    </b>
                  </div>
                  <button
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
              {info?.installed && (
                <div className="row">
                  <span className="muted small">
                    {e?.engine === m.id ? t("download.inUse") : t("download.downloaded")}
                    {info.installed && !e?.voiceEngine.installed ? ` ${t("download.engineMissing")}` : ""}
                  </span>
                  {!e?.voiceEngine.installed && (
                    <button className="btn small" disabled={fetching} onClick={() => act(call("POST", `/${m.id}`))}>
                      <Download /> {t("download.getEngine", { size: mb(e?.voiceEngine.size || 0) })}
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    title={
                      MODELS.filter((x) => e?.[x.id].installed).length > 1
                        ? t("download.deleteTip", { name: m.short })
                        : t("download.deleteLastTip", { name: m.short })
                    }
                    onClick={() => act(call("DELETE", `/${m.id}`))}
                  >
                    <Trash2 />
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {error && (
          <span className="msg-error">
            <TriangleAlert /> {error}
          </span>
        )}
      </div>
      <NamesToKnow />
    </>
  );
}

/** The names voice input should know (server/voice.ts: written as they sound, they're put right afterwards). */
function NamesToKnow() {
  const { t } = useTranslation("voice");
  const [words, setWords] = useState<string | null>(null),
    [known, setKnown] = useState<string[]>([]),
    [note, setNote] = useState("");
  const take = (j: { words: string[]; known: string[] }) => {
    setWords(j.words.join(", "));
    setKnown(j.known);
  };
  useEffect(() => {
    fetch("/api/voice/words")
      .then((r) => r.json())
      .then(take, () => setWords(""));
  }, []);
  const save = () => {
    if (words === null) return;
    const list = words
      .split(/[,\n;]+/)
      .map((w) => w.trim())
      .filter(Boolean);
    fetch("/api/voice/words", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ words: list }),
    })
      .then((r) => r.json())
      .then(
        (j) => {
          take(j);
          setNote(t("common:actions.saved"));
        },
        () => setNote(t("voiceSettings.saveError")),
      );
  };
  return (
    <div className="box">
      <label className="field">
        {t("voiceSettings.names")}
        <textarea
          rows={2}
          value={words ?? ""}
          disabled={words === null}
          onChange={(e) => {
            setWords(e.target.value);
            setNote("");
          }}
          onBlur={save}
          placeholder={t("voiceSettings.namesPlaceholder")}
        />
      </label>
      <span className="muted small">
        {t("voiceSettings.namesHint")} {note}
      </span>
      {known.length > 0 && (
        <span className="muted small">{t("voiceSettings.namesKnown", { names: formatList(known) })}</span>
      )}
    </div>
  );
}
