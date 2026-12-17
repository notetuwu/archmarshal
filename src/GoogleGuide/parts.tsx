// The steps of setting up the Google client, each said two ways: guided (what the page is, why, what to press) and
// quick (a line or two). Built for the language shown and for what's being asked for (Drive, Cloud).
import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { ApiPage, Box, HOME, Link, PRIVACY, type Part, type Say } from "./bits";

interface Args {
  t: TFunction<"settings">;
  T: Say;
  drive: boolean;
  cloud: boolean;
  /** The fields the client's ID and secret are pasted into. */
  clientFields: ReactNode;
}

export function guideParts({ t, T, drive, cloud, clientFields }: Args): Part[] {
  const apis = 1 + (drive ? 1 : 0) + (cloud ? 2 : 0);
  return [
    {
      id: "project",
      title: t("guide.project.title"),
      setupOnly: true,
      what: T("guide.project.what"),
      why: T("guide.project.why"),
      how: [T("guide.project.how1"), T("guide.project.how2"), T("guide.project.how3"), T("guide.project.how4")],
      short: T("guide.project.short"),
      links: <Link href="https://console.cloud.google.com/">{t("guide.project.link")}</Link>,
    },
    {
      id: "apis",
      title: apis > 1 ? t("guide.apis.titleMany", { count: apis }) : t("guide.apis.titleOne"),
      what: apis > 1 ? T("guide.apis.whatMany") : T("guide.apis.whatOne"),
      why: (
        <>
          {apis > 1 ? T("guide.apis.whyMany") : T("guide.apis.whyOne")}
          {drive && <> {T("guide.apis.whyDrive")}</>}
          {cloud && <> {T("guide.apis.whyCloud")}</>}
        </>
      ),
      how: [apis > 1 ? T("guide.apis.howMany") : T("guide.apis.howOne")],
      short: apis > 1 ? T("guide.apis.shortMany") : T("guide.apis.shortOne"),
      links: (
        <>
          <ApiPage id="gmail.googleapis.com" name="Gmail API" />
          {drive && <ApiPage id="drive.googleapis.com" name="Google Drive API" />}
          {cloud && (
            <>
              <ApiPage id="serviceusage.googleapis.com" name="Service Usage API" />
              <ApiPage id="cloudbilling.googleapis.com" name="Cloud Billing API" />
            </>
          )}
        </>
      ),
    },
    {
      id: "brand",
      title: t("guide.brand.title"),
      setupOnly: true,
      what: T("guide.brand.what"),
      why: T("guide.brand.why"),
      how: [
        T("guide.brand.how1"),
        T("guide.brand.how2"),
        T("guide.brand.how3"),
        T("guide.brand.how4"),
        T("guide.brand.how5"),
        T("guide.brand.how6"),
      ],
      short: T("guide.brand.short"),
      links: <Link href="https://console.cloud.google.com/auth/branding">{t("guide.brand.link")}</Link>,
    },
    {
      id: "domain",
      title: t("guide.domain.title"),
      setupOnly: true,
      what: T("guide.domain.what"),
      why: T("guide.domain.why"),
      how: [T("guide.domain.how1"), T("guide.domain.how2"), T("guide.domain.how3"), T("guide.domain.how4")],
      short: T("guide.domain.short"),
      links: <Link href="https://console.cloud.google.com/auth/branding">{t("guide.brand.link")}</Link>,
      fields: (
        <>
          <div className="wz-form">
            <h4>{t("guide.domain.appDomain")}</h4>
            <Box name={t("guide.domain.homePage")} value={HOME} />
            <Box name={t("guide.domain.privacy")} value={PRIVACY} />
            <Box name={t("guide.domain.terms")} note={t("guide.domain.leaveEmpty")} />
            <h4>{t("guide.domain.authorized")}</h4>
            <Box name={T("guide.domain.addDomain")} value="github.com" />
          </div>
          <details className="fold">
            <summary>{t("guide.domain.help.title")}</summary>
            <ul className="wz-help">
              <li>{T("guide.domain.help.find")}</li>
              <li>{T("guide.domain.help.domainRed")}</li>
              <li>{T("guide.domain.help.linkRed")}</li>
              <li>{T("guide.domain.help.save")}</li>
              <li>{T("guide.domain.help.verify")}</li>
            </ul>
          </details>
        </>
      ),
    },
    {
      id: "publish",
      title: t("guide.publish.title"),
      setupOnly: true,
      what: T("guide.publish.what"),
      why: T("guide.publish.why"),
      how: [T("guide.publish.how1"), T("guide.publish.how2")],
      short: T("guide.publish.short"),
      links: <Link href="https://console.cloud.google.com/auth/audience">{t("guide.publish.link")}</Link>,
    },
    {
      id: "client",
      title: t("guide.client.title"),
      setupOnly: true,
      what: T("guide.client.what"),
      why: T("guide.client.why"),
      warn: T("guide.client.warn"),
      how: [T("guide.client.how1"), T("guide.client.how2"), T("guide.client.how3")],
      short: T("guide.client.short"),
      links: <Link href="https://console.cloud.google.com/auth/clients">{t("guide.client.link")}</Link>,
      fields: clientFields,
    },
  ];
}
