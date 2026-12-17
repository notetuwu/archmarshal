// The places down the left of the folder picker: this computer's (home, Desktop, Documents…, the drives) and the
// folders used lately.
import { Clock, Folder, Monitor } from "lucide-react";
import { baseName } from "../files";
import { placeIcon, same } from "./places";
import type { Picker } from "./useFolderPicker";

export function PlacesNav({ p, recent }: { p: Picker; recent: string[] }) {
  const { t, places, lit, at, go } = p;
  return (
    <nav className="dp-places">
      <div className="dp-group">
        <Monitor /> {t("folderPicker.computer")}
      </div>
      {places.map((p) => {
        const Icon = placeIcon(p);
        return (
          <button
            type="button"
            key={p.path}
            className={p.path === lit ? "on" : ""}
            title={p.path}
            onClick={() => go(p.path)}
          >
            <Icon />
            <span>{p.name}</span>
          </button>
        );
      })}
      {recent.length > 0 && (
        <div className="dp-group">
          <Clock /> {t("folderPicker.recent")}
        </div>
      )}
      {recent.slice(0, 8).map((r) => (
        <button type="button" key={r} className={at && same(at, r) ? "on" : ""} title={r} onClick={() => go(r)}>
          <Folder />
          <span>{baseName(r)}</span>
        </button>
      ))}
    </nav>
  );
}
