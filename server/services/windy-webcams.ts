export type WindyRadarOverlay = "rain" | "wind" | "temp" | "waves";
export type WindyWebcamScope = "world" | "rj";

export interface WindyWebcamItem {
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

export interface WindyWebcamsResponse {
  scope: WindyWebcamScope;
  updatedAt: string;
  attribution: {
    label: string;
    url: string;
  };
  webcams: WindyWebcamItem[];
}

export const WINDY_ATTRIBUTION = {
  label: "Webcams provided by Windy.com",
  url: "https://www.windy.com/webcams",
} as const;

// Verified active iconic world city webcams on Windy API v3 (fetched in 1 single API request)
export const CURATED_WORLD_WEBCAMS: ReadonlyArray<{ id: number; label: string; city: string; country: string; countryCode: string }> = [
  { id: 1793920234, label: "Nova York · Midtown", city: "Nova York", country: "EUA", countryCode: "US" },
  { id: 1420893641, label: "Londres · Trafalgar Square", city: "Londres", country: "Reino Unido", countryCode: "GB" },
  { id: 1515017464, label: "Paris · Centro", city: "Paris", country: "França", countryCode: "FR" },
  { id: 1673269970, label: "Roma", city: "Roma", country: "Itália", countryCode: "IT" },
  { id: 1537250856, label: "Lisboa · Ponte 25 de Abril", city: "Lisboa", country: "Portugal", countryCode: "PT" },
  { id: 1606332744, label: "Madri · Plaza Canalejas", city: "Madri", country: "Espanha", countryCode: "ES" },
  { id: 1793919405, label: "Tóquio · Rio Kanda", city: "Tóquio", country: "Japão", countryCode: "JP" },
  { id: 1736335410, label: "Miami", city: "Miami", country: "EUA", countryCode: "US" },
];

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 min (strictly below Windy free-tier 10 min signed URL expiry)
const cache = new Map<WindyWebcamScope, { expiresAt: number; payload: WindyWebcamsResponse }>();

export function buildWindyMapEmbedUrl(overlay: WindyRadarOverlay = "rain"): string {
  const safeOverlay: WindyRadarOverlay = ["rain", "wind", "temp", "waves"].includes(overlay) ? overlay : "rain";
  const params = new URLSearchParams({
    type: "map",
    location: "coordinates",
    lat: "-22.907",
    lon: "-43.173",
    detailLat: "-22.907",
    detailLon: "-43.173",
    zoom: "10",
    level: "surface",
    overlay: safeOverlay,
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

export function normalizeWindyWebcam(raw: any, scope: WindyWebcamScope): WindyWebcamItem | null {
  if (!raw || typeof raw !== "object") return null;
  if (raw.status !== "active") return null;

  const id = Number(raw.webcamId);
  if (!Number.isFinite(id) || id <= 0) return null;

  const previewUrl = String(raw.images?.current?.preview || raw.images?.current?.thumbnail || "").trim();
  const detailUrl = String(raw.urls?.detail || `https://www.windy.com/webcams/${id}`).trim();
  if (!previewUrl.startsWith("https://") || !detailUrl.startsWith("https://")) return null;

  const curated = scope === "world" ? CURATED_WORLD_WEBCAMS.find((c) => c.id === id) : undefined;
  const rawCity = String(raw.location?.city || "").trim();
  const city = curated?.city || (rawCity === "New Fribourg" ? "Nova Friburgo" : rawCity);
  const title = curated?.label || String(raw.title || city || `Webcam ${id}`).trim().replace(/^New Fribourg/i, "Nova Friburgo");

  return {
    id,
    title,
    city,
    region: String(raw.location?.region || "").trim(),
    country: curated?.country || String(raw.location?.country || "").trim(),
    countryCode: curated?.countryCode || String(raw.location?.country_code || "").trim(),
    previewUrl,
    detailUrl,
    lastUpdatedOn: raw.lastUpdatedOn ? String(raw.lastUpdatedOn) : null,
  };
}

export async function fetchWindyWebcams(scope: WindyWebcamScope): Promise<WindyWebcamsResponse> {
  const safeScope: WindyWebcamScope = scope === "rj" ? "rj" : "world";
  const now = Date.now();
  const hit = cache.get(safeScope);
  if (hit && hit.expiresAt > now) {
    return hit.payload;
  }

  const emptyPayload: WindyWebcamsResponse = {
    scope: safeScope,
    updatedAt: new Date(now).toISOString(),
    attribution: { ...WINDY_ATTRIBUTION },
    webcams: [],
  };

  const apiKey = process.env.WINDY_API_KEY?.trim();
  if (!apiKey) return emptyPayload;

  const apiUrl =
    safeScope === "rj"
      ? "https://api.windy.com/webcams/api/v3/webcams?countries=BR&regions=BR.21&limit=20&include=location,images,urls"
      : `https://api.windy.com/webcams/api/v3/webcams?webcamIds=${CURATED_WORLD_WEBCAMS.map((c) => c.id).join(",")}&include=location,images,urls`;

  try {
    const resp = await fetch(apiUrl, {
      headers: { "x-windy-api-key": apiKey },
      signal: AbortSignal.timeout(9_000),
    });
    if (!resp.ok) {
      console.warn(`[WindyWebcams] scope=${safeScope} HTTP ${resp.status}`);
      return emptyPayload;
    }
    const data = (await resp.json()) as { webcams?: any[] };
    const normalized = (Array.isArray(data?.webcams) ? data.webcams : [])
      .map((item) => normalizeWindyWebcam(item, safeScope))
      .filter((item): item is WindyWebcamItem => item !== null);

    // Keep curated display order for world cams
    const ordered =
      safeScope === "world"
        ? CURATED_WORLD_WEBCAMS.map((c) => normalized.find((n) => n.id === c.id)).filter(
            (x): x is WindyWebcamItem => Boolean(x)
          )
        : normalized;

    const payload: WindyWebcamsResponse = {
      scope: safeScope,
      updatedAt: new Date().toISOString(),
      attribution: { ...WINDY_ATTRIBUTION },
      webcams: ordered,
    };
    cache.set(safeScope, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
    return payload;
  } catch (err: any) {
    console.warn(`[WindyWebcams] scope=${safeScope} erro=${err?.name || "error"}`);
    return emptyPayload;
  }
}
