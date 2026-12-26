import axios from "axios";

/**
 * Busca fotos contextuais (>= 1200 px) em:
 *   1. Pexels API   (PEXELS_API_KEY)
 *   2. Pixabay API  (PIXABAY_API_KEY)
 *   3. Openverse    (grátis, sem chave, licenças CC comerciais >= 1200 px)
 *   4. Fallback Pexels curado por contexto/categoria (sempre 1200 px, HTTP 200)
 */

// Base queries em inglês por categoria
const CATEGORY_BASE: Record<string, string> = {
  geral:          "Rio de Janeiro city",
  esportes:       "soccer stadium Brazil",
  cultura:        "museum art exhibition Brazil",
  shows:          "live music concert stage crowd",
  gastronomia:    "brazilian restaurant food chef",
  internacional:  "world news globe diplomacy",
  "vida-noturna": "nightlife bar lights city",
  cidade:         "Rio de Janeiro city street",
};

// Queries específicas por subfeed da categoria cidade
const FEED_QUERY: Record<string, string> = {
  "cet-rio":        "Rio de Janeiro traffic roads avenue",
  "saude":          "hospital health medicine clinic",
  "infraestrutura": "urban construction infrastructure city",
};

// Mapeamento português → inglês para extrair keywords contextuais do título
const PT_EN: Array<[string, string]> = [
  ["obras", "construction"],
  ["obra", "construction"],
  ["trânsito", "traffic"],
  ["transito", "traffic"],
  ["pavimentação", "pavement"],
  ["calçada", "sidewalk"],
  ["acidente", "accident"],
  ["interdição", "road closure"],
  ["viaduto", "viaduct"],
  ["túnel", "tunnel"],
  ["ponte", "bridge"],
  ["metrô", "subway"],
  ["metro", "subway"],
  ["ônibus", "bus"],
  ["trem", "train"],
  ["transporte", "public transport"],
  ["saúde", "health"],
  ["hospital", "hospital"],
  ["vacina", "vaccine"],
  ["vacinação", "vaccination"],
  ["dengue", "mosquito"],
  ["médico", "doctor"],
  ["clinica", "clinic"],
  ["escola", "school"],
  ["creche", "school"],
  ["parque", "park"],
  ["praça", "plaza"],
  ["prefeitura", "city hall"],
  ["copacabana", "Copacabana beach Rio"],
  ["ipanema", "Ipanema beach Rio"],
  ["maracanã", "Maracana stadium"],
  ["maracana", "Maracana stadium"],
  ["praia", "beach"],
  ["calor", "sunny beach heat"],
  ["chuva", "rain city"],
  ["carnaval", "carnival Rio"],
  ["natal", "Christmas lights concert"],
  ["réveillon", "New Year fireworks beach"],
  ["reveillon", "New Year fireworks beach"],
  ["show", "concert stage"],
  ["música", "music concert"],
  ["musica", "music concert"],
  ["teatro", "theater stage"],
  ["cinema", "cinema movie"],
  ["polícia", "police patrol"],
  ["policia", "police patrol"],
  ["homicídio", "police investigation"],
  ["homicidio", "police investigation"],
  ["preso", "police"],
  ["segurança", "police city"],
  ["energia", "power grid electricity"],
  ["economia", "economy finance"],
  ["flamengo", "soccer stadium crowd"],
  ["fluminense", "soccer stadium crowd"],
  ["vasco", "soccer stadium crowd"],
  ["botafogo", "soccer stadium crowd"],
  ["futebol", "football stadium"],
  ["restaurante", "restaurant food"],
  ["bar", "bar drinks"],
  ["eleitor", "voting election"],
  ["urna", "voting election"],
  ["guerra", "conflict peace"],
  ["incêndio", "firefighter fire"],
  ["incendio", "firefighter fire"],
  ["alerta", "weather warning city"],
  ["justiça", "courthouse justice"],
  ["justica", "courthouse justice"],
  ["governo", "government building"],
];

