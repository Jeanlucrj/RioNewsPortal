import { useEffect, useRef, useState } from "react";
import { CloudRain, Thermometer, Waves, Wind, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useLanguage } from "@/lib/i18n";

type Overlay = "rain" | "wind" | "temp" | "waves";

const OVERLAY_LABELS: Record<Overlay, Record<string, string>> = {
  rain: { pt: "Chuva", en: "Rain", es: "Lluvia", it: "Pioggia", fr: "Pluie", ru: "Дождь", zh: "降雨", hi: "बारिश" },
  wind: { pt: "Vento", en: "Wind", es: "Viento", it: "Vento", fr: "Vent", ru: "Ветер", zh: "风速", hi: "हवा" },
  temp: { pt: "Temperatura", en: "Temp", es: "Temperatura", it: "Temperatura", fr: "Température", ru: "Температура", zh: "气温", hi: "तापमान" },
  waves: { pt: "Ondas", en: "Waves", es: "Olas", it: "Onde", fr: "Vagues", ru: "Волны", zh: "海浪", hi: "लहरें" },
};

const TITLES: Record<string, { title: string; subtitle: string; badge: string; by: string }> = {
  pt: {
    title: "Radar do Tempo no Rio",
    subtitle: "Mapa interativo em tempo real de chuva, vento, temperatura e ondas.",
    badge: "Ao vivo",
    by: "Mapa meteorológico por Windy.com",
  },
  en: {
    title: "Rio Weather Radar",
    subtitle: "Interactive real-time map for rain, wind, temperature and waves.",
    badge: "Live",
    by: "Weather map by Windy.com",
  },
  es: {
    title: "Radar del Tiempo en Río",
    subtitle: "Mapa interactivo en tiempo real de lluvia, viento, temperatura y olas.",
    badge: "En vivo",
    by: "Mapa meteorológico por Windy.com",
  },
  it: {
    title: "Radar Meteo di Rio",
    subtitle: "Mappa interattiva in tempo reale di pioggia, vento, temperatura e onde.",
    badge: "In diretta",
    by: "Mappa meteo di Windy.com",
  },
  fr: {
    title: "Radar Météo de Rio",
    subtitle: "Carte interactive en temps réel de pluie, vent, température et vagues.",
    badge: "En direct",
    by: "Carte météo par Windy.com",
  },
  ru: {
    title: "Погодный радар Рио",
    subtitle: "Интерактивная карта дождя, ветра, температуры и волн в реальном времени.",
    badge: "Онлайн",
    by: "Карта погоды от Windy.com",
  },
  zh: {
    title: "里约天气雷达",
    subtitle: "实时互动降雨、风速、气温和海浪地图。",
    badge: "实时",
    by: "气象地图由 Windy.com 提供",
  },
  hi: {
    title: "रियो मौसम रडार",
    subtitle: "बारिश, हवा, तापमान और लहरों का रीयल-टाइम इंटरैक्टिव मानचित्र।",
    badge: "लाइव",
    by: "मौसम मानचित्र: Windy.com",
  },
};

function buildEmbedUrl(overlay: Overlay): string {
  const params = new URLSearchParams({
    type: "map",
    location: "coordinates",
    lat: "-22.907",
    lon: "-43.173",
    detailLat: "-22.907",
    detailLon: "-43.173",
    zoom: "10",
    level: "surface",
    overlay,
    product: "ecmwf",
    menu: "",
    message: "true",
    marker: "true",
    calendar: "now",
    metricWind: "km/h",
    metricTemp: "°C",
    radarRange: "-1",
  });
  return `https://embed.windy.com/embed.html?${params.toString()}`;
}

export function RioWeatherRadar({ compact = false }: { compact?: boolean }) {
  const { lang } = useLanguage();
  const [overlay, setOverlay] = useState<Overlay>("rain");
  const [shouldLoad, setShouldLoad] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (shouldLoad) return;
    const node = containerRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      setShouldLoad(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: "250px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldLoad]);

  const copy = TITLES[lang] || TITLES.pt;
  const label = (key: Overlay) => OVERLAY_LABELS[key][lang] || OVERLAY_LABELS[key].pt;

  return (
    <div ref={containerRef} className="rounded-xl border bg-card overflow-hidden shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3.5 border-b border-border/60">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <CloudRain className="h-5 w-5 text-primary shrink-0" />
            <h2 className="text-lg sm:text-xl font-bold font-serif">{copy.title}</h2>
            <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">
              {copy.badge}
            </Badge>
          </div>
          {!compact && (
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">{copy.subtitle}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "rain", Icon: CloudRain },
              { id: "wind", Icon: Wind },
              { id: "temp", Icon: Thermometer },
              { id: "waves", Icon: Waves },
            ] as const
          ).map(({ id, Icon }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={overlay === id ? "default" : "outline"}
              className="h-8 px-2.5 text-xs gap-1.5"
              onClick={() => {
                setShouldLoad(true);
                setOverlay(id);
              }}
            >
              <Icon className="h-3.5 w-3.5" />
              {label(id)}
            </Button>
          ))}
        </div>
      </div>

      <div className={`relative w-full bg-muted/40 ${compact ? "h-[300px] sm:h-[360px]" : "h-[340px] sm:h-[420px]"}`}>
        {shouldLoad ? (
          <iframe
            key={overlay}
            src={buildEmbedUrl(overlay)}
            title={`${copy.title} — ${label(overlay)}`}
            loading="lazy"
            className="w-full h-full border-0"
            allow="fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-sm text-muted-foreground">
            {copy.title}…
          </div>
        )}
      </div>

      <div className="px-4 py-2 bg-muted/30 border-t border-border/50 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>Rio de Janeiro · ECMWF</span>
        <a
          href="https://www.windy.com/-22.907/-43.173"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 hover:text-primary transition-colors underline underline-offset-2"
        >
          {copy.by}
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}
