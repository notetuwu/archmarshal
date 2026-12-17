// Settings → Local models → Other computers: model servers on the person's other computers (a Raspberry Pi with
// Ollama, a PC with llama.cpp's server or LM Studio). Each is a server in ai.servers with what it speaks; this lists the
// ones on the network, tests an address (what answers, how fast), shows a computer's models, and adds, edits and
// removes them. Keys stay on the server (server/machines.ts); the page only learns whether one is set.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { looseAddress, placeOfUrl, type ServerKind } from "../../../../shared/network";
import type { ServerView, Source } from "../../../../shared/types";
import { api, post } from "../../../api";
import { MachineForm } from "./MachineForm";
import { MachineRow } from "./MachineRow";
import { onNetwork, type Draft, type Test } from "./words";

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

  return (
    <>
      <p className="lead">{t("network.lead")}</p>
      <div className="box">
        {mine.length > 0 && (
          <div className="rows">
            {mine.map((s) =>
              draft?.id === s.id ? null : (
                <MachineRow
                  key={s.id}
                  s={s}
                  src={source(s.id)}
                  isOpen={open === s.id}
                  look={look}
                  models={models[s.id]}
                  setDraft={setDraft}
                  remove={() => void save(servers.filter((x) => x.id !== s.id))}
                />
              ),
            )}
          </div>
        )}
        {!mine.length && !draft && <span className="muted">{t("network.none")}</span>}

        {draft ? (
          <MachineForm
            draft={draft}
            setDraft={setDraft}
            test={test}
            setTest={setTest}
            runTest={runTest}
            submit={submit}
          />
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