// Fallback curado em 1200 px (Pexels — HTTP 200 verificado)
const CURATED_FALLBACKS: Record<string, string[]> = {
  cidade: [
    "https://images.pexels.com/photos/2868242/pexels-photo-2868242.jpeg?auto=compress&cs=tinysrgb&w=1200",
    "https://images.pexels.com/photos/351283/pexels-photo-351283.jpeg?auto=compress&cs=tinysrgb&w=1200",
    "https://images.pexels.com/photos/1804177/pexels-photo-1804177.jpeg?auto=compress&cs=tinysrgb&w=1200",
    "https://images.pexels.com/photos/1118873/pexels-photo-1118873.jpeg?auto=compress&cs=tinysrgb&w=1200",
  ],
  geral: [
    "https://images.pexels.com/photos/1804177/pexels-photo-1804177.jpeg?auto=compress&cs=tinysrgb&w=1200",
    "https://images.pexels.com/photos/2868242/pexels-photo-2868242.jpeg?auto=compress&cs=tinysrgb&w=1200",
    "https://images.pexels.com/photos/351283/pexels-photo-351283.jpeg?auto=compress&cs=tinysrgb&w=1200",
    "https://images.pexels.com/photos/3183150/pexels-photo-3183150.jpeg?auto=compress&cs=tinysrgb&w=1200",
  ],
  esportes: [
    "https://images.pexels.com/photos/46798/the-ball-stadion-football-the-pitch-46798.jpeg?auto=compress&cs=tinysrgb&w=1200",
  ],
  cultura: [
    "https://images.pexels.com/photos/1674049/pexels-photo-1674049.jpeg?auto=compress&cs=tinysrgb&w=1200",
  ],
  shows: [
    "https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=1200",
  ],
  gastronomia: [
    "https://images.pexels.com/photos/1640777/pexels-photo-1640777.jpeg?auto=compress&cs=tinysrgb&w=1200",
  ],
  "vida-noturna": [
    "https://images.pexels.com/photos/1267697/pexels-photo-1267697.jpeg?auto=compress&cs=tinysrgb&w=1200",
  ],
  internacional: [
    "https://images.pexels.com/photos/3183150/pexels-photo-3183150.jpeg?auto=compress&cs=tinysrgb&w=1200",
  ],
};

function titleKeywords(title?: string): string {
  if (!title) return "";
  const text = title.toLowerCase();
  const found: string[] = [];
  for (const [pt, en] of PT_EN) {
    if (text.includes(pt)) {
      found.push(en);
      if (found.length >= 2) break;
    }
  }
  return found.join(" ").trim();
}

