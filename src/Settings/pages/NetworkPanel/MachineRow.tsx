// One computer of Settings → Other computers: its name (opening the list of its models), how it stands, and its
// edit and remove buttons.
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Pencil, Trash2 } from "lucide-react";
import type { ServerView, Source } from "../../../../shared/types";
import { askConfirm } from "../../../Ask";
import { MachineModels, ServerState } from "./MachineParts";
import type { Draft, Test } from "./words";

interface Props {
  s: ServerView;
  src: Source | undefined;
  isOpen: boolean;
  /** Opens or closes its models (asked when opened). */
  look: (s: ServerView) => void;
  models: Test | "loading" | undefined;
  setDraft: (d: Draft) => void;
  remove: () => void;
}

export function MachineRow({ s, src, isOpen, look, models, setDraft, remove }: Props) {
  const { t } = useTranslation("settings");
  return (
    <div className="lib">
      <div className="src">
        <b>
          <button className="link-btn" onClick={() => look(s)} aria-expanded={isOpen}>
            {isOpen ? <ChevronDown /> : <ChevronRight />} {s.name}
          </button>
        </b>
        <span className="row" style={{ gridRow: "1 / span 2", gridColumn: 2, flexWrap: "nowrap" }}>
          <ServerState s={s} src={src} />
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
                remove();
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
      {isOpen && <MachineModels s={s} m={models} />}
    </div>
  );
}
