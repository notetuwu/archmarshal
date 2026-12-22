// The button beside an app that has a newer version in the drive it came from: a click installs it; meanwhile, how far
// it is. In the left bar only its icon, over the app's page (`words`) with what it does.
import { ArrowDownToLine } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AppInfo } from "../shared/types";

export function AppUpdate({ a, onUpdate, words }: { a: AppInfo; onUpdate: (a: AppInfo) => void; words?: boolean }) {
  const { t } = useTranslation("common");
  if (!a.update) return null;
  const { version, job } = a.update,
    going = job && !job.done;
  const step = !going
    ? ""
    : job.step === "download"
      ? t("appUpdate.download", { percent: job.percent })
      : job.step === "unpack"
        ? t("appUpdate.unpack")
        : t("appUpdate.start");
  const tip = going ? step : t("appUpdate.tip", { name: a.name, version });
  const icon = going ? <span className="sx-spin" /> : <ArrowDownToLine />;
  // (The row it's in is a button itself: its click isn't the row's.)
  const click = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!going) onUpdate(a);
  };
  return words ? (
    <button type="button" className="btn primary small" disabled={!!going} title={tip} onClick={click}>
      {icon} {going ? step : t("appUpdate.to", { version })}
    </button>
  ) : (
    <span role="button" className="app-update" title={tip} onClick={click}>
      {icon}
    </span>
  );
}