function buildQuery(category: string, tags: string[], title?: string, feedName?: string): string {
  if (feedName) {
    const key = feedName
      .toLowerCase()
      .replace(/prefeitura do rio\s*[-–]?\s*/i, "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .trim();
    for (const [feedKey, query] of Object.entries(FEED_QUERY)) {
      if (key.includes(feedKey)) {
        const kw = titleKeywords(title);
        return kw ? `${kw} Rio de Janeiro` : query;
      }
    }
  }

  const kw = titleKeywords(title);
  if (kw) {
    return category === "cidade" || category === "geral"
      ? `${kw}`
      : `${kw} ${CATEGORY_BASE[category] ?? ""}`.trim();
  }

  const base = CATEGORY_BASE[category] ?? "Rio de Janeiro city";
  if (tags.length > 0) {
    return `${base} ${tags.slice(0, 1).map((t) => t.replace(/-/g, " ")).join(" ")}`.trim();
  }
  return base;
}

function pickRandom<T>(arr: T[], max = 15): T {
  const pool = arr.slice(0, max);
  return pool[Math.floor(Math.random() * pool.length)];
}

export interface StockPhotoCandidate {
  url: string;
  provider: "pexels" | "pixabay";
  query: string;
  description: string; // Pexels `alt` or Pixabay `tags`
  width: number;
  height: number;
}

export function normalizeImageKey(url?: string | null): string {
  if (!url) return "";
  const trimmed = String(url).trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith("http")) return trimmed.toLowerCase();
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.length > 1 && parsed.pathname.endsWith("/")
      ? parsed.pathname.slice(0, -1)
      : parsed.pathname;
    return `${parsed.hostname.toLowerCase()}${pathname.toLowerCase()}`;
  } catch {
    return trimmed.split(/[?#]/)[0].toLowerCase();
  }
}

function buildUsedKeySet(usedUrls: Iterable<string>): Set<string> {
  const keys = new Set<string>();
  for (const u of usedUrls) {
    const k = normalizeImageKey(u);
    if (k) keys.add(k);
  }
  return keys;
}

function isUrlUsed(usedKeys: Set<string>, candidateUrl?: string | null): boolean {
  const k = normalizeImageKey(candidateUrl);
  return Boolean(k && usedKeys.has(k));
}

function markUrlUsed(usedUrls: Set<string>, usedKeys: Set<string>, url?: string | null): void {
  if (!url) return;
  usedUrls.add(url);
  const k = normalizeImageKey(url);
  if (k) usedKeys.add(k);
}

function scoreCandidate(candidate: StockPhotoCandidate, queryTerms: string[]): number {
  const desc = (candidate.description || "").toLowerCase();
  let score = 0;
  if (desc.length > 0) score += 1;
  for (const term of queryTerms) {
    if (term.length >= 3 && desc.includes(term)) {
      score += 3;
    }
  }
  if (candidate.width >= 1200) score += 1;
  if (candidate.width > candidate.height) score += 1;
  return score;
}

function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

// ── Pexels API ────────────────────────────────────────────────────────────────
async function fetchPexelsCandidates(
  query: string,
  usedUrls: Set<string>,
  limit = 10
): Promise<StockPhotoCandidate[]> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return [];
  const usedKeys = buildUsedKeySet(usedUrls);
  try {
    const url =
      `https://api.pexels.com/v1/search` +
      `?query=${encodeURIComponent(query)}&per_page=20&page=1&orientation=landscape`;
    const resp = await fetch(url, {
      headers: { Authorization: key },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as {
      photos?: {
        width?: number;
        height?: number;
        alt?: string;
        src: { original?: string; large2x: string; large: string; medium: string };
      }[];
    };
    if (!data.photos?.length) return [];
    const mapped = data.photos
      .map((p) => ({
        url: p.src.large2x || p.src.original || p.src.large,
        provider: "pexels" as const,
        query,
        description: (p.alt || "").trim(),
        width: p.width ?? 1200,
        height: p.height ?? 800,
      }))
      .filter((p) => Boolean(p.url) && p.width >= p.height && !isUrlUsed(usedKeys, p.url));

    const hiRes = mapped.filter((p) => p.width >= 1200);
    const pool = hiRes.length > 0 ? hiRes : mapped;
    const terms = tokenizeQuery(query);
    return pool
      .sort((a, b) => scoreCandidate(b, terms) - scoreCandidate(a, terms))
      .slice(0, limit);
  } catch (e: any) {
    console.warn(`⚠️  [Pexels] "${query}":`, e?.name || "error", e?.message?.includes("HTTP") ? e.message : "request failed");
    return [];
  }
}

async function fromPexels(query: string, usedUrls: Set<string>): Promise<string | null> {
  const candidates = await fetchPexelsCandidates(query, usedUrls, 3);
  if (!candidates.length) return null;
  return pickRandom(candidates, 3).url;
}

// ── Pixabay ───────────────────────────────────────────────────────────────────
async function fetchPixabayCandidates(
  query: string,
  usedUrls: Set<string>,
  limit = 10
): Promise<StockPhotoCandidate[]> {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) return [];
  const usedKeys = buildUsedKeySet(usedUrls);
  try {
    const url =
      `https://pixabay.com/api/?key=${encodeURIComponent(key)}` +
      `&q=${encodeURIComponent(query)}` +
      `&image_type=photo&orientation=horizontal` +
      `&min_width=1200&min_height=675&per_page=20&page=1&safesearch=true`;
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as {
      hits?: {
        largeImageURL: string;
        webformatURL: string;
        tags?: string;
        imageWidth?: number;
        imageHeight?: number;
      }[];
    };
    if (!data.hits?.length) return [];
    const mapped = data.hits
      .map((hit) => ({
        url: hit.largeImageURL || hit.webformatURL,
        provider: "pixabay" as const,
        query,
        description: (hit.tags || "").trim(),
        width: hit.imageWidth ?? 1280,
        height: hit.imageHeight ?? 800,
      }))
      .filter((c) => Boolean(c.url) && c.width >= c.height && !isUrlUsed(usedKeys, c.url));

    const terms = tokenizeQuery(query);
    return mapped
      .sort((a, b) => scoreCandidate(b, terms) - scoreCandidate(a, terms))
      .slice(0, limit);
  } catch (e: any) {
    console.warn(`⚠️  [Pixabay] "${query}":`, e?.name || "error", e?.message?.includes("HTTP") ? e.message : "request failed");
    return [];
  }
}

async function fromPixabay(query: string, usedUrls: Set<string>): Promise<string | null> {
  const candidates = await fetchPixabayCandidates(query, usedUrls, 3);
  if (!candidates.length) return null;
  return pickRandom(candidates, 3).url;
}

export async function searchStockCandidates(
  queries: string[],
  usedUrls: Set<string> = new Set(),
  maxTotal = 24,
  rank?: (description: string) => number
): Promise<StockPhotoCandidate[]> {
  const cleanQueries = Array.from(
    new Set(queries.map((q) => q.trim()).filter((q) => q.length >= 2))
  ).slice(0, rank ? 5 : 4);

  const localSeen = new Set<string>(usedUrls);
  const localKeys = buildUsedKeySet(usedUrls);
  const collected: StockPhotoCandidate[] = [];

  for (const q of cleanQueries) {
    if (collected.length >= maxTotal) break;
    const [pexelsList, pixabayList] = await Promise.all([
      fetchPexelsCandidates(q, localSeen, 6),
      fetchPixabayCandidates(q, localSeen, 6),
    ]);

    if (rank) {
      for (const list of [pexelsList, pixabayList]) {
        const eligible = list.filter(c => rank(c.description) > 0)
          .sort((a, b) => rank(b.description) - rank(a.description));
        list.splice(0, list.length, ...eligible.slice(0, 3));
      }
    }
    const maxLen = Math.max(pexelsList.length, pixabayList.length);
    for (let i = 0; i < maxLen && collected.length < maxTotal; i++) {
      if (i < pexelsList.length && !isUrlUsed(localKeys, pexelsList[i].url)) {
        markUrlUsed(localSeen, localKeys, pexelsList[i].url);
        collected.push(pexelsList[i]);
      }
      if (i < pixabayList.length && collected.length < maxTotal && !isUrlUsed(localKeys, pixabayList[i].url)) {
        markUrlUsed(localSeen, localKeys, pixabayList[i].url);
        collected.push(pixabayList[i]);
      }
    }
  }

  return collected;
}

// ── Openverse (grátis, sem chave, CC comerciais >= 1200 px) ──────────────────
async function fromOpenverse(query: string, usedUrls: Set<string>): Promise<string | null> {
  try {
    const resp = await axios.get("https://api.openverse.org/v1/images/", {
      params: {
        q: query,
        aspect_ratio: "wide",
        size: "large",
        license_type: "commercial",
        page_size: 20,
      },
      timeout: 9000,
      headers: {
        "User-Agent": "OlaCarioca/1.0 (https://olacarioca.com.br)",
      },
    });
    const results = (resp.data?.results || []) as Array<{
      url?: string;
      width?: number;
      height?: number;
      filetype?: string;
    }>;

    const usedKeys = buildUsedKeySet(usedUrls);
    const candidates = results
      .filter((r) => {
        if (!r.url || !r.url.startsWith("https://")) return false;
        if (isUrlUsed(usedKeys, r.url)) return false;
        if (/\.svg(\?|$)/i.test(r.url) || r.filetype === "svg") return false;
        if ((r.width ?? 0) < 1200) return false;
        return true;
      })
      .map((r) => r.url as string);

    // Shuffle so repeated topics pick distinct photos
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }

    for (const candidateUrl of candidates.slice(0, 5)) {
      try {
        const head = await axios.head(candidateUrl, {
          timeout: 4500,
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
        });
        const ct = String(head.headers?.["content-type"] || "");
        if (head.status === 200 && ct.startsWith("image/") && !ct.includes("svg")) {
          return candidateUrl;
        }
      } catch {
        // Skip broken/hotlink-blocked image URL
      }
    }
    return null;
  } catch (e: any) {
    console.warn(`⚠️  [Openverse] "${query}":`, e.response?.status || e.message);
    return null;
  }
}

