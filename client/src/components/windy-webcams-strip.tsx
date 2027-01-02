import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, ExternalLink, Globe2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useLanguage } from "@/lib/i18n";

type Scope = "world" | "rj" | "sp";

interface WebcamItem {
  id: number;
  title: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  previewUrl: string;
  detailUrl: string;
  lastUpdatedOn: string | null;
}

interface WebcamsPayload {
  scope: Scope;
  updatedAt: string;
  attribution: { label: string; url: string };
  webcams: WebcamItem[];
}

const SECTION_COPY: Record<string, { title: string; subtitle: string; world: string; rj: string; sp: string; updated: string }> = {
  pt: {
    title: "Câmeras pelo Mundo, RJ e São Paulo",
    subtitle: "Imagens atualizadas automaticamente via Windy. Clique para abrir na Windy.",
    world: "Mundo Agora",
    rj: "Interior do RJ",
    sp: "São Paulo",
    updated: "Atualizado",
  },
  en: {
    title: "World, Rio & São Paulo Webcams",
    subtitle: "Auto-refreshed snapshots via Windy. Click any view to open on Windy.",
    world: "World Now",
    rj: "Rio State",
    sp: "São Paulo",
    updated: "Updated",
  },
  es: {
    title: "Cámaras del Mundo, Río y São Paulo",
    subtitle: "Imágenes actualizadas automáticamente vía Windy. Haz clic para abrir en Windy.",
    world: "Mundo Ahora",
    rj: "Interior de Río",
    sp: "São Paulo",
    updated: "Actualizado",
  },
};

export function WindyWebcamsStrip({
  defaultScope = "world",
  maxItems = 8,
}: {
  defaultScope?: Scope;
  maxItems?: number;
}) {
  const { lang } = useLanguage();
  const [scope, setScope] = useState<Scope>(defaultScope);
  const copy = SECTION_COPY[lang] || SECTION_COPY.pt;

  const { data, isLoading } = useQuery<WebcamsPayload>({
    queryKey: ["/api/webcams", scope],
    queryFn: async () => {
      const r = await fetch(`/api/webcams?scope=${scope}`);
      if (!r.ok) throw new Error("webcams unavailable");
      return r.json();
    },
    staleTime: 4 * 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
    retry: 1,
  });

  const webcams = (data?.webcams || []).slice(0, maxItems);
  const attribution = data?.attribution || {
    label: "Webcams provided by Windy.com",
    url: "https://www.windy.com/webcams",
  };

  if (!isLoading && webcams.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Camera className="h-5 w-5 text-primary shrink-0" />
            <h2 className="text-xl sm:text-2xl font-bold font-serif">{copy.title}</h2>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">{copy.subtitle}</p>
        </div>

        <div className="flex flex-wrap gap-1.5 shrink-0">
          <Button
            type="button"
            size="sm"
            variant={scope === "world" ? "default" : "outline"}
            className="h-8 px-3 text-xs gap-1.5"
            onClick={() => setScope("world")}
          >
            <Globe2 className="h-3.5 w-3.5" />
            {copy.world}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={scope === "rj" ? "default" : "outline"}
            className="h-8 px-3 text-xs gap-1.5"
            onClick={() => setScope("rj")}
          >
            <MapPin className="h-3.5 w-3.5" />
            {copy.rj}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={scope === "sp" ? "default" : "outline"}
            className="h-8 px-3 text-xs gap-1.5"
            onClick={() => setScope("sp")}
          >
            <MapPin className="h-3.5 w-3.5" />
            {copy.sp}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="rounded-lg border bg-muted animate-pulse aspect-video" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {webcams.map((cam) => (
            <a
              key={cam.id}
              href={cam.detailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group rounded-lg border bg-card overflow-hidden hover:border-primary/60 transition-colors flex flex-col"
            >
              <div className="relative aspect-video bg-muted overflow-hidden">
                <img
                  src={cam.previewUrl}
                  alt={cam.title}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
                <Badge className="absolute top-2 left-2 text-[10px] px-1.5 py-0.5 bg-black/70 text-white border-0 backdrop-blur-sm">
                  {copy.updated}
                </Badge>
                <span className="absolute top-2 right-2 rounded-full bg-black/60 p-1 text-white opacity-80 group-hover:opacity-100">
                  <ExternalLink className="h-3 w-3" />
                </span>
              </div>
              <div className="px-3 py-2.5 flex-1 flex flex-col justify-between gap-1">
                <p className="text-sm font-semibold leading-snug line-clamp-1 group-hover:text-primary transition-colors">
                  {cam.title}
                </p>
                <p className="text-xs text-muted-foreground line-clamp-1">
                  {[cam.city, scope === "world" ? cam.country : cam.region].filter(Boolean).join(" · ")}
                </p>
              </div>
            </a>
          ))}
        </div>
      )}

      {/* Mandatory Windy attribution with clickable link */}
      <div className="flex justify-end">
        <a
          href={attribution.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors underline underline-offset-2"
        >
          {attribution.label}
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}
