// The side bar folded to a rail (by its button, Ctrl+B, or in a narrow room): a button to unfold it, the projects opened lately, Go to a file,
// follow, and whether the harness works.
import { useTranslation } from "react-i18next";
import { LoaderCircle, Locate, LocateFixed, LocateOff, PanelLeftOpen, Search } from "lucide-react";
import { ProjectRow } from "../../projects/Switch";
import type { Core } from "./core";
import { BackOut } from "./InsideHead";

export function Rail({ c }: { c: Core }) {
  const { t } = useTranslation("code");
  const { setRailed, withKey, goToFile, follow, paused, toggleFollow, busy, inside } = c;
  const followBtn = (
    <button
      type="button"
      className={`icon-btn cs-follow${follow ? (paused ? " paused" : " on") : ""}`}
      onClick={toggleFollow}
      aria-pressed={follow}
      title={
        !follow
          ? t("codeSpace.follow.startTip")
          : paused
            ? t("codeSpace.follow.resumeTip")
            : t("codeSpace.follow.stopTip")
      }
    >
      {!follow ? <LocateOff /> : paused ? <Locate /> : <LocateFixed />}
    </button>
  );
  return (
    <nav className="cs-rail" aria-label={t("codeSpace.filesAria")}>
      {inside && <BackOut inside={inside} />}
      <button type="button" className="icon-btn" title={t("codeSpace.expandTip")} onClick={() => setRailed(false)}>
        <PanelLeftOpen />
      </button>
      {inside && <ProjectRow id={inside.id} />}
      <button
        type="button"
        className="icon-btn"
        title={withKey(t("codeSpace.goTo.tip"), "code.goToFile")}
        onClick={goToFile}
      >
        <Search />
      </button>
      {followBtn}
      {busy && (
        <span className="cs-rail-busy" title={t("codeSpace.workingTip")}>
          <LoaderCircle className="spin" />
        </span>
      )}
    </nav>
  );
}