function fromCuratedFallback(category: string, usedUrls: Set<string>): string {
  const usedKeys = buildUsedKeySet(usedUrls);
  const pool = CURATED_FALLBACKS[category] || CURATED_FALLBACKS.cidade;
  const unused = pool.find((u) => !isUrlUsed(usedKeys, u));
  if (unused) return unused;
  const anyUnused = Object.values(CURATED_FALLBACKS).flat().find((u) => !isUrlUsed(usedKeys, u));
  return anyUnused || pool[0];
}

// ── Public API ────────────────────────────────────────────────────────────────
export async function fetchStockImage(
  category: string,
  tags: string[] = [],
  title?: string,
  usedUrls: Set<string> = new Set(),
  feedName?: string,
  options?: { allowFreeSearch?: boolean }
): Promise<string | null> {
  const hasKeyedApi = Boolean(process.env.PEXELS_API_KEY || process.env.PIXABAY_API_KEY);
  const allowFreeSearch = options?.allowFreeSearch ?? true;

  if (!hasKeyedApi && !allowFreeSearch) {
    return null;
  }

  const query = buildQuery(category, tags, title, feedName);
  const broadQuery = CATEGORY_BASE[category] ?? "Rio de Janeiro city";
  console.log(`🖼️  [stock] query: "${query}" (feed: ${feedName ?? "—"})`);

  let image = (await fromPexels(query, usedUrls)) ?? (await fromPixabay(query, usedUrls));

  if (!image && broadQuery !== query) {
    image = (await fromPexels(broadQuery, usedUrls)) ?? (await fromPixabay(broadQuery, usedUrls));
  }

  if (!image && allowFreeSearch) {
    image = await fromOpenverse(query, usedUrls);
    if (!image && broadQuery !== query) {
      image = await fromOpenverse(broadQuery, usedUrls);
    }
  }

  if (!image && allowFreeSearch) {
    image = fromCuratedFallback(category, usedUrls);
  }

  if (image) {
    console.log(`✅ [stock] ${image.slice(0, 90)}`);
  }
  return image;
}
