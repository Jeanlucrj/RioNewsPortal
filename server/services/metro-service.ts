import { z } from "zod";
import Parser from "rss-parser";
import type { NewsArticle } from "../../shared/schema.js";
import { extractTags } from "../../shared/tags.js";

interface MetroSource {
  city: string;
  sourceName: string;
  baseUrl: string;
  categoriesParam?: string;
}

// Região Metropolitana (Leste Metropolitano) — Baixada Fluminense excluída conforme solicitação
const METRO_SOURCES: MetroSource[] = [
  {
    city: "Niterói",
    sourceName: "Prefeitura de Niterói",
    baseUrl: "https://www.niteroi.rj.gov.br",
  },
  {
    city: "São Gonçalo",
    sourceName: "Prefeitura de São Gonçalo",
    baseUrl: "https://www.saogoncalo.rj.gov.br",
  },
  {
    city: "Rio Bonito",
    sourceName: "Prefeitura de Rio Bonito",
    baseUrl: "https://riobonito.rj.gov.br",
  },
  {
    city: "Tanguá",
    sourceName: "Prefeitura de Tanguá",
    baseUrl: "https://tangua.rj.gov.br",
  },
  // Pausado até ofluminense.com.br voltar a entregar fotos sem bloqueio Cloudflare 403.
  // {
  //   city: "Niterói",
  //   sourceName: "O Fluminense",
  //   baseUrl: "https://ofluminense.com.br",
  //   categoriesParam: "28,323", // Niterói (28) e São Gonçalo (323)
  // },
  {
    city: "Grande Rio",
    sourceName: "Folha do Leste",
    baseUrl: "https://folhadoleste.com.br",
    categoriesParam: "5,52,87,966,58,2264", // Niterói, São Gonçalo, Maricá, Itaboraí, Rio Bonito e Tanguá
  },
  {
    city: "Grande Rio",
    sourceName: "Enfoco",
    baseUrl: "https://enfoco.com.br",
    categoriesParam: "4963,4967,4962,4961", // Niterói, São Gonçalo, Maricá e Itaboraí
  },
];

// Categorias permitidas do RSS de O São Gonçalo (Leste Metropolitano — sem Baixada)
const OSG_ALLOWED_CATEGORIES: Record<string, string> = {
  "sao goncalo": "sao-goncalo",
  niteroi: "niteroi",
  marica: "marica",
  itaborai: "itaborai",
  "rio bonito": "rio-bonito",
  tangua: "tangua",
};

const wpPostSchema = z.object({
  id: z.number(),
  date_gmt: z.string().nullish(),
  date: z.string().nullish(),
  link: z.string().url(),
  title: z.object({ rendered: z.string() }),
  excerpt: z.object({ rendered: z.string() }).nullish(),
  _embedded: z
    .object({
      "wp:featuredmedia": z
        .array(
          z
            .object({
              source_url: z.string().nullish(),
              mime_type: z.string().nullish(),
              alt_text: z.string().nullish(),
              caption: z.object({ rendered: z.string().nullish() }).nullish(),
              media_details: z
                .object({
                  width: z.number().nullish(),
                  height: z.number().nullish(),
                })
                .nullish(),
            })
            .passthrough()
        )
        .nullish(),
    })
    .nullish(),
});

function decodeEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : "";
    })
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&hellip;/gi, "…")
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "—");
}

function stripHtml(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function isValidOriginalPhoto(url?: string | null, mime?: string | null): boolean {
  if (!url || !url.startsWith("http")) return false;
  if (/\.svg(\?|$)|logo|favicon|placeholder|avatar|1x1|pixel/i.test(url)) return false;
  if (mime && !mime.toLowerCase().startsWith("image/")) return false;
  if (mime && mime.toLowerCase().includes("svg")) return false;
  return true;
}

async function isImageReachable(url: string): Promise<boolean> {
  try {
    const head = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(3_500),
      headers: {
        "User-Agent": "OlaCarioca/1.0 (https://olacarioca.com.br)",
        Accept: "image/*",
      },
    });
    const ct = (head.headers.get("content-type") || "").toLowerCase();
    if (head.headers.get("cf-mitigated")) return false;
    if (head.ok && ct.startsWith("image/") && !ct.includes("svg")) return true;
    if (head.status !== 405 && head.status !== 501) return false;

    const range = await fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(3_500),
      headers: {
        "User-Agent": "OlaCarioca/1.0 (https://olacarioca.com.br)",
        Accept: "image/*",
        Range: "bytes=0-0",
      },
    });
    const rangeCt = (range.headers.get("content-type") || "").toLowerCase();
    if (range.headers.get("cf-mitigated")) return false;
    return range.ok && rangeCt.startsWith("image/") && !rangeCt.includes("svg");
  } catch {
    return false;
  }
}

function parseWpDate(dateGmt?: string | null, dateLocal?: string | null): number {
  if (dateGmt) {
    const iso = dateGmt.endsWith("Z") ? dateGmt : `${dateGmt}Z`;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) return ms;
  }
  if (dateLocal) {
    const iso = /[Z+-]\d\d:?\d\d$/.test(dateLocal) ? dateLocal : `${dateLocal}-03:00`;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) return ms;
  }
  return NaN;
}

