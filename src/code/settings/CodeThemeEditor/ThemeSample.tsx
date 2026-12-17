// A few lines of code in the theme's colours, at the left of the theme editor; a click on a piece goes to its kind.
import { useTranslation } from "react-i18next";
import { OWN_SAMPLE, ownKindOf, ownStack } from "../../ext/codeTheme/own";
import type { Matcher } from "../../ext/codeTheme/match";

export function ThemeSample({ m, at, show }: { m: Matcher; at: string; show: (kind: string) => void }) {
  const { t } = useTranslation("codeTools");
  return (
    <pre className="cte-sample" style={{ background: m.ui.bg, color: m.ui.fg }} title={t("themeEditor.sampleTip")}>
      {OWN_SAMPLE.map((line, i) => (
        <div
          key={i}
          className={i === 9 ? "cte-line" : undefined}
          style={i === 9 && m.ui.line ? { background: m.ui.line } : undefined}
        >
          <i style={{ color: i === 9 ? m.ui.numberActive || m.ui.number : m.ui.number }}>
            {String(i + 1).padStart(2, " ")}
          </i>
          {line.map((tok, j) => {
            const l = m.look(ownStack(tok)),
              kind = ownKindOf(tok);
            const sel = i === 2 && j === 2;
            return (
              <span
                key={j}
                role={kind ? "button" : undefined}
                className={`${kind ? "pick" : ""}${kind && kind === at ? " at" : ""}`}
                style={{
                  color: l.color || undefined,
                  fontStyle: l.style & 1 ? "italic" : undefined,
                  fontWeight: l.style & 2 ? 700 : undefined,
                  background: sel ? m.ui.selection : undefined,
                }}
                onClick={() => show(kind)}
              >
                {tok[0]}
              </span>
            );
          })}
          {i === 9 && <b style={{ background: m.ui.cursor }} />}
          {line.length === 0 && " "}
        </div>
      ))}
    </pre>
  );
}
