// Whether the breadcrumbs are shown (remembered in the browser), and the setting that switches them.
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { kept } from "../files";

// ---- Shown or not (remembered in the browser) ----
const KEY = "code-breadcrumbs";
let shown = kept.get(KEY, true);
const listeners = new Set<() => void>();
export const crumbsShown = () => shown;
export function setCrumbsShown(on: boolean) {
  shown = on;
  kept.set(KEY, on);
  for (const l of listeners) l();
}
export function useCrumbsShown() {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, crumbsShown);
}

/** Settings → Code editor → Breadcrumbs. */
export function BreadcrumbsSetting() {
  const { t } = useTranslation("code");
  const on = useCrumbsShown();
  return (
    <div className="box">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => setCrumbsShown(e.target.checked)} />{" "}
        {t("breadcrumbs.setting")}
      </label>
    </div>
  );
}
