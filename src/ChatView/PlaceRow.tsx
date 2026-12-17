// The end of code mode's row under the message box: where a new chat of a project works (its folder, or a separate
// copy), or "Make it a project" for a code chat that isn't in one; then the references to code.
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Files, Folder, FolderKanban, LoaderCircle } from "lucide-react";
import type { Props } from "./types";

export function PlaceRow({
  looping,
  inProject,
  id,
  apart,
  setApart,
  ofProject,
  onProject,
  locked,
  making,
  makeProject,
  chips,
}: {
  looping: boolean;
  inProject: Props["project"];
  /** The chat's id (null: a new chat), and whether it works in its folder for good. */
  id: string | null;
  apart: boolean;
  setApart: (f: (a: boolean) => boolean) => void;
  ofProject: string;
  onProject: Props["onProject"];
  locked: boolean;
  making: boolean;
  makeProject: () => void;
  chips: ReactNode;
}) {
  const { t } = useTranslation("chat");
  return (
    <>
      {looping ? (
        <span className="steps-place on fixed" title={t("place.loopTip")}>
          <Files /> <span>{t("place.separate")}</span>
        </span>
      ) : inProject?.create && !id ? (
        <button
          type="button"
          className={`steps-place${apart ? " on" : ""}`}
          aria-pressed={apart}
          onClick={() => setApart((a) => !a)}
          title={apart ? (inProject.apart ? t("place.separateBusyTip") : t("place.separateTip")) : t("place.folderTip")}
        >
          {apart ? (
            <>
              <Files /> <span>{t("place.separate")}</span>
            </>
          ) : (
            <>
              <Folder /> <span>{t("place.folder")}</span>
            </>
          )}
        </button>
      ) : (
        !inProject &&
        !ofProject &&
        onProject &&
        id &&
        locked && (
          <button
            type="button"
            className="steps-to-project"
            disabled={making}
            title={t("project.makeTip")}
            onClick={makeProject}
          >
            {making ? <LoaderCircle className="spin" /> : <FolderKanban />} <span>{t("project.make")}</span>
          </button>
        )
      )}
      {chips}
    </>
  );
}
