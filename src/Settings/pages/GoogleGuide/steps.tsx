// The screens of the Google guide in their order: quick, one checklist; guided, an introduction (when setting up)
// and one screen per part; then signing in.
import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { warning, type Part, type Say } from "./bits";

export interface Step {
  id: string;
  title: string;
  body: ReactNode;
  /** Before going on (saving the client): false stays. */
  next?: () => Promise<boolean>;
}

/** Quick: every part in a line or two, on one screen. */
function Checklist({ list }: { list: Part[] }) {
  return (
    <>
      {list.map((p) => (
        <div key={p.id}>{warning(p.warn)}</div>
      ))}
      <ol className="wz-list">
        {list.map((p) => (
          <li key={p.id}>
            <b>{p.title}</b>
            <p>{p.short}</p>
            <p className="wz-links">{p.links}</p>
            {p.fields}
          </li>
        ))}
      </ol>
    </>
  );
}

/** Guided: one part, what it is, why, and what to do. */
function PartBody({ p, t }: { p: Part; t: TFunction<"settings"> }) {
  return (
    <>
      {warning(p.warn)}
      <dl className="wz-explain">
        <dt>{t("guide.whatThis")}</dt>
        <dd>{p.what}</dd>
        <dt>{t("guide.whyThis")}</dt>
        <dd>{p.why}</dd>
      </dl>
      <p className="wz-links">{p.links}</p>
      <ol className="wz-how">
        {p.how.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ol>
      {p.fields}
    </>
  );
}

interface Args {
  t: TFunction<"settings">;
  T: Say;
  mode: "guided" | "quick" | "";
  /** The whole setup, not only what's still needed. */
  setup: boolean;
  list: Part[];
  saveClient: () => Promise<boolean>;
  signIn: ReactNode;
}

export function guideSteps({ t, T, mode, setup, list, saveClient, signIn }: Args): Step[] {
  return [
    ...(mode === "quick"
      ? [
          {
            id: "checklist",
            title: t("guide.checklist"),
            next: saveClient,
            body: <Checklist list={list} />,
          },
        ]
      : [
          ...(setup
            ? [
                {
                  id: "intro",
                  title: t("guide.intro.title"),
                  body: (
                    <>
                      <p>{T("guide.intro.why")}</p>
                      <ul>
                        <li>{T("guide.intro.what")}</li>
                        <li>{T("guide.intro.time")}</li>
                        <li>{T("guide.intro.cost")}</li>
                      </ul>
                      <p>{T("guide.intro.tabs")}</p>
                    </>
                  ),
                },
              ]
            : []),
          ...list.map((p) => ({
            id: p.id,
            title: p.title,
            next: p.id === "client" ? saveClient : undefined,
            body: <PartBody p={p} t={t} />,
          })),
        ]),
    {
      id: "signin",
      title: t("guide.signin.title"),
      body: signIn,
    },
  ];
}
