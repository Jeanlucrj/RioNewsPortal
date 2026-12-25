/**
 * Contextual stock video lookup for Redação ("Diário do Carioca") publications.
 * Uses native `fetch` against Pexels Video API (primary) and Pixabay Video API (fallback).
 * Zero external dependencies.
 */

export interface EditorialVideoResult {
  videoUrl: string;
  posterUrl: string | null;
  width: number;
  height: number;
  duration: number;
  provider: "pexels" | "pixabay";
  query: string;
}

const VIDEO_PT_EN: Array<[string[], string]> = [
  [["copacabana"], "Rio de Janeiro Copacabana beach aerial"],
  [["ipanema"], "Rio de Janeiro beach sunset aerial"],
  [["praia", "calor", "verão", "verao"], "Rio de Janeiro sunny beach aerial"],
  [["hemodiálise", "hemodialise", "hospital", "saúde", "saude", "médico", "medico", "vacina"], "modern hospital medical clinic"],
  [["suco", "melancia", "gengibre", "hidratação", "hidratacao"], "fresh fruit juice pouring summer"],
  [["gastronomia", "restaurante", "chef", "comida"], "chef cooking restaurant food slow motion"],
  [["trânsito", "transito", "ônibus", "onibus", "metrô", "metro", "transporte"], "city traffic buses street aerial"],
  [["sopão", "sopao", "ceia", "ceias", "refeição", "refeicao", "refeições", "refeicoes", "solidariedade", "voluntário", "voluntarios", "alimento", "doação", "doacao"], "volunteers sharing food community meal"],
  [["natal", "réveillon", "reveillon"], "fireworks celebration city night"],
  [["espetáculo", "espetaculo", "infantil", "teatro", "show", "música", "musica"], "concert stage lights performance"],
  [["harry potter", "hbo", "cinema", "filme", "série", "serie", "trailer", "zelda"], "cinema projection screen film"],
  [["cometa", "estrela", "astronomia", "supernova"], "night sky stars galaxy timelapse"],
  [["kart", "corrida", "circuito"], "racing car track speed"],
  [["flamengo", "fluminense", "vasco", "botafogo", "maracanã", "maracana", "futebol"], "soccer stadium night lights crowd"],
  [["polícia", "policia", "homicídio", "homicidio", "preso", "segurança", "seguranca"], "police car lights night city"],
  [["chuva", "temporal"], "rain city street night"],
  [["carnaval"], "carnival fireworks festival night"],
  [["bar", "balada", "noite"], "city nightlife neon bar lights"],
];

const CATEGORY_VIDEO_QUERY: Record<string, string> = {
  cidade: "Rio de Janeiro aerial city beach",
  geral: "Rio de Janeiro skyline sunset aerial",
  esportes: "soccer stadium night lights",
  cultura: "art museum theater stage lights",
  shows: "live concert stage lights crowd",
  gastronomia: "restaurant food cooking slow motion",
  "vida-noturna": "city nightlife neon lights",
  internacional: "world city skyline aerial night",
};

const RIO_FALLBACK_QUERY = "Rio de Janeiro aerial beach sunset";

const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 300;
const videoCache = new Map<string, { expiresAt: number; value: EditorialVideoResult | null }>();

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function buildVideoQuery(category: string, title?: string): string {
  const lower = (title || "").toLowerCase();
  if (lower) {
    for (const [terms, query] of VIDEO_PT_EN) {
      if (terms.some((term) => lower.includes(term))) {
        return query;
      }
    }
  }
  return CATEGORY_VIDEO_QUERY[category] ?? RIO_FALLBACK_QUERY;
}

