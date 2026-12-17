// A card's map: points and lines on OpenStreetMap, in the theme's colours.
import { useEffect, useRef } from "react";
import * as L from "leaflet";
import type { CardMap } from "../../shared/protocol";

const dot = (cls: string, size: number) =>
  L.divIcon({
    className: "",
    html: `<div class="${cls}"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });

/** Points and lines on a map; the colours come from the theme (CSS), so it follows it. */
export function MapView({ map }: { map: CardMap }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { zoomControl: false, scrollWheelZoom: false }).setView([48, 10], 4);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    el.current.addEventListener("click", () => m.scrollWheelZoom.enable(), { once: true });
    const all: L.LatLngExpression[] = [],
      ok = (lat: unknown, lng: unknown) =>
        typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    for (const line of map.lines || []) {
      const pts = (line.points || []).filter((p) => ok(p?.[0], p?.[1]));
      if (pts.length > 1) {
        L.polyline(pts, {
          className: line.quiet ? "trip-line" : "route-line",
          weight: line.quiet ? 2 : 3,
          opacity: 0.9,
          ...(line.dashed ? { dashArray: line.quiet ? "4 6" : "7 7" } : {}),
        }).addTo(m);
        all.push(...pts);
      }
    }
    const pins = (map.points || []).filter((p) => p.kind === "pin").length;
    for (const p of (map.points || []).filter((p) => ok(p.lat, p.lng))) {
      const at: L.LatLngTuple = [p.lat, p.lng];
      all.push(at);
      const icon =
        p.kind === "pin"
          ? L.divIcon({
              className: "",
              html: `<div class="stay-pin"><b>${Number(p.n) || ""}</b></div>`,
              iconSize: [26, 26],
              iconAnchor: [13, 26],
            })
          : dot(p.kind === "start" ? "start-dot" : "via-dot", p.kind === "start" ? 14 : 10);
      const marker = L.marker(at, { icon, ...(p.kind === "pin" ? { zIndexOffset: 1000 } : {}) }).addTo(m);
      if (p.label)
        marker.bindTooltip(
          String(p.label).slice(0, 80),
          p.kind === "pin" ? { direction: "right", offset: [12, -14], permanent: pins <= 8 } : {},
        );
    }
    if (all.length) m.fitBounds(L.latLngBounds(all).pad(0.15), { maxZoom: 11, animate: false });
    // The card may be laid out after the map was made (a chat opened from the sidebar): measure again.
    const seen = new ResizeObserver(() => m.invalidateSize());
    seen.observe(el.current);
    return () => {
      seen.disconnect();
      m.remove();
    };
  }, [map]);
  return <div className="route-map" ref={el} />;
}
