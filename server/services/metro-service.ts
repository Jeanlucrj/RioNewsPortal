import { z } from "zod";
import type { NewsArticle } from "../../shared/schema.js";
import { extractTags } from "../../shared/tags.js";

interface MetroSource {
  city: string;
  sourceName: string;
  baseUrl: string;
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
];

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

async function fetchCityPosts(source: MetroSource): Promise<NewsArticle[]> {
  const endpoint = `${source.baseUrl}/wp-json/wp/v2/posts?per_page=10&_embed=1`;
  const resp = await fetch(endpoint, {
    signal: AbortSignal.timeout(12_000),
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

    const publishedMs = parseWpDate(post.date_gmt, post.date);
    if (Number.isNaN(publishedMs)) continue;
    if (nowMs - publishedMs > maxAgeMs || publishedMs - nowMs > maxFutureMs) continue;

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

    articles.push({
      id: `metro-${cityTag}-${post.id}`,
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
  }

  return articles;
}

export class MetroService {
  async fetchAllMetroNews(): Promise<NewsArticle[]> {
    const results = await Promise.allSettled(METRO_SOURCES.map((s) => fetchCityPosts(s)));
    const all: NewsArticle[] = [];

    results.forEach((res, idx) => {
      const name = METRO_SOURCES[idx].sourceName;
      if (res.status === "fulfilled") {
        console.log(`✅ [Metro] ${name}: ${res.value.length} notícias com foto original.`);
        all.push(...res.value);
      } else {
        console.warn(`⚠️  [Metro] Falha em ${name}:`, res.reason?.message || res.reason);
      }
    });

    return all.sort(
      (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
    );
  }
}

export const metroService = new MetroService();