const OFFICIAL_GAZETTE_RE =
  /\b(diario oficial|ato oficial|atos oficiais|reproducao\/diario|extrato\b|instrucao normativa|termo aditivo|homologac[aã]o|pregao|licitac[aã]o|ata de registro|edital|decreto|portaria)\b/i;

function isOfficialGazetteMedia(
  alt?: string | null,
  caption?: string | null,
  width?: number | null,
  height?: number | null
): boolean {
  const meta = stripHtml(`${alt || ""} ${caption || ""}`)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (meta && OFFICIAL_GAZETTE_RE.test(meta)) return true;
  if (width && height) {
    if (width < 480 || height < 260) return true;
    // Reject scanned horizontal strips (e.g. 1151x115 or 1151x170 official gazette headers)
    if (width / height > 2.6) return true;
  }
  return false;
}

async function fetchCityPosts(source: MetroSource, timeoutMs = 9_000): Promise<NewsArticle[]> {
  const catQuery = source.categoriesParam ? `&categories=${source.categoriesParam}` : "";
  const perPage = source.categoriesParam ? 30 : 10;
  const endpoint = `${source.baseUrl}/wp-json/wp/v2/posts?per_page=${perPage}&_embed=1${catQuery}`;
  const resp = await fetch(endpoint, {
    signal: AbortSignal.timeout(Math.max(3_000, Math.min(timeoutMs, 10_000))),
    headers: {
      "User-Agent": "OlaCarioca/1.0 (https://olacarioca.com.br)",
      Accept: "application/json",
    },
  });
  if (!resp.ok) {
    throw new Error(`${source.sourceName} HTTP ${resp.status}`);
  }
  const raw = await resp.json();
  if (!Array.isArray(raw)) {
    throw new Error(`${source.sourceName} resposta inválida`);
  }

  const nowMs = Date.now();
  const maxAgeMs = 20 * 24 * 60 * 60 * 1000;
  const maxFutureMs = 24 * 60 * 60 * 1000;
  const articles: NewsArticle[] = [];

  for (const item of raw) {
    const parsed = wpPostSchema.safeParse(item);
    if (!parsed.success) continue;
    const post = parsed.data;

    const media = post._embedded?.["wp:featuredmedia"]?.[0];
    const imageUrl = media?.source_url?.trim();
    // Never invent or substitute stock photos on original municipal news
    if (!isValidOriginalPhoto(imageUrl, media?.mime_type)) continue;
    // Skip scanned official gazette / contract / bidding extracts (e.g. Diário Oficial screenshots in O Fluminense)
    if (
      isOfficialGazetteMedia(
        media?.alt_text,
        media?.caption?.rendered,
        media?.media_details?.width,
        media?.media_details?.height
      )
    ) {
      continue;
    }

    const publishedMs = parseWpDate(post.date_gmt, post.date);
    if (Number.isNaN(publishedMs)) continue;
    if (nowMs - publishedMs > maxAgeMs || publishedMs - nowMs > maxFutureMs) continue;

    // Skip sources that block direct image loading (e.g. Cloudflare 403 challenge returning HTML)
    if (!imageUrl || !(await isImageReachable(imageUrl))) continue;

    const title = stripHtml(post.title.rendered);
    if (!title) continue;

    const excerpt = post.excerpt?.rendered ? stripHtml(post.excerpt.rendered) : "";
    const description =
      excerpt.length > 300 ? `${excerpt.slice(0, 300)}...` : excerpt || title;

    const cleanLink = post.link.replace(/#.*$/, "").replace(/\/$/, "");
    const cityTag = source.city
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, "-");

    const tags = Array.from(new Set([cityTag, ...extractTags(title, description)]));

    const idPrefix = source.sourceName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");

    articles.push({
      id: source.categoriesParam ? `metro-${idPrefix}-${post.id}` : `metro-${cityTag}-${post.id}`,
      title,
      description,
      content: undefined,
      imageUrl,
      category: "regiao-metropolitana",
      source: source.sourceName,
      isManual: false,
      isDraft: false,
      publishedAt: new Date(publishedMs).toISOString(),
      url: cleanLink,
      author: undefined,
      tags,
    });
    if (articles.length >= 10) break;
  }

  return articles;
}

async function fetchPageOgImage(url: string): Promise<string | undefined> {
  try {
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(4_500),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!resp.ok) return undefined;
    const html = await resp.text();
    const match =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
      html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i);
    const candidate = match?.[1] ? decodeEntities(match[1]).trim() : undefined;
    return isValidOriginalPhoto(candidate) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

