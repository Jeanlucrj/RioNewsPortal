import axios from "axios";
import Parser from "rss-parser";
import type { NewsArticle, NewsCategory } from "../../shared/schema.js";
import { detectCategory } from "../../shared/categorization.js";
import { extractTags } from "../../shared/tags.js";
import { randomUUID } from "crypto";
import { newsKey } from "./news-key.js";
import { geMatchImage, isGenericShareImage } from "./ge-image.js";
import { normalizeImageKey } from "./stock-image-service.js";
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
  // Canais específicos antes dos gerais para preservar a atribuição na deduplicação.
  {
    name: "Prefeitura do Rio - BRT",
    url: "https://prefeitura.rio/tag/brt/feed/",
    category: "cidade",
  },
  {
    name: "Prefeitura do Rio - Transportes",
    url: "https://prefeitura.rio/categoria/transportes/feed/",
    category: "cidade",
  },
  {
    name: "Prefeitura do Rio",
    url: "https://prefeitura.rio/feed/",
    category: "cidade",
  },
  {
    name: "COR-Rio - Trânsito",
    url: "https://cor.rio/?s=CET-Rio&feed=rss2",
    category: "cidade",
  },
  {
    name: "COR-Rio - Metrô",
    url: "https://cor.rio/?s=Metr%C3%B4Rio&feed=rss2",
    category: "cidade",
  },
  {
    name: "COR-Rio",
    url: "https://cor.rio/feed/",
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

  private decodeHtmlEntities(value: string): string {
    return value
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .trim();
  }

  private isSmallThumbnailUrl(url?: string): boolean {
    if (!url) return false;
    if (/[?&](?:w|width)=(?:[1-9]\d?|[1-3]\d{2})(?:&|$)/i.test(url)) {
      return true;
    }
    if (/-(?:[1-9]\d?|[1-3]\d{2})x\d{1,4}\.(?:jpe?g|png|webp|gif)(?:\?|$)/i.test(url)) {
      return true;
    }
    return false;
  }

  private stripRelatedWidgets(html: string): string {
    return html
      .replace(/<aside\b[\s\S]*?<\/aside>/gi, " ")
      .replace(/<nav\b[\s\S]*?<\/nav>/gi, " ")
      .replace(/<div\b[^>]*class=["'][^"']*(?:read-too|leia-mais|related|saiba-mais|veja-tambem|sidebar|widget)[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, " ");
  }

  private isGenericGuidUrl(rawGuid: string): boolean {
    if (!rawGuid.startsWith("http")) return false;
    try {
      const parsed = new URL(rawGuid);
      const rawPath = parsed.pathname.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
      if (!rawPath) return true;
      const segments = rawPath.split("/").filter(Boolean);
      if (segments.length === 1 && segments[0].length <= 20) return true;
      return false;
    } catch {
      return true;
    }
  }

  private isPlaceholderOrLogoImage(url?: string): boolean {
    if (!url || !url.startsWith("http")) return true;
    if (isGenericShareImage(url)) return true;
    if (/\.svg(\?|$)/i.test(url)) return true;
    if (/ebc\.png|[?&]o=rss|pixel|1x1|spacer|tracker|beacon|analytics|feedburner|doubleclick|logo|favicon|avatar|RIOPREFEITURA|placeholder|assets-ebc|blank/i.test(url)) {
      return true;
    }
    if (this.isSmallThumbnailUrl(url)) return true;
    return false;
  }

  private extractMediaUrl(entry: any): string | undefined {
    const list = Array.isArray(entry) ? entry : entry ? [entry] : [];
    for (const node of list) {
      const candidate = node?.$?.url || node?.url;
      if (typeof candidate === "string") {
        const clean = this.decodeHtmlEntities(candidate);
        if (!this.isPlaceholderOrLogoImage(clean)) return clean;
      }
    }
    return undefined;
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

      const candidate = match?.[1] ? this.decodeHtmlEntities(match[1]) : undefined;
      if (!this.isPlaceholderOrLogoImage(candidate)) return candidate;
      const matchImage = geMatchImage(url, html);
      return matchImage && await this.isValidPhotoUrl(matchImage) ? matchImage : undefined;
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
            const htmlContent = item['content:encoded'] || item.content || item.summary || "";
            const rawDate = item.isoDate || item.pubDate;
            const parsedMs = rawDate ? Date.parse(String(rawDate)) : NaN;
            if (!Number.isFinite(parsedMs)) return null;

            // O COR também distribui os boletins do Sistema Alerta Rio.
            const forecast = feedName.startsWith("COR-Rio") &&
              item.categories?.includes("Previsão do Tempo");
            const age = Date.now() - parsedMs;
            const hour = 3600000;
            const maxHours = forecast ? 12 : feedName.startsWith("COR-Rio") ? 24 : 7 * 24;
            if (age < -24 * hour || age > maxHours * hour) return null;
            const source = forecast && /alerta rio/i.test(htmlContent)
              ? "COR-Rio - Alerta Rio" : feedName;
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

            // Extract ORIGINAL image URL from the source item only (never related/sidebar widgets or small thumbnails)
            let imageUrl: string | undefined = undefined;
            if (item.enclosure?.url && (item.enclosure.type?.startsWith('image/') || item.enclosure.url.match(/\.(jpg|jpeg|png|gif|webp)(\?|$)/i))) {
              const encUrl = this.decodeHtmlEntities(item.enclosure.url);
              if (!this.isPlaceholderOrLogoImage(encUrl)) {
                imageUrl = encUrl;
              }
            }
            if (!imageUrl) {
              imageUrl = this.extractMediaUrl(item['media:content']) || this.extractMediaUrl(item['media:thumbnail']);
            }
            if (!imageUrl && htmlContent) {
              const mainHtml = this.stripRelatedWidgets(htmlContent);
              const imgMatches = Array.from(mainHtml.matchAll(/<img[^>]+src=(?:'|")([^'">]+)(?:'|")/gi));
              for (const m of imgMatches) {
                const candidate = m[1] ? this.decodeHtmlEntities(m[1]) : "";
                if (candidate && !this.isPlaceholderOrLogoImage(candidate)) {
                  imageUrl = candidate;
                  break;
                }
              }
            }

            // Discard generic SVG/logo/pixel/tiny-thumbnail placeholders
            if (imageUrl && this.isPlaceholderOrLogoImage(imageUrl)) {
              imageUrl = undefined;
            }

            const tags = extractTags(item.title, description);
            const isAgenciaBrasil = feedName.startsWith("Agência Brasil");

            // If no real image in RSS tags/body, fetch the source article's official og:image / twitter:image
            if (!imageUrl && item.link?.startsWith("http")) {
              imageUrl = await this.fetchPageOgImage(item.link);
            }

            // Validate Agência Brasil photos strictly (blocks 1x1 pixels, SVGs, or broken links)
            if (isAgenciaBrasil && imageUrl) {
              const ok = await this.isValidPhotoUrl(imageUrl);
              if (!ok) {
                imageUrl = undefined;
              }
            }

            // Register real photo so Redação avoids reusing RSS photos
            if (imageUrl) {
              usedImageUrls.add(imageUrl);
              const imgKey = normalizeImageKey(imageUrl);
              if (imgKey) usedImageUrls.add(imgKey);
            }

            // Never invent or substitute stock photos on original RSS articles.
            // Agência Brasil without real verified photo stays radar-only (isDraft=true); other feeds without real photo are skipped.
            const radarOnly = !imageUrl && isAgenciaBrasil;
            if (!imageUrl && !isAgenciaBrasil) return null;

            const cleanLink = this.canonicalizeUrl(item.link);
            const rawGuid = item.guid ? this.canonicalizeUrl(String(item.guid)) : "";
            const canonicalId =
              rawGuid && rawGuid.startsWith("http") && !this.isGenericGuidUrl(rawGuid)
                ? rawGuid
                : cleanLink || (rawGuid && !this.isGenericGuidUrl(rawGuid) ? rawGuid : randomUUID());

            return {
              id: canonicalId,
              title: item.title,
              description: description.substring(0, 300) + (description.length > 300 ? "..." : ""),
              content: undefined,
              imageUrl,
              category,
              source,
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

    // Limita a concorrência e mantém a ordem de prioridade mesmo com respostas fora de ordem.
    const results: NewsArticle[][] = [];
    let next = 0;
    const worker = async () => {
      while (next < RSS_FEEDS.length) {
        const index = next++;
        const feed = RSS_FEEDS[index];
        results[index] = await this.fetchRSSFeed(feed.url, feed.name, feed.category, sharedUsedImageUrls);
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    for (const articles of results) {
      for (const article of articles) {
        const titleKey = newsKey(article);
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
