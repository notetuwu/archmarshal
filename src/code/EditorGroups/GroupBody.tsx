// A group's body: its editor, the preview beside it (a picture, reading text), a picture, a page, what can't be shown,
// and, while a tab is dragged, where it would land.
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { fmtSize } from "../files";
import { ImageView, MarkdownSide, SiteView, SvgSide, WebView } from "../Previews";
import type { Doc, Edge, Group, Tab, Target } from "../space";
import { isTab, nameOf, type EditorCtx } from "./types";
import type { useSideSplit } from "./useSideSplit";

export function GroupBody({
  ctx,
  group,
  host,
  active,
  tab,
  doc,
  side,
  split,
  sideText,
  dragging,
  over,
  setOver,
  partAt,
  dropped,
}: {
  ctx: EditorCtx;
  group: Group;
  host: RefObject<HTMLDivElement | null>;
  active: string | null;
  tab: Tab | undefined;
  doc: Doc | undefined;
  side: "svg" | "md" | null;
  split: ReturnType<typeof useSideSplit>;
  sideText: string;
  dragging: string | null;
  over: Edge | "middle" | null;
  setOver: (o: Edge | "middle" | null) => void;
  partAt: (e: React.DragEvent) => Edge | "middle";
  dropped: (e: React.DragEvent, to: Target) => void;
}) {
  const { t } = useTranslation("code");
  return (
    <div
      className={`cs-body${side ? ` with-side${split.below ? " below" : ""}${split.dragging ? " sizing" : ""}` : ""}`}
      style={side ? ({ "--cs-text-share": `${(split.share * 100).toFixed(2)}%` } as React.CSSProperties) : undefined}
    >
      <div className="cs-host" ref={host} hidden={doc?.state !== "ready"} />
      {side && (
        <div
          className={`cs-split${split.below ? " flat" : ""}${split.dragging ? " on" : ""}`}
          role="separator"
          aria-orientation={split.below ? "horizontal" : "vertical"}
          title={t("codeSpace.resizeTip")}
          onPointerDown={split.drag}
          onDoubleClick={split.even}
        />
      )}
      {side === "svg" && <SvgSide text={sideText} name={nameOf(tab!)} />}
      {side === "md" && <MarkdownSide text={sideText} />}
      {doc?.state === "image" && active && (
        <ImageView
          root={ctx.at(active).root}
          path={ctx.at(active).rel}
          v={doc.mtime}
          onSize={(w, h) => ctx.sized(active, w, h)}
        />
      )}
      {group.tabs
        .filter((t) => t.web)
        .map((t) => (
          <div key={t.path} className="cs-web-wrap" hidden={t.path !== active}>
            {t.web!.site ? (
              <SiteView url={t.web!.path} onUrl={(u) => ctx.webAt(t.path, u)} />
            ) : (
              <WebView
                root={ctx.at(t.web!.path).root}
                path={ctx.at(t.web!.path).rel}
                n={ctx.siteN}
                onPath={(p0) => {
                  const p = ctx.at(t.web!.path).prefix + p0;
                  ctx.webAt(t.path, p);
                }}
              />
            )}
          </div>
        ))}
      {doc?.state === "loading" && (
        <div className="cs-none">
          <LoaderCircle className="spin" /> {t("editorGroups.loading")}
        </div>
      )}
      {doc?.state === "error" && (
        <div className="cs-none warn">
          <TriangleAlert />
          <span>{doc.error}</span>
          <button type="button" className="btn small" onClick={() => active && ctx.retry(active)}>
            <RefreshCw /> {t("common:actions.tryAgain")}
          </button>
        </div>
      )}
      {doc?.state === "binary" && (
        <div className="cs-none">
          <span>
            {doc.size
              ? t("editorGroups.binarySize", { name: nameOf(tab!), size: fmtSize(doc.size) })
              : t("editorGroups.binary", { name: nameOf(tab!) })}
          </span>
        </div>
      )}
      {doc?.state === "big" && (
        <div className="cs-none">
          <span>{t("editorGroups.big", { name: nameOf(tab!), size: fmtSize(doc.size) })}</span>
        </div>
      )}
      {dragging && (
        <div
          className="cs-dropzone"
          onDragOver={(e) => {
            if (isTab(e)) {
              e.preventDefault();
              const p = partAt(e);
              if (p !== over) setOver(p);
            }
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => {
            const p = partAt(e);
            dropped(e, p === "middle" ? { group: group.id } : { edge: p, of: group.id });
          }}
        >
          {over && <div className={`cs-drop ${over}`} />}
        </div>
      )}
    </div>
  );
}
