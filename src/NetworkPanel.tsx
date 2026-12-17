// Settings → Local models → Other computers: model servers on the person's other computers (a Raspberry Pi with
// Ollama, a PC with llama.cpp's server or LM Studio). Each is a server in ai.servers with what it speaks; this lists the
// ones on the network, tests an address (what answers, how fast), shows a computer's models, and adds, edits and
// removes them. Keys stay on the server (server/machines.ts); the page only learns whether one is set.
import { askConfirm } from "./Ask";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2, TriangleAlert, Zap } from "lucide-react";
import { looseAddress, placeOfServer, placeOfUrl, type ServerKind } from "../shared/network";
import type { ServerView, Source } from "../shared/types";
import { api, post } from "./api";
import { formatNumber } from "./i18n/format";

interface MachineModel {
  name: string;
  size?: number;
  params?: string;
  loaded?: boolean;
}
interface Test {
  ok: boolean;
  kind?: ServerKind;
  baseUrl?: string;
  ms?: number;
  models: MachineModel[];
  error?: string;
  keyInTheOpen?: boolean;
}
type Draft = ServerView & { apiKey?: string; speaks: ServerKind | "auto"; mine: boolean };

/** The servers on the person's network, as Settings lists them here (the rest stay under Online models). */
export const onNetwork = (s: ServerView) => placeOfServer(s) === "network";

const gb = (bytes: number) => formatNumber(bytes / 1024 ** 3, { maximumFractionDigits: 1 });

