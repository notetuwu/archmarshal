// The form that adds or changes a computer's server: its name, address and key, what it speaks, whether it counts as
// on the network, and a test of it.
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { TriangleAlert, Zap } from "lucide-react";
import { looseAddress, placeOfUrl } from "../../../../shared/network";
import { testLine, type Draft, type Test } from "./words";

interface Props {
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft | null>>;
  test: Test | "testing" | null;
  setTest: (t: Test | null) => void;
  runTest: (d: Draft) => Promise<Test>;
  submit: (d: Draft) => Promise<void>;
}

export function MachineForm({ draft, setDraft, test, setTest, runTest, submit }: Props) {
  const { t } = useTranslation("settings");
  const typedPlace = (() => {
    const a = looseAddress(draft.baseUrl);
    return a ? placeOfUrl(a.root) : null;
  })();
  return (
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
            {t("network.mine")} <span className="muted">{draft.mine ? t("network.mineOn") : t("network.mineOff")}</span>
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
        <span className={`small ${test.ok ? "muted" : "warn"}`}>{testLine(t, test, draft.name || draft.baseUrl)}</span>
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
  );
}
