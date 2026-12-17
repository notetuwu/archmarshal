// Strata's page, the Find tab: its catalog, builds of Hugging Face, and (with only part of its catalog) any by name.
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { CatalogList } from "./CatalogList";
import { HfBuilds } from "./HfBuilds";
import { OtherModel } from "./OtherModel";
import type { Strata } from "./state";
import type { FindState } from "./useFindState";

export function FindTab({ s, f }: { s: Strata; f: FindState }) {
  const { t } = useTranslation("settings");
  const { info } = s;
  const { find, setFind } = f;
  return (
    <div className="box">
      <div className="search-box">
        <Search />
        <input
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder={info.catalogWhole ? t("strata.findPlaceholder") : t("strata.findQwenPlaceholder")}
        />
      </div>
      <CatalogList s={s} f={f} />
      <HfBuilds s={s} f={f} />
      {!info.catalogWhole && <OtherModel s={s} f={f} />}
    </div>
  );
}
