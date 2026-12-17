// The files whose name has what's typed, best first: the flat list under the find field above the tree.
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle } from "lucide-react";
import { baseName, dirName, fileKind } from "../files";

/** The files whose name has what's typed, best first. */
export function FoundFiles({
  query,
  hits,
  walking,
  at,
  onAt,
  onOpen,
}: {
  query: string;
  hits: string[];
  walking: boolean;
  at: number;
  onAt: (i: number) => void;
  onOpen: (path: string) => void;
}) {
  const { t } = useTranslation("code");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
  }, [at]);
  return (
    <div className="cs-tree cs-found" ref={box} role="listbox" aria-label={t("fileTree.found.aria")}>
      {!hits.length && (
        <div className="cs-note">
          {walking ? (
            <>
              <LoaderCircle className="spin" />
              <span>{t("fileTree.found.searching")}</span>
            </>
          ) : (
            <span>{t("fileTree.found.empty", { query })}</span>
          )}
        </div>
      )}
      {hits.map((p, i) => {
        const { Icon, tint } = fileKind(baseName(p));
        return (
          <div
            key={p}
            role="option"
            aria-selected={i === at}
            className={`cs-row${i === at ? " sel on" : ""}`}
            title={p}
            onMouseMove={() => {
              if (i !== at) onAt(i);
            }}
            onClick={() => onOpen(p)}
          >
            <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
            <span className="cs-label">{baseName(p)}</span>
            <small>{dirName(p)}</small>
          </div>
        );
      })}
      {hits.length > 0 && walking && (
        <div className="cs-note">
          <LoaderCircle className="spin" />
          <span>{t("fileTree.found.searching")}</span>
        </div>
      )}
    </div>
  );
}
