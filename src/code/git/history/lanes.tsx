// How a commit's row of the graph is drawn: its lanes and dot, the lanes that go on past it, and its branches and tags.
import { useTranslation } from "react-i18next";
import { GitBranch, Tag } from "lucide-react";
import type { Row } from "../../git-graph";
import type { GraphCommit } from "../../git-types";
import { H, LW, MAX_LANES, lx } from "./common";

/** The lines of one row, and its dot. */
export function Lines({ row, incoming, outgoing }: { row: Row; incoming: boolean; outgoing: boolean }) {
  const lanes = Math.min(row.width, MAX_LANES),
    w = lanes * LW + 4,
    m = H / 2,
    x = lx(row.col);
  const path = (a: number, b: number): string => {
    if (a === -1) {
      // from the dot down into a lane
      const xb = lx(b);
      if (xb === x) return `M${x} ${m}V${H}`;
      const r = Math.min(Math.abs(xb - x), m),
        s = Math.sign(xb - x);
      return `M${x} ${m}H${xb - s * r}Q${xb} ${m} ${xb} ${m + r}V${H}`;
    }
    const xa = lx(a);
    if (b === -1) {
      // from a lane above into the dot
      if (xa === x) return `M${x} 0V${m}`;
      const r = Math.min(Math.abs(xa - x), m),
        s = Math.sign(x - xa);
      return `M${xa} 0V${m - r}Q${xa} ${m} ${xa + s * r} ${m}H${x}`;
    }
    const xb = lx(b);
    return xa === xb ? `M${xa} 0V${H}` : `M${xa} 0C${xa} ${m} ${xb} ${m} ${xb} ${H}`;
  };
  return (
    <svg className="gt-lanes" width={w} height={H} aria-hidden="true">
      {row.segs.map((s, i) => (
        <path key={i} d={path(s.a, s.b)} style={{ stroke: `var(--gl${s.c})` }} />
      ))}
      {row.c.head ? (
        <circle className="gt-dot head" cx={x} cy={m} r={4.6} style={{ stroke: `var(--gl${row.color})` }} />
      ) : (
        <circle
          className={`gt-dot${incoming ? " in" : ""}`}
          cx={x}
          cy={m}
          r={incoming ? 3.6 : outgoing ? 4 : 3.4}
          style={{ [incoming ? "stroke" : "fill"]: `var(--gl${row.color})` }}
        />
      )}
    </svg>
  );
}
/** The lanes that go on past a row (under an unfolded commit, beside its files). */
export function Through({ row }: { row: Row }) {
  const w = Math.min(row.width, MAX_LANES) * LW + 4;
  return (
    <svg className="gt-lanes" width={w} height={H} aria-hidden="true">
      {row.below
        .filter((b) => b.col < MAX_LANES)
        .map((b) => (
          <path key={b.col} d={`M${lx(b.col)} 0V${H}`} style={{ stroke: `var(--gl${b.c})` }} />
        ))}
    </svg>
  );
}

export function Chips({ c, upstream, all }: { c: GraphCommit; upstream: string; all?: boolean }) {
  const { t } = useTranslation("codeTools");
  if (!c.refs.length) return null;
  // (In a row, two at most and a count of the rest, so the subject keeps its room; pointing at the row shows them all.)
  const shown = all || c.refs.length <= 2 ? c.refs : c.refs.slice(0, 1),
    rest = c.refs.length - shown.length;
  return (
    <span className="gt-refs">
      {shown.map((r) => (
        <span
          key={r.kind + r.name}
          className={`gt-ref ${r.kind}${r.kind === "remote" && r.name === upstream ? " up" : ""}`}
          title={
            r.kind === "head"
              ? r.name === "HEAD"
                ? t("history.ref.detached")
                : t("history.ref.current", { name: r.name })
              : r.kind === "tag"
                ? t("history.ref.tag", { name: r.name })
                : r.kind === "remote"
                  ? r.name === upstream
                    ? t("history.ref.upstream", { name: r.name })
                    : t("history.ref.remote", { name: r.name })
                  : t("history.ref.branch", { name: r.name })
          }
        >
          {r.kind === "tag" ? <Tag /> : r.kind === "head" ? <GitBranch /> : null}
          <span>{r.name}</span>
        </span>
      ))}
      {rest > 0 && (
        <span
          className="gt-ref more"
          title={c.refs
            .slice(1)
            .map((r) => r.name)
            .join("\n")}
        >
          +{rest}
        </span>
      )}
    </span>
  );
}
