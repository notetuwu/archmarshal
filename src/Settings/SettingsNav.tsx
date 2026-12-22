// Settings' left bar: the search field over its places, and either the places in their groups or what was found.
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { i18n } from "../i18n";
import { placeShown, type Place, type SettingsAt } from "./at";
import { PLACES } from "./places";
import { INDEX } from "./search-index";

interface Props {
  find: string;
  setFind: (s: string) => void;
  place: Place;
  brand: string;
  go: (to: SettingsAt) => void;
}

export function SettingsNav({ find, setFind, place, brand, go }: Props) {
  const { t } = useTranslation("settings");
  const placeName = (id: Place) => t(PLACES.find((p) => p.id === id)!.label);
  const hits = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    const en = i18n.getFixedT("en", "settings");
    return INDEX.filter((x) => {
      if (!placeShown(x.at.place)) return false;
      const place = PLACES.find((p) => p.id === x.at.place)!;
      const text =
        `${t(x.label)} ${t(x.words)} ${t(place.label)} ${en(x.label)} ${en(x.words)} ${en(place.label)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [find, t]);
  return (
    <nav className="app-nav set-nav">
      <label className="set-find">
        <Search />
        <input
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder={t("find.placeholder")}
          aria-label={t("find.placeholder")}
        />
      </label>
      {hits ? (
        <>
          {hits.map((x) => (
            <button key={x.id} className="app-place set-hit" onClick={() => go(x.at)}>
              <span>
                <b>{t(x.label)}</b>
                <small>{placeName(x.at.place)}</small>
              </span>
            </button>
          ))}
          {!hits.length && <span className="set-none">{t("find.empty")}</span>}
        </>
      ) : (
        PLACES.filter((p) => placeShown(p.id)).map((p, i, all) => (
          <span key={p.id} style={{ display: "contents" }}>
            {(i === 0 || all[i - 1].group !== p.group) && <span className="menu-head">{t(p.group)}</span>}
            <button
              className={`app-place${place === p.id ? " on" : ""}`}
              title={t(p.about, { brand })}
              onClick={() => go({ place: p.id })}
            >
              <p.icon />
              <span>{t(p.label)}</span>
            </button>
          </span>
        ))
      )}
    </nav>
  );
}
