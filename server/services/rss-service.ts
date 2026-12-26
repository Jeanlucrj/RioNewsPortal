import axios from "axios";
import Parser from "rss-parser";
import type { NewsArticle, NewsCategory } from "../../shared/schema.js";
import { detectCategory } from "../../shared/categorization.js";
import { extractTags } from "../../shared/tags.js";
import { randomUUID } from "crypto";
import { fetchStockImage, normalizeImageKey } from "./stock-image-service.js";
import { db } from "../../db/index.js";
import { newsArticles as newsArticlesTable } from "../../shared/schema.js";

interface RSSFeed {
  name: string;
  url: string;
  category?: NewsCategory;
}

const RSS_FEEDS: RSSFeed[] = [
  // === GERAL ===
  {
    name: "Agência Brasil - Últimas",
    url: "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml",
    category: "geral",
  },
  {
    name: "Agência Brasil - Geral",
    url: "https://agenciabrasil.ebc.com.br/rss/geral/feed.xml",
    category: "geral",
  },
  {
    name: "CNN Brasil",
    url: "https://www.cnnbrasil.com.br/feed/",
    category: "geral",
  },
  {
    name: "Metrópoles",
    url: "https://www.metropoles.com/feed",
    category: "geral",
  },
  {
    name: "Jornal O Dia",
    url: "https://odia.ig.com.br/_conteudo/rio-de-janeiro/rss.xml",
    category: "geral",
  },
  {
    name: "Veja Rio",
    url: "https://vejario.abril.com.br/feed/",
    category: "geral",
  },
  {
    name: "Gazeta do Povo",
    url: "https://www.gazetadopovo.com.br/feed/rss/ultimas-noticias.xml",
    category: "geral",
  },
  // === ESPORTES ===
  {
    name: "GloboEsporte",
    url: "https://ge.globo.com/rss/ge/futebol/",
    category: "esportes",
  },
  {
    name: "Agência Brasil - Esportes",
    url: "https://agenciabrasil.ebc.com.br/rss/esportes/feed.xml",
    category: "esportes",
  },
  {
    name: "Gazeta do Povo - Esportes",
    url: "https://www.gazetadopovo.com.br/feed/rss/esportes.xml",
    category: "esportes",
  },
  // === CULTURA ===
  {
    name: "Agência Brasil - Cultura",
    url: "https://agenciabrasil.ebc.com.br/rss/cultura/feed.xml",
    category: "cultura",
  },
  {
    name: "Gazeta do Povo - Cultura",
    url: "https://www.gazetadopovo.com.br/feed/rss/cultura.xml",
    category: "cultura",
  },
  // === SHOWS / PROGRAMAÇÃO ===
  {
    name: "Veja Rio - Programe-se",
    url: "https://vejario.abril.com.br/programe-se/feed/",
    category: "shows",
  },
  {
    name: "Agenda Cultural Rio de Janeiro",
    url: "https://agendaculturalriodejaneiro.blogspot.com/feeds/posts/default",
    category: "shows",
  },
  // === GASTRONOMIA ===
  {
    name: "Veja Rio - Comer & Beber",
    url: "https://vejario.abril.com.br/comer-e-beber/feed/",
    category: "gastronomia",
  },
  // === INTERNACIONAL ===
  {
    name: "Agência Brasil - Internacional",
    url: "https://agenciabrasil.ebc.com.br/rss/internacional/feed.xml",
    category: "internacional",
  },
  {
    name: "BBC Brasil",
    url: "https://feeds.bbci.co.uk/portuguese/rss.xml",
    category: "internacional",
  },
  // === PREFEITURA DO RIO ===
  {
    name: "Prefeitura do Rio - Infraestrutura",
    url: "https://prefeitura.rio/categoria/infraestrutura/feed/",
    category: "cidade",
  },
  {
    name: "Prefeitura do Rio - Saúde",
    url: "https://prefeitura.rio/categoria/noticias/saude/feed/",
    category: "cidade",
  },
  {
    name: "Prefeitura do Rio - CET-Rio",
    url: "https://prefeitura.rio/categoria/noticias/cet-rio/feed",
    category: "cidade",
  },
];

export class RSSService {
  private parser: Parser;

