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

const SECTION_COPY: Record<
  string,
  { title: string; subtitle: string; world: string; rj: string; sp: string; updated: string; credit: string }
> = {
  pt: {
    title: "Câmeras pelo Mundo, RJ e São Paulo",
    subtitle: "Imagens atualizadas automaticamente via Windy. Clique para abrir na Windy.",
    world: "Mundo Agora",
    rj: "Interior do RJ",
    sp: "São Paulo",
    updated: "Atualizado",
    credit: "Webcams fornecidas por Windy.com",
  },
  en: {
    title: "World, Rio & São Paulo Webcams",
    subtitle: "Auto-refreshed snapshots via Windy. Click any view to open on Windy.",
    world: "World Now",
    rj: "Rio State",
    sp: "São Paulo",
    updated: "Updated",
    credit: "Webcams provided by Windy.com",
  },
  es: {
    title: "Cámaras del Mundo, Río y São Paulo",
    subtitle: "Imágenes actualizadas automáticamente vía Windy. Haz clic para abrir en Windy.",
    world: "Mundo Ahora",
    rj: "Interior de Río",
    sp: "São Paulo",
    updated: "Actualizado",
    credit: "Cámaras web proporcionadas por Windy.com",
  },
  it: {
    title: "Webcam dal Mondo, Rio e San Paolo",
    subtitle: "Immagini aggiornate automaticamente tramite Windy. Clicca per aprire su Windy.",
    world: "Mondo Ora",
    rj: "Stato di Rio",
    sp: "San Paolo",
    updated: "Aggiornato",
    credit: "Webcam fornite da Windy.com",
  },
  fr: {
    title: "Webcams du Monde, Rio et São Paulo",
    subtitle: "Images actualisées automatiquement via Windy. Cliquez pour ouvrir sur Windy.",
    world: "Monde",
    rj: "État de Rio",
    sp: "São Paulo",
    updated: "Actualisé",
    credit: "Webcams fournies par Windy.com",
  },
  ru: {
    title: "Веб-камеры мира, Рио и Сан-Паулу",
    subtitle: "Снимки автоматически обновляются через Windy. Нажмите, чтобы открыть на Windy.",
    world: "Мир сейчас",
    rj: "Штат Рио",
    sp: "Сан-Паулу",
    updated: "Обновлено",
    credit: "Веб-камеры предоставлены Windy.com",
  },
  zh: {
    title: "全球、里约与圣保罗实景镜头",
    subtitle: "画面通过 Windy 自动刷新，点击可在 Windy 查看。",
    world: "全球实时",
    rj: "里约州",
    sp: "圣保罗",
    updated: "已更新",
    credit: "摄像头由 Windy.com 提供",
  },
  hi: {
    title: "दुनिया, रियो और साओ पाउलो के वेबकैम",
    subtitle: "Windy के माध्यम से स्वतः अपडेट होने वाली तस्वीरें। खोलने के लिए क्लिक करें।",
    world: "दुनिया अब",
    rj: "रियो राज्य",
    sp: "साओ पाउलो",
    updated: "अपडेट किया गया",
    credit: "वेबकैम Windy.com द्वारा प्रदान किए गए",
  },
};

