import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { diningUrl, type DiningVenue } from "@shared/dining";

export default function DiningMap({ places }: { places: DiningVenue[] }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current) return;
    const map = L.map(container.current, { scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);
    const bounds = L.latLngBounds([]);
    for (const place of places) {
      if (!place.point) continue;
      bounds.extend(place.point);
      const link = document.createElement("a");
      link.href = diningUrl + "/" + place.slug;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = place.title + " ↗";
      L.circleMarker(place.point, {
        radius: 7, color: "white", weight: 2, fillColor: "#c2410c", fillOpacity: 1,
      }).bindPopup(link).addTo(map);
    }
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 16 });
    return () => { map.remove(); };
  }, [places]);
  return <div ref={container} className="isolate h-[380px] rounded-xl border" />;
}