export function NetworkPanel({
  servers,
  sources,
  save,
}: {
  servers: ServerView[];
  sources: Source[];
  save: (list: (ServerView & { apiKey?: string })[]) => Promise<boolean>;
}) {
  const { t } = useTranslation("settings");
  const mine = servers.filter(onNetwork);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [test, setTest] = useState<Test | "testing" | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [models, setModels] = useState<Record<string, Test | "loading">>({});
  const source = (id: string) => sources.find((s) => s.id === id);

  useEffect(() => {
    setTest(null);
  }, [draft?.baseUrl, draft?.apiKey]);

  const look = (s: ServerView) => {
    if (open === s.id) return setOpen(null);
    setOpen(s.id);
    setModels((m) => ({ ...m, [s.id]: "loading" }));
    api<Test>(`/api/machines/${encodeURIComponent(s.id)}`)
      .then((r) => setModels((m) => ({ ...m, [s.id]: r })))
      .catch(() => setModels((m) => ({ ...m, [s.id]: { ok: false, models: [], error: "not answering" } })));
  };
  const runTest = async (d: Draft): Promise<Test> => {
    setTest("testing");
    const r = await post<Test>("/api/machines/test", {
      address: d.baseUrl,
      kind: d.speaks,
      id: d.id,
      ...(d.apiKey?.trim() ? { apiKey: d.apiKey.trim() } : {}),
    }).catch((): Test => ({ ok: false, models: [], error: "not answering" }));
    setTest(r);
    return r;
  };
  const submit = async (d: Draft) => {
    // (What it speaks: as picked, else as the test found, else tested now; Ollama's usual port says Ollama.)
    let kind: ServerKind | undefined =
      d.speaks === "auto" ? (test && test !== "testing" && test.kind) || undefined : d.speaks;
    if (!kind) kind = (await runTest(d)).kind || (/:11434\b/.test(d.baseUrl) ? "ollama" : "openai");
    const typed = looseAddress(d.baseUrl);
    const byAddress = typed ? placeOfUrl(typed.root) === "network" : false;
    const { speaks: _s, mine: own, ...rest } = d;
    const entry = { ...rest, kind, own: own === byAddress ? undefined : own };
    if (
      await save(
        servers.some((x) => x.id === d.id) ? servers.map((x) => (x.id === d.id ? entry : x)) : [...servers, entry],
      )
    ) {
      setDraft(null);
      setTest(null);
    }
  };

  const testLine = (r: Test, name: string) =>
    r.ok
      ? t("network.test.ok", {
          count: r.models.length,
          kind: r.kind === "ollama" ? "Ollama" : t("network.speaks.openai"),
          ms: formatNumber(r.ms || 0),
        })
      : r.error === "the key was refused"
        ? t("network.test.keyRefused")
        : r.error === "something answered, but not a model server"
          ? t("network.test.notModels")
          : r.error === "That isn't an address."
            ? t("network.test.badAddress")
            : t("network.notAnswering", { name });

  const state = (s: ServerView) => {
    const src = source(s.id);
    if (!src) return <span className="state">{t("status.notChecked")}</span>;
    if (src.models)
      return (
        <span className={`state${src.stale ? "" : " up"}`} title={src.stale ? t("network.staleTip") : undefined}>
          {src.stale
            ? t("network.stale", { count: src.models })
            : src.ms != null
              ? t("network.answers", { count: src.models, ms: formatNumber(src.ms) })
              : t("status.models", { count: src.models })}
        </span>
      );
    if (src.note === "not answering")
      return <span className="state down">{t("network.notAnswering", { name: s.name })}</span>;
    if (src.note === "running, no models yet") return <span className="state">{t("status.noModels")}</span>;
    return <span className="state down">{src.note === "the key was refused" ? t("status.keyRefused") : src.note}</span>;
  };

  const typedPlace = draft
    ? (() => {
        const a = looseAddress(draft.baseUrl);
        return a ? placeOfUrl(a.root) : null;
      })()
    : null;

  return (
    <>
      <p className="lead">{t("network.lead")}</p>
      <div className="box">
        {mine.length > 0 && (
          <div className="rows">
            {mine.map((s) =>
              draft?.id === s.id ? null : (
                <div key={s.id} className="lib">
                  <div className="src">
                    <b>
                      <button className="link-btn" onClick={() => look(s)} aria-expanded={open === s.id}>
                        {open === s.id ? <ChevronDown /> : <ChevronRight />} {s.name}
                      </button>
                    </b>
                    <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
                      {state(s)}
                      <button
                        className="icon-btn"
                        title={t("cloud.servers.editTip", { name: s.name })}
                        onClick={() => setDraft({ ...s, speaks: s.kind || "openai", mine: true })}
                      >
                        <Pencil />
                      </button>
                      <button
                        className="icon-btn"
                        title={t("cloud.servers.removeTip", { name: s.name })}
                        onClick={async () => {
                          if (
                            await askConfirm({
                              ask: t("network.removeConfirm", { name: s.name }),
                              ok: t("common:actions.remove"),
                              danger: true,
                            })
                          )
                            void save(servers.filter((x) => x.id !== s.id));
                        }}
                      >
                        <Trash2 />
                      </button>
                    </span>
                    <small>
                      {[
                        s.baseUrl,
                        s.kind === "ollama" ? "Ollama" : t("network.speaks.openai"),
                        s.keyHint ? t("network.keyHint", { hint: s.keyHint }) : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </div>
                  {open === s.id &&
                    (() => {
                      const m = models[s.id];
                      if (!m || m === "loading")
                        return <small className="muted">{t("network.listing", { name: s.name })}</small>;
                      if (!m.ok) return <small className="warn">{testLine(m, s.name)}</small>;
                      if (!m.models.length)
                        return (
                          <small className="muted">
                            {s.kind === "ollama" ? t("network.noModelsOllama") : t("network.noModels")}
                          </small>
                        );
                      return (
                        <>
                          {m.models.map((x) => (
                            <div className="src size" key={x.name}>
                              <span>{x.name}</span>
                              {x.loaded ? <span className="state up">{t("ollama.loaded")}</span> : <span />}
                              <small>
                                {[x.size ? t("strata.gb", { size: gb(x.size) }) : "", x.params || ""]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            </div>
                          ))}
                          {s.kind === "ollama" && <small className="muted">{t("network.pullThere")}</small>}
                        </>
                      );
                    })()}
                </div>
              ),
            )}
          </div>
        )}
        {!mine.length && !draft && <span className="muted">{t("network.none")}</span>}

        {draft ? (
          <form
            className="box inset"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.baseUrl.trim()) void submit(draft);
            }}
          >
            <div className="grid3">
              <label className="field">
                {t("cloud.servers.name")}
                <input
                  autoFocus
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder={t("network.namePlaceholder")}
                />
              </label>
              <label className="field">
                {t("network.address")}
                <input
                  value={draft.baseUrl}
                  onChange={(e) => {
                    const v = e.target.value,
                      a = looseAddress(v);
                    setDraft({ ...draft, baseUrl: v, mine: a ? placeOfUrl(a.root) !== "online" : draft.mine });
                  }}
                  placeholder="raspberrypi.local:11434"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                {t("cloud.servers.key")}
                <input
                  type="password"
                  autoComplete="off"
                  value={draft.apiKey ?? ""}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder={
                    draft.keyHint
                      ? t("cloud.servers.keySavedPlaceholder", { hint: draft.keyHint })
                      : t("cloud.servers.keyPlaceholder")
                  }
                />
              </label>
            </div>
            <div className="row">
              <span>{t("network.speaks.label")}</span>
              <div className="seg">
                {(
                  [
                    ["auto", "network.speaks.auto"],
                    ["ollama", "network.speaks.ollama"],
                    ["openai", "network.speaks.openai"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    type="button"
                    key={k}
                    className={draft.speaks === k ? "on" : ""}
                    onClick={() => setDraft({ ...draft, speaks: k })}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            </div>
            {typedPlace && typedPlace !== "here" && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft.mine}
                  onChange={(e) => setDraft({ ...draft, mine: e.target.checked })}
                />
                <span>
                  {t("network.mine")}{" "}
                  <span className="muted">{draft.mine ? t("network.mineOn") : t("network.mineOff")}</span>
                </span>
              </label>
            )}
            {typedPlace === "online" && (draft.apiKey?.trim() || draft.keyHint) && /^\s*http:/i.test(draft.baseUrl) && (
              <span className="warn small">
                <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {t("network.keyInTheOpen")}
              </span>
            )}
            {test === "testing" && <span className="muted small">{t("network.testing")}</span>}
            {test && test !== "testing" && (
              <span className={`small ${test.ok ? "muted" : "warn"}`}>
                {testLine(test, draft.name || draft.baseUrl)}
              </span>
            )}
            {test && test !== "testing" && test.keyInTheOpen && !/^\s*http:/i.test(draft.baseUrl) && (
              <span className="warn small">
                <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {t("network.keyInTheOpen")}
              </span>
            )}
            <div className="row">
              <button className="btn primary small" disabled={!draft.baseUrl.trim() || test === "testing"}>
                {t("common:actions.save")}
              </button>
              <button
                type="button"
                className="btn small"
                disabled={!draft.baseUrl.trim() || test === "testing"}
                onClick={() =>
                  void runTest(draft).then((r) => {
                    if (r.ok && draft.speaks === "auto" && r.kind) setDraft((d) => (d ? { ...d, speaks: r.kind! } : d));
                  })
                }
              >
                <Zap /> {t("network.test.button")}
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  setDraft(null);
                  setTest(null);
                }}
              >
                {t("common:actions.cancel")}
              </button>
            </div>
          </form>
        ) : (
          <div className="row">
            <button
              className="btn small"
              onClick={() =>
                setDraft({
                  id: `s${Date.now().toString(36)}`,
                  name: "",
                  baseUrl: "",
                  keyHint: "",
                  speaks: "auto",
                  mine: true,
                })
              }
            >
              <Plus /> {t("network.add")}
            </button>
          </div>
        )}
        <details className="fold">
          <summary>{t("network.howTitle")}</summary>
          <span className="muted">{t("network.how")}</span>
        </details>
      </div>
    </>
  );
}