async function fetchOSaoGoncaloPosts(timeoutMs = 9_000): Promise<NewsArticle[]> {
  const parser = new Parser({ timeout: 7_000 });
  const resp = await fetch("https://www.osaogoncalo.com.br/feed/", {
    signal: AbortSignal.timeout(Math.max(3_000, Math.min(timeoutMs, 10_000))),
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      Accept: "application/rss+xml, application/xml, text/xml, */*",
    },
  });
  if (!resp.ok) {
    throw new Error(`O São Gonçalo HTTP ${resp.status}`);
  }
  const xml = await resp.text();
  const feed = await parser.parseString(xml);
  const nowMs = Date.now();
  const maxAgeMs = 20 * 24 * 60 * 60 * 1000;
  const maxFutureMs = 24 * 60 * 60 * 1000;

  const eligible = (feed.items || [])
    .map((item) => {
      const cats = Array.isArray(item.categories) ? item.categories : [];
      let cityTag: string | undefined;
      for (const c of cats) {
        const norm = String(typeof c === "string" ? c : "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .trim();
        if (OSG_ALLOWED_CATEGORIES[norm]) {
          cityTag = OSG_ALLOWED_CATEGORIES[norm];
          break;
        }
      }
      return { item, cityTag };
    })
    .filter((entry): entry is { item: typeof entry.item; cityTag: string } => {
      if (!entry.cityTag || !entry.item.title || !entry.item.link) return false;
      const rawDate = entry.item.isoDate || entry.item.pubDate;
      const ms = rawDate ? Date.parse(String(rawDate)) : NaN;
      if (Number.isNaN(ms)) return false;
      return nowMs - ms <= maxAgeMs && ms - nowMs <= maxFutureMs;
    })
    .slice(0, 10);

  const built = await Promise.all(
    eligible.map(async ({ item, cityTag }): Promise<NewsArticle | null> => {
      const cleanLink = String(item.link).replace(/#.*$/, "").replace(/\/$/, "");
      const imageUrl = await fetchPageOgImage(cleanLink);
      // Never invent or substitute stock photos on original news
      if (!imageUrl || !(await isImageReachable(imageUrl))) return null;

      const title = stripHtml(String(item.title));
      if (!title) return null;

      const rawDesc = String(item.contentSnippet || item.content || "");
      const cleanedDesc = stripHtml(rawDesc.replace(/Leia também[\s\S]*$/i, ""));
      const description =
        cleanedDesc.length > 300 ? `${cleanedDesc.slice(0, 300)}...` : cleanedDesc || title;

      const publishedMs = Date.parse(String(item.isoDate || item.pubDate));
      const idMatch = cleanLink.match(/\/(\d+)\//);
      const idSuffix = idMatch?.[1] || cleanLink.split("/").pop()?.slice(0, 48) || title.slice(0, 24);
      const tags = Array.from(new Set([cityTag, ...extractTags(title, description)]));

      return {
        id: `metro-osg-${idSuffix}`,
        title,
        description,
        content: undefined,
        imageUrl,
        category: "regiao-metropolitana",
        source: "O São Gonçalo",
        isManual: false,
        isDraft: false,
        publishedAt: new Date(publishedMs).toISOString(),
        url: cleanLink,
        author: undefined,
        tags,
      };
    })
  );

  return built.filter((a): a is NewsArticle => a !== null);
}

export class MetroService {
  async fetchAllMetroNews(options?: {
    perSourceTimeoutMs?: number;
    overallDeadlineMs?: number;
  }): Promise<NewsArticle[]> {
    const perSourceTimeoutMs = options?.perSourceTimeoutMs ?? 9_000;
    const overallDeadlineMs = options?.overallDeadlineMs ?? Date.now() + 20_000;
    const budget = () => Math.max(3_000, Math.min(perSourceTimeoutMs, overallDeadlineMs - Date.now()));
    const withSourceTimeout = (p: Promise<NewsArticle[]>, name: string, ms: number) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      return Promise.race<NewsArticle[]>([
        p.finally(() => { if (timer) clearTimeout(timer); }),
        new Promise<NewsArticle[]>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Timeout (${ms}ms) em ${name}`)), ms);
        }),
      ]);
    };

    const [wpResults, osgRes] = await Promise.all([
      Promise.allSettled(
        METRO_SOURCES.map((s) =>
          withSourceTimeout(fetchCityPosts(s, budget()), s.sourceName, budget() + 2_500)
        )
      ),
      withSourceTimeout(fetchOSaoGoncaloPosts(budget()), "O São Gonçalo", budget() + 2_500).then(
        (value) => ({ status: "fulfilled" as const, value }),
        (reason) => ({ status: "rejected" as const, reason })
      ),
    ]);
    const all: NewsArticle[] = [];

    wpResults.forEach((res, idx) => {
      const name = METRO_SOURCES[idx].sourceName;
      if (res.status === "fulfilled") {
        console.log(`✅ [Metro] ${name}: ${res.value.length} notícias com foto original.`);
        all.push(...res.value);
      } else {
        console.warn(`⚠️  [Metro] Falha em ${name}:`, res.reason?.message || res.reason);
      }
    });

    if (osgRes.status === "fulfilled") {
      console.log(`✅ [Metro] O São Gonçalo: ${osgRes.value.length} notícias com foto original.`);
      all.push(...osgRes.value);
    } else {
      console.warn(`⚠️  [Metro] Falha em O São Gonçalo:`, osgRes.reason?.message || osgRes.reason);
    }

    return all.sort(
      (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
    );
  }
}

export const metroService = new MetroService();