  constructor() {
    this.parser = new Parser({
      timeout: 20000, // 20 seconds
      customFields: {
        item: [
          ['media:content', 'media:content'],
          ['media:thumbnail', 'media:thumbnail'],
          ['enclosure', 'enclosure'],
        ],
      },
    });
  }

  private stripHtml(html: string): string {
    return html.replace(/<[^>]*>/g, "").trim();
  }

  private canonicalizeUrl(raw?: string): string {
    if (!raw) return "";
    const trimmed = String(raw).trim();
    if (!trimmed.startsWith("http")) {
      return trimmed.replace(/#.*$/, "").trim();
    }
    try {
      const parsed = new URL(trimmed);
      parsed.hash = "";
      const dropParams = ["fbclid", "gclid", "ref", "ocid"];
      for (const key of Array.from(parsed.searchParams.keys())) {
        if (/^(utm_|at_)/i.test(key) || dropParams.includes(key.toLowerCase())) {
          parsed.searchParams.delete(key);
        }
      }
      if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
        parsed.pathname = parsed.pathname.slice(0, -1);
      }
      return parsed.toString();
    } catch {
      return trimmed.replace(/#.*$/, "").trim();
    }
  }

  private normalizeTitleKey(title: string): string {
    return title
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  private isPlaceholderOrLogoImage(url?: string): boolean {
    if (!url || !url.startsWith("http")) return true;
    if (/\.svg(\?|$)/i.test(url)) return true;
    if (/ebc\.png|[?&]o=rss|pixel|1x1|spacer|tracker|beacon|analytics|feedburner|doubleclick|logo|favicon|avatar|RIOPREFEITURA|placeholder|assets-ebc|blank/i.test(url)) {
      return true;
    }
    return false;
  }

  private async isValidPhotoUrl(url: string): Promise<boolean> {
    if (this.isPlaceholderOrLogoImage(url)) return false;
    try {
      const head = await axios.head(url, {
        timeout: 4500,
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      });
      const ct = String(head.headers?.["content-type"] || "").toLowerCase();
      if (head.status !== 200 || !ct.startsWith("image/") || ct.includes("svg")) {
        return false;
      }
      const rawLen = head.headers?.["content-length"];
      if (rawLen !== undefined && rawLen !== null && String(rawLen).trim() !== "") {
        const len = Number(rawLen);
        if (Number.isFinite(len) && len < 5000) {
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  private async fetchPageOgImage(url: string): Promise<string | undefined> {
    try {
      const response = await axios.get(url, {
        timeout: 7000,
        responseType: "text",
        maxContentLength: 1_500_000,
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      const html = typeof response.data === "string" ? response.data : "";
      if (!html) return undefined;

      const match =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
        html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i);

      const candidate = match?.[1]?.trim();
      if (this.isPlaceholderOrLogoImage(candidate)) return undefined;
      return candidate;
    } catch {
      return undefined;
    }
  }

  async fetchRSSFeed(
    feedUrl: string,
    feedName: string,
    feedCategory?: NewsCategory,
    sharedUsedImageUrls?: Set<string>
  ): Promise<NewsArticle[]> {
    try {
      const fetchXml = () =>
        axios.get(feedUrl, {
          timeout: 15000,
          responseType: "text",
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            Accept: "application/rss+xml, application/xml, text/xml, */*",
          },
        });

      let response;
      try {
        response = await fetchXml();
      } catch (firstErr: any) {
        if (/ECONNRESET|TLS|socket disconnected/i.test(firstErr?.message || firstErr?.code || "")) {
          response = await fetchXml();
        } else {
          throw firstErr;
        }
      }

      const rawXml = typeof response.data === "string" ? response.data : String(response.data ?? "");
      const xmlStart = rawXml.indexOf("<");
      const cleanXml = xmlStart > 0 ? rawXml.slice(xmlStart) : rawXml;
      const feed = await this.parser.parseString(cleanXml);

      if (!feed.items || feed.items.length === 0) {
        console.log(`No items found in RSS feed: ${feedName}`);
        return [];
      }

      // Shared set across all feeds (pre-seeded with existing DB & Redação images) to avoid repeating any photo
      const usedImageUrls = sharedUsedImageUrls ?? new Set<string>();

      const articles: NewsArticle[] = (await Promise.all(
        feed.items
          .filter((item: any) => item.title && item.link)
          .map(async (item: any): Promise<NewsArticle | null> => {
            let htmlContent = item['content:encoded'] || item.content || item.summary || "";
            let description = this.stripHtml(item.contentSnippet || htmlContent);

            // Clean up RSS garbage text (e.g., Globo feeds)
            description = description
              .replace(/Initial plugin text/gi, "")
              .replace(/✅\s*Clique aqui para seguir o novo canal.*?WhatsApp/gi, "")
              .replace(/🗞️/g, "")
              .replace(/\s\+\s/g, " - ")
              .replace(/\s{2,}/g, " ")
              .replace(/^-\s*/, "")
              .trim();

            // If the feed has a specific category (not "geral"), use it directly
            let category: NewsCategory;
            if (feedCategory && feedCategory !== "geral") {
              category = feedCategory;
            } else {
              const externalCategories = Array.isArray(item.categories)
                ? item.categories
                    .map((c: any) => (typeof c === "string" ? c : c?._ || c?.$?.term || c?.term || ""))
                    .filter((c: string) => Boolean(c))
                : [];
              category = detectCategory(
                item.title,
                description,
                feedName,
                externalCategories
              );
            }

            // Extract image URL from various sources (skip tracking pixels/logos)
            let imageUrl = undefined;
            if (item.enclosure?.url && (item.enclosure.type?.startsWith('image/') || item.enclosure.url.match(/\.(jpg|jpeg|png|gif|webp)$/i)) && !this.isPlaceholderOrLogoImage(item.enclosure.url)) {
              imageUrl = item.enclosure.url;
            } else if (item['media:content']?.$ && item['media:content'].$.url && !this.isPlaceholderOrLogoImage(item['media:content'].$.url)) {
              imageUrl = item['media:content'].$.url;
            } else if (item['media:thumbnail']?.$ && item['media:thumbnail'].$.url && !this.isPlaceholderOrLogoImage(item['media:thumbnail'].$.url)) {
              imageUrl = item['media:thumbnail'].$.url;
            } else {
              const imgMatches = htmlContent.matchAll(/<img[^>]+src=(?:'|")([^'">]+)(?:'|")/gi);
              for (const m of imgMatches) {
                if (m[1] && !this.isPlaceholderOrLogoImage(m[1])) {
                  imageUrl = m[1];
                  break;
                }
              }
            }

            // Discard generic SVG/logo/pixel placeholders (e.g. Agência Brasil logo-agenciabrasil.svg or ebc.png?o=rss)
            if (imageUrl && this.isPlaceholderOrLogoImage(imageUrl)) {
              imageUrl = undefined;
            }

            const tags = extractTags(item.title, description);
            const isAgenciaBrasil = feedName.startsWith("Agência Brasil");

            // If no real image yet, extract official og:image from the article page (Cidade or Agência Brasil)
            if (!imageUrl && (category === "cidade" || isAgenciaBrasil) && item.link?.startsWith("http")) {
              imageUrl = await this.fetchPageOgImage(item.link);
            }

            // Validate Agência Brasil photos strictly (blocks 1x1 pixels, SVGs, or broken links)
            if (isAgenciaBrasil && imageUrl) {
              const ok = await this.isValidPhotoUrl(imageUrl);
              if (!ok) {
                imageUrl = undefined;
              }
            }

            // Still no image? Try keyed stock API (skip free Openverse during bulk RSS sync for speed)
            if (!imageUrl && category === "cidade") {
              try {
                const fetched = await fetchStockImage(category, tags, item.title, usedImageUrls, feedName, {
                  allowFreeSearch: false,
                }) || undefined;
                if (fetched) {
                  imageUrl = fetched;
                  usedImageUrls.add(fetched);
                }
              } catch (err: any) {
                console.warn(`[RSS] Failed to fetch stock image for ${item.title}:`, err.message);
              }
            }

            // Register real photo so subsequent items never reuse it
            if (imageUrl) {
              usedImageUrls.add(imageUrl);
              const imgKey = normalizeImageKey(imageUrl);
              if (imgKey) usedImageUrls.add(imgKey);
            }

            // Agência Brasil without real verified photo: save as radar-only (isDraft=true) so Redação can read it without publishing broken card
            const radarOnly = !imageUrl && isAgenciaBrasil;
            if (!imageUrl && category !== "cidade" && !isAgenciaBrasil) return null;

            const cleanLink = this.canonicalizeUrl(item.link);
            const rawGuid = item.guid ? this.canonicalizeUrl(String(item.guid)) : "";
            const canonicalId = rawGuid.startsWith("http")
              ? rawGuid
              : rawGuid || cleanLink || randomUUID();

            const rawDate = item.isoDate || item.pubDate;
            const parsedMs = rawDate ? Date.parse(String(rawDate)) : NaN;
            if (!rawDate || Number.isNaN(parsedMs)) {
              console.warn(`[RSS] Ignorado sem data confiável (${feedName}): "${String(item.title).slice(0, 60)}"`);
              return null;
            }
            const nowMs = Date.now();
            const maxAgeMs = 7 * 24 * 60 * 60 * 1000;
            const maxFutureMs = 24 * 60 * 60 * 1000;
            if (nowMs - parsedMs > maxAgeMs || parsedMs - nowMs > maxFutureMs) {
              console.warn(`[RSS] Ignorado fora da janela de 7 dias (${feedName}, ${new Date(parsedMs).toISOString().slice(0, 10)}): "${String(item.title).slice(0, 60)}"`);
              return null;
            }

            return {
              id: canonicalId,
              title: item.title,
              description: description.substring(0, 300) + (description.length > 300 ? "..." : ""),
              content: undefined,
              imageUrl,
              category,
              source: feedName,
              isManual: false,
              isDraft: radarOnly,
              publishedAt: new Date(parsedMs).toISOString(),
              url: cleanLink || item.link,
              author: item.creator || item.author,
              tags,
            };
          })
      ))
        .filter((item): item is NewsArticle => item !== null)
        .slice(0, 10);

      return articles;
    } catch (error: any) {
      console.error(`Error fetching RSS feed ${feedName}:`, error.message);
      return [];
    }
  }

  async fetchAllRSSFeeds(): Promise<NewsArticle[]> {
    const byTitle = new Map<string, NewsArticle>();
    const seenIds = new Set<string>();

    // Pre-seed with ALL existing image URLs from PostgreSQL (both Redação & RSS) so RSS never steals a Redação cover photo
    const sharedUsedImageUrls = new Set<string>();
    try {
      const existingImgs = await db
        .select({ imageUrl: newsArticlesTable.imageUrl })
        .from(newsArticlesTable);
      for (const row of existingImgs) {
        if (row.imageUrl) {
          sharedUsedImageUrls.add(row.imageUrl);
          const key = normalizeImageKey(row.imageUrl);
          if (key) sharedUsedImageUrls.add(key);
        }
      }
    } catch (e: any) {
      console.warn("⚠️  [RSS] Não foi possível pré-carregar imagens existentes:", e?.message || e);
    }

    for (const feed of RSS_FEEDS) {
      const articles = await this.fetchRSSFeed(feed.url, feed.name, feed.category, sharedUsedImageUrls);
      for (const article of articles) {
        const titleKey = this.normalizeTitleKey(article.title);
        if (!titleKey) continue;

        const existing = byTitle.get(titleKey);
        if (!existing) {
          if (seenIds.has(article.id)) continue;
          byTitle.set(titleKey, article);
          seenIds.add(article.id);
        } else {
          // Prefer a published item with a real photo over a draft or photo-less duplicate
          const existingIsBetter = !existing.isDraft && Boolean(existing.imageUrl);
          const candidateIsBetter = !article.isDraft && Boolean(article.imageUrl);
          if (!existingIsBetter && candidateIsBetter) {
            seenIds.delete(existing.id);
            byTitle.set(titleKey, article);
            seenIds.add(article.id);
          }
        }
      }
    }
    return Array.from(byTitle.values());
  }

  async syncRSSFeeds(): Promise<{ total: number; bySource: Record<string, number> }> {
    const articles = await this.fetchAllRSSFeeds();
    const bySource: Record<string, number> = {};
    for (const article of articles) {
      bySource[article.source] = (bySource[article.source] || 0) + 1;
    }
    return {
      total: articles.length,
      bySource,
    };
  }
}
