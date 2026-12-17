// Settings → Voice input, the names to know: words voice input writes as they sound, put right afterwards.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatList } from "../../i18n/format";

/** The names voice input should know (server/voice/: written as they sound, they're put right afterwards). */
export function NamesToKnow() {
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