function getCached(key: string): EditorialVideoResult | null | undefined {
  const entry = videoCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    videoCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCached(key: string, value: EditorialVideoResult | null): void {
  if (videoCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = videoCache.keys().next().value;
    if (oldestKey) videoCache.delete(oldestKey);
  }
  videoCache.set(key, {
    expiresAt: Date.now() + (value ? CACHE_TTL_MS : 2 * 60 * 1000),
    value,
  });
}

async function fetchPexelsVideo(query: string, seed: number): Promise<EditorialVideoResult | null> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return null;

  try {
    const url =
      `https://api.pexels.com/videos/search` +
      `?query=${encodeURIComponent(query)}&orientation=landscape&per_page=8`;
    const resp = await fetch(url, {
      headers: { Authorization: key },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const data = (await resp.json()) as {
      videos?: Array<{
        duration?: number;
        image?: string;
        video_files?: Array<{
          link?: string;
          file_type?: string;
          width?: number;
          height?: number;
          quality?: string;
        }>;
      }>;
    };

    const eligible: EditorialVideoResult[] = [];
    for (const v of data.videos || []) {
      const files = (v.video_files || []).filter(
        (f) =>
          Boolean(f.link) &&
          f.file_type === "video/mp4" &&
          (f.width ?? 0) > (f.height ?? 0) &&
          (f.width ?? 0) >= 640
      );
      if (files.length === 0) continue;

      // Prefer HD files in [960, 1920] closest to 1280px width for crisp fast streaming
      const ranked = [...files].sort((a, b) => {
        const aw = a.width ?? 0;
        const bw = b.width ?? 0;
        const aInRange = aw >= 960 && aw <= 1920 ? 0 : 1;
        const bInRange = bw >= 960 && bw <= 1920 ? 0 : 1;
        if (aInRange !== bInRange) return aInRange - bInRange;
        return Math.abs(aw - 1280) - Math.abs(bw - 1280);
      });
      const best = ranked[0];
      eligible.push({
        videoUrl: best.link!,
        posterUrl: v.image || null,
        width: best.width ?? 1280,
        height: best.height ?? 720,
        duration: v.duration ?? 0,
        provider: "pexels",
        query,
      });
    }

    if (eligible.length === 0) return null;
    return eligible[seed % eligible.length];
  } catch (e: any) {
    console.warn(`⚠️  [Pexels Video] "${query}":`, e?.name || "error", e?.message || "request failed");
    return null;
  }
}

async function fetchPixabayVideo(query: string, seed: number): Promise<EditorialVideoResult | null> {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) return null;

  try {
    const url =
      `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}` +
      `&q=${encodeURIComponent(query)}&per_page=8&safesearch=true`;
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const data = (await resp.json()) as {
      hits?: Array<{
        duration?: number;
        videos?: Record<string, { url?: string; width?: number; height?: number; thumbnail?: string } | undefined>;
      }>;
    };

    const eligible: EditorialVideoResult[] = [];
    for (const hit of data.hits || []) {
      const variants = [hit.videos?.medium, hit.videos?.small, hit.videos?.large].filter(
        (v): v is { url: string; width?: number; height?: number; thumbnail?: string } =>
          Boolean(v?.url) && (v?.width ?? 1280) >= (v?.height ?? 720)
      );
      if (variants.length === 0) continue;
      const best = variants[0];
      eligible.push({
        videoUrl: best.url,
        posterUrl: best.thumbnail || null,
        width: best.width ?? 1280,
        height: best.height ?? 720,
        duration: hit.duration ?? 0,
        provider: "pixabay",
        query,
      });
    }

    if (eligible.length === 0) return null;
    return eligible[seed % eligible.length];
  } catch (e: any) {
    console.warn(`⚠️  [Pixabay Video] "${query}":`, e?.name || "error", e?.message || "request failed");
    return null;
  }
}

export async function findEditorialVideo({
  id,
  category,
  title,
}: {
  id?: string;
  category: string;
  title?: string;
}): Promise<EditorialVideoResult | null> {
  const safeCat = (category || "geral").toLowerCase().trim();
  const contextualQuery = buildVideoQuery(safeCat, title);
  const cacheKey = `v2|${id || ""}|${safeCat}|${contextualQuery}`;

  const cached = getCached(cacheKey);
  if (cached !== undefined) return cached;

  const seed = hashString(`${id || ""}|${title || ""}|${safeCat}`);
  const categoryQuery = CATEGORY_VIDEO_QUERY[safeCat] ?? RIO_FALLBACK_QUERY;

  let result = await fetchPexelsVideo(contextualQuery, seed);
  if (!result) result = await fetchPixabayVideo(contextualQuery, seed);
  if (!result && categoryQuery !== contextualQuery) {
    result = await fetchPexelsVideo(categoryQuery, seed);
  }
  if (!result && categoryQuery !== RIO_FALLBACK_QUERY && contextualQuery !== RIO_FALLBACK_QUERY) {
    result = await fetchPexelsVideo(RIO_FALLBACK_QUERY, seed);
  }

  setCached(cacheKey, result);
  return result;
}
