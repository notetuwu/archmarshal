// The files that go along with the email being written: those carried from an email in the account, and those
// added; each can be taken off.
import { Paperclip, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { size } from "./html";
import type { Attached, Draft } from "./types";

interface Props {
  d: Draft;
  files: Attached[];
  setFiles: (files: Attached[]) => void;
  set: (patch: Partial<Draft>) => void;
  touched: () => void;
}

export function ComposeFiles({ d, files, setFiles, set, touched }: Props) {
  const { t } = useTranslation("mail");
  return (
    <div className="compose-files">
      {(d.carry?.files || []).map((f) => (
        <span className="chip" key={`o${f.n}`}>
          <Paperclip /> {f.name} {f.size ? <span className="muted">{size(f.size)}</span> : null}
          <button
            title={t("common:actions.remove")}
            onClick={() => set({ carry: { id: d.carry!.id, files: d.carry!.files.filter((x) => x.n !== f.n) } })}
          >
            <X />
          </button>
        </span>
      ))}
      {files.map((f, i) => (
        <span className="chip" key={i}>
          <Paperclip /> {f.name} <span className="muted">{size(f.size)}</span>
          <button
            title={t("common:actions.remove")}
            onClick={() => {
              setFiles(files.filter((_, n) => n !== i));
              touched();
            }}
          >
            <X />
          </button>
        </span>
      ))}
    </div>
  );
}