const WORLD_CAM_I18N: Record<number, Record<string, { title: string; city: string; country: string }>> = {
  1793920234: {
    pt: { title: "Nova York · Midtown", city: "Nova York", country: "EUA" },
    en: { title: "New York · Midtown", city: "New York", country: "USA" },
    es: { title: "Nueva York · Midtown", city: "Nueva York", country: "EE. UU." },
    it: { title: "New York · Midtown", city: "New York", country: "USA" },
    fr: { title: "New York · Midtown", city: "New York", country: "États-Unis" },
    ru: { title: "Нью-Йорк · Мидтаун", city: "Нью-Йорк", country: "США" },
    zh: { title: "纽约 · 中城", city: "纽约", country: "美国" },
    hi: { title: "न्यूयॉर्क · मिडटाउन", city: "न्यूयॉर्क", country: "अमेरिका" },
  },
  1420893641: {
    pt: { title: "Londres · Trafalgar Square", city: "Londres", country: "Reino Unido" },
    en: { title: "London · Trafalgar Square", city: "London", country: "United Kingdom" },
    es: { title: "Londres · Trafalgar Square", city: "Londres", country: "Reino Unido" },
    it: { title: "Londra · Trafalgar Square", city: "Londra", country: "Regno Unito" },
    fr: { title: "Londres · Trafalgar Square", city: "Londres", country: "Royaume-Uni" },
    ru: { title: "Лондон · Трафальгарская площадь", city: "Лондон", country: "Великобритания" },
    zh: { title: "伦敦 · 特拉法加广场", city: "伦敦", country: "英国" },
    hi: { title: "लंदन · ट्राफलगर स्क्वायर", city: "लंदन", country: "यूनाइटेड किंगडम" },
  },
  1515017464: {
    pt: { title: "Paris · Centro", city: "Paris", country: "França" },
    en: { title: "Paris · Center", city: "Paris", country: "France" },
    es: { title: "París · Centro", city: "París", country: "Francia" },
    it: { title: "Parigi · Centro", city: "Parigi", country: "Francia" },
    fr: { title: "Paris · Centre", city: "Paris", country: "France" },
    ru: { title: "Париж · Центр", city: "Париж", country: "Франция" },
    zh: { title: "巴黎 · 市中心", city: "巴黎", country: "法国" },
    hi: { title: "पेरिस · केंद्र", city: "पेरिस", country: "फ़्रांस" },
  },
  1673269970: {
    pt: { title: "Roma", city: "Roma", country: "Itália" },
    en: { title: "Rome", city: "Rome", country: "Italy" },
    es: { title: "Roma", city: "Roma", country: "Italia" },
    it: { title: "Roma", city: "Roma", country: "Italia" },
    fr: { title: "Rome", city: "Rome", country: "Italie" },
    ru: { title: "Рим", city: "Рим", country: "Италия" },
    zh: { title: "罗马", city: "罗马", country: "意大利" },
    hi: { title: "रोम", city: "रोम", country: "इटली" },
  },
  1537250856: {
    pt: { title: "Lisboa · Ponte 25 de Abril", city: "Lisboa", country: "Portugal" },
    en: { title: "Lisbon · 25 de Abril Bridge", city: "Lisbon", country: "Portugal" },
    es: { title: "Lisboa · Puente 25 de Abril", city: "Lisboa", country: "Portugal" },
    it: { title: "Lisbona · Ponte 25 aprile", city: "Lisbona", country: "Portogallo" },
    fr: { title: "Lisbonne · Pont du 25 avril", city: "Lisbonne", country: "Portugal" },
    ru: { title: "Лиссабон · Мост 25 апреля", city: "Лиссабон", country: "Португалия" },
    zh: { title: "里斯本 · 4月25日大桥", city: "里斯本", country: "葡萄牙" },
    hi: { title: "लिस्बन · 25 डी एब्रिल ब्रिज", city: "लिस्बन", country: "पुर्तगाल" },
  },
  1606332744: {
    pt: { title: "Madri · Plaza Canalejas", city: "Madri", country: "Espanha" },
    en: { title: "Madrid · Plaza Canalejas", city: "Madrid", country: "Spain" },
    es: { title: "Madrid · Plaza Canalejas", city: "Madrid", country: "España" },
    it: { title: "Madrid · Plaza Canalejas", city: "Madrid", country: "Spagna" },
    fr: { title: "Madrid · Plaza Canalejas", city: "Madrid", country: "Espagne" },
    ru: { title: "Мадрид · Пласа Каналехас", city: "Мадрид", country: "Испания" },
    zh: { title: "马德里 · 卡纳莱哈斯广场", city: "马德里", country: "西班牙" },
    hi: { title: "मैड्रिड · प्लाज़ा कैनालेजास", city: "मैड्रिड", country: "स्पेन" },
  },
  1793919405: {
    pt: { title: "Tóquio · Rio Kanda", city: "Tóquio", country: "Japão" },
    en: { title: "Tokyo · Kanda River", city: "Tokyo", country: "Japan" },
    es: { title: "Tokio · Río Kanda", city: "Tokio", country: "Japón" },
    it: { title: "Tokyo · Fiume Kanda", city: "Tokyo", country: "Giappone" },
    fr: { title: "Tokyo · Rivière Kanda", city: "Tokyo", country: "Japon" },
    ru: { title: "Токио · Река Канда", city: "Токио", country: "Япония" },
    zh: { title: "东京 · 神田川", city: "东京", country: "日本" },
    hi: { title: "टोक्यो · कांडा नदी", city: "टोक्यो", country: "जापान" },
  },
  1736335410: {
    pt: { title: "Miami", city: "Miami", country: "EUA" },
    en: { title: "Miami", city: "Miami", country: "USA" },
    es: { title: "Miami", city: "Miami", country: "EE. UU." },
    it: { title: "Miami", city: "Miami", country: "USA" },
    fr: { title: "Miami", city: "Miami", country: "États-Unis" },
    ru: { title: "Майами", city: "Майами", country: "США" },
    zh: { title: "迈阿密", city: "迈阿密", country: "美国" },
    hi: { title: "मियामी", city: "मियामी", country: "अमेरिका" },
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
          {webcams.map((cam) => {
            const loc = WORLD_CAM_I18N[cam.id]?.[lang] || WORLD_CAM_I18N[cam.id]?.pt;
            const displayTitle = loc?.title || cam.title;
            const displayCity = loc?.city || cam.city;
            const displayCountry = loc?.country || (scope === "world" ? cam.country : cam.region);
            return (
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
                    alt={displayTitle}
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
                    {displayTitle}
                  </p>
                  <p className="text-xs text-muted-foreground line-clamp-1">
                    {[displayCity, displayCountry].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </a>
            );
          })}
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
          {copy.credit}
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}
