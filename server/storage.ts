import { type User, type InsertUser, type NewsArticle, type Event, type NewsCategory, type EventDB, type InsertEvent, resolveDisplayedMedia, slugifyTitle } from "../shared/schema.js";
import { randomUUID } from "crypto";
import { db } from "../db/index.js";
import { events as eventsTable, newsArticles as newsArticlesTable, newsletterSubscribers, articleTranslations, editorialVideos as editorialVideosTable } from "../shared/schema.js";
import { eq, ne, or, desc, sql, and, gte, isNull } from "drizzle-orm";
import { seoService } from "./services/seo-service.js";
import { normalizeImageKey } from "./services/stock-image-service.js";
import { publishedByNewsroom } from "./services/newsroom-eligibility.js";
import { newsKey } from "./services/news-key.js";
import { isGenericShareImage } from "./services/ge-image.js";
import { computeImageDHash, isStandardDefaultImage, separateSamePhotoCards, shouldHoldForDedupe, type DedupeCandidateArticle } from "./services/news-dedupe.js";

const SITE_URL = (process.env.SITE_URL || "https://olacarioca.com.br").replace(/\/$/, "");

function stripUrlFragment(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  if (!trimmed.startsWith("http")) return trimmed.replace(/#.*$/, "").trim();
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

function deduplicateByTitle(articles: NewsArticle[]): NewsArticle[] {
  const seen = new Set<string>();
  const unique: NewsArticle[] = [];
  for (const a of articles) {
    const key = newsKey(a);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    unique.push(a);
  }
  return unique;
}

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  getCachedNews(): Promise<NewsArticle[] | null>;
  setCachedNews(news: NewsArticle[]): Promise<void>;
  getCachedEvents(): Promise<Event[] | null>;
  setCachedEvents(events: Event[]): Promise<void>;
  clearCache(): Promise<void>;
  clearEventsCache(): Promise<void>;
  clearAllEvents(): Promise<number>;
  cleanupNonRioturAutoEvents(): Promise<number>;

  saveEvents(events: Event[]): Promise<number>;
  getEvents(category?: NewsCategory): Promise<Event[]>;

  saveNews(articles: NewsArticle[]): Promise<number>;
  getNews(category?: NewsCategory, limit?: number, offset?: number): Promise<NewsArticle[]>;
  getNewsPage(options: { category?: NewsCategory; limit: number; offset: number; sort?: "recentes" | "popular" }): Promise<{ news: NewsArticle[]; total: number }>;
  getGuides(): Promise<NewsArticle[]>;
  getOriginalArticles(limit: number, since?: Date): Promise<NewsArticle[]>;
  getNewsById(id: string, includeDrafts?: boolean): Promise<NewsArticle | undefined>;
  getAllNewsForAdmin(category?: NewsCategory): Promise<NewsArticle[]>;
  createNewsArticle(article: any): Promise<NewsArticle>;
  updateNewsArticle(id: string, article: any): Promise<NewsArticle>;
  deleteNewsArticle(id: string): Promise<boolean>;
  cleanupOldNews(daysOld?: number): Promise<number>;
  incrementViews(id: string, reader: string): Promise<boolean>;
  getMostRead(limit?: number): Promise<NewsArticle[]>;
  addNewsletterSubscriber(email: string, lang: string, country: string | null): Promise<void>;
}

function normalizeBrandText(text?: string | null): string | undefined {
  if (text === null || text === undefined) return undefined;
  return text
    .replace(/\bReda[çc][ãa]o\s+(?:do\s+)?Di[áa]rio\s+do\s+Carioca\b/gi, "Redação Olá Carioca")
    .replace(/\b(?:O\s+)?Di[áa]rio\s+do\s+Carioca\b/gi, "Olá Carioca");
}

function requireStockCover(url: unknown, photoCredit?: any) {
  if (typeof url !== "string" || !url.trim()) {
    throw new Error("Selecione uma foto licenciada (Agência Brasil, Wikimedia Commons ou Pexels) ou arte neutra do Olá Carioca.");
  }
  if (/pixabay\.com\/get\//i.test(url)) {
    throw new Error("Links expirantes pixabay.com/get/* não são permitidos.");
  }
  const allowed =
    url === "https://olacarioca.com.br/og-default.png" ||
    /^https:\/\/(?:imagens\.ebc\.com\.br\/|(?:upload|thumb)\.wikimedia\.org\/|images\.pexels\.com\/(?:photos|videos)\/|cdn\.pixabay\.com\/photo\/)/i.test(url);
  if (!allowed) {
    throw new Error("Fonte de foto não permitida. Use Agência Brasil, Wikimedia Commons, Pexels ou arte neutra do Olá Carioca.");
  }
  if (url !== "https://olacarioca.com.br/og-default.png" && photoCredit && (!photoCredit.author || !photoCredit.source)) {
    throw new Error("Foto sem autor ou fonte confirmados não pode ser publicada.");
  }
}

function mapArticle(article: any): NewsArticle {
  const displayed = resolveDisplayedMedia(article);
  return {
    id: article.id,
    title: article.isManual ? (normalizeBrandText(article.title) || article.title) : article.title,
    slug: article.slug || undefined,
    description: article.isManual
      ? (normalizeBrandText(article.description) || article.description)
      : article.description,
    content: article.isManual ? normalizeBrandText(article.content) : undefined,
    guideUpdate: article.guideUpdate ?? undefined,
    imageUrl: displayed.imageUrl,
    imageHash: article.imageHash ?? undefined,
    duplicateOfId: article.duplicateOfId ?? undefined,
    photoMotion: currentMotion(article, displayed.imageUrl),
    photoCredit: displayed.photoCredit,
    category: article.category as NewsCategory,
    source: normalizeBrandText(article.source) || article.source,
    publishedAt: article.publishedAt.toISOString(),
    url: article.url,
    author: normalizeBrandText(article.author),
    views: article.views ?? 0,
    tags: Array.isArray(article.tags) ? article.tags : [],
    isManual: article.isManual,
    isDraft: article.isDraft,
  };
}

function currentMotion(
  article: { isManual: boolean; imageUrl?: string | null; guideUpdate?: { poster?: string; posterCredit?: any } | null; photoMotion?: typeof newsArticlesTable.$inferSelect.photoMotion },
  displayedImageUrl?: string
) {
  const plan = article.photoMotion;
  const img = displayedImageUrl ?? (article.guideUpdate?.poster || article.imageUrl);
  if (!article.isManual || !plan || plan.image !== img) return undefined;
  const { x, y, shot, provider } = plan;
  return { x, y, shot, provider };
}

// Public listings cover published articles from the last 7 days (20 days for Grande Rio)
// O Fluminense is paused and hidden until ofluminense.com.br images stop returning Cloudflare 403 (rows preserved in DB).
function recentNewsFilter(category?: NewsCategory) {
  const days = category === "regiao-metropolitana" ? 20 : 7;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return and(
    eq(newsArticlesTable.isDraft, false),
    isNull(newsArticlesTable.duplicateOfId),
    isNull(newsArticlesTable.dedupePendingSince),
    ne(newsArticlesTable.source, "O Fluminense"),
    gte(newsArticlesTable.publishedAt, cutoff),
    category ? eq(newsArticlesTable.category, category) : undefined
  );
}

// Category tabs sort chronologically. Only the unfiltered feed prioritizes photos.
function recentNewsOrder(category?: NewsCategory) {
  const byDate = [desc(newsArticlesTable.publishedAt), newsArticlesTable.id];
  return category ? byDate : [sql`(coalesce(${newsArticlesTable.imageUrl}, '') = '')`, ...byDate];
}

export class MemStorage implements IStorage {
  private users: Map<string, User>;
  private newsCache: NewsArticle[] | null = null;
  private eventsCache: Event[] | null = null;
  private newsCacheTime: number = 0;
  private eventsCacheTime: number = 0;
  private readonly CACHE_DURATION = 2 * 60 * 1000; // 2 minutes

  constructor() {
    this.users = new Map();
  }

  async getUser(id: string): Promise<User | undefined> {
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find(
      (user) => user.username === username,
    );
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const id = randomUUID();
    const user: User = {
      ...insertUser,
      id,
      createdAt: new Date(),
      role: insertUser.role || 'editor',
      isActive: insertUser.isActive ?? true,
      mustChangePassword: insertUser.mustChangePassword ?? false,
    };
    this.users.set(id, user);
    return user;
  }

  async getCachedNews(): Promise<NewsArticle[] | null> {
    const now = Date.now();
    if (this.newsCache && (now - this.newsCacheTime) < this.CACHE_DURATION) {
      return this.newsCache;
    }
    return null;
  }

  async setCachedNews(news: NewsArticle[]): Promise<void> {
    this.newsCache = news;
    this.newsCacheTime = Date.now();
  }

  async getCachedEvents(): Promise<Event[] | null> {
    const now = Date.now();
    if (this.eventsCache && (now - this.eventsCacheTime) < this.CACHE_DURATION) {
      return this.eventsCache;
    }
    return null;
  }

  async setCachedEvents(events: Event[]): Promise<void> {
    this.eventsCache = events;
    this.eventsCacheTime = Date.now();
  }

  async clearCache(): Promise<void> {
    this.newsCache = null;
    this.eventsCache = null;
    this.newsCacheTime = 0;
    this.eventsCacheTime = 0;
  }

  async clearEventsCache(): Promise<void> {
    this.eventsCache = null;
    this.eventsCacheTime = 0;
  }

  async saveEvents(events: Event[]): Promise<number> {
    let savedCount = 0;

    // Upsert events to database (update if exists, insert if not)
    for (const event of events) {
      const eventData = {
        id: event.id,
        title: event.title,
        description: event.description,
        imageUrl: event.imageUrl,
        category: event.category,
        date: new Date(event.date),
        time: event.time,
        venue: event.venue,
        ticketUrl: event.ticketUrl,
        price: event.price,
        source: event.id.startsWith('riotur-') ? 'riotur' :
          event.id.startsWith('sympla-') ? 'sympla' :
            event.id.startsWith('eventbrite-') ? 'eventbrite' :
              event.id.startsWith('vejario-') ? 'vejario' : 'manual',
        isManual: false,
      };

      try {
        // Use upsert to insert or update
        await db.insert(eventsTable)
          .values(eventData)
          .onConflictDoUpdate({
            target: eventsTable.id,
            set: {
              title: eventData.title,
              description: eventData.description,
              imageUrl: eventData.imageUrl,
              category: eventData.category,
              date: eventData.date,
              time: eventData.time,
              venue: eventData.venue,
              ticketUrl: eventData.ticketUrl,
              price: eventData.price,
              source: eventData.source,
            },
          });
        savedCount++;
      } catch (error) {
        console.error(`Error saving event ${event.id}:`, error);
      }
    }

    return savedCount;
  }

  async getEvents(category?: NewsCategory): Promise<Event[]> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let allEvents = await db.select().from(eventsTable)
      .where(sql`${eventsTable.date} >= ${today.toISOString()}`)
      .orderBy(eventsTable.date);

    if (allEvents.length === 0) {
      const thirtyDaysAgo = new Date(today);
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      allEvents = await db.select().from(eventsTable)
        .where(sql`${eventsTable.date} >= ${thirtyDaysAgo.toISOString()}`)
        .orderBy(desc(eventsTable.date));
    }

    const mappedEvents: Event[] = allEvents.map((event: EventDB) => ({
      id: event.id,
      title: event.title,
      description: event.description,
      imageUrl: event.imageUrl || undefined,
      category: event.category as NewsCategory,
      date: event.date.toISOString(),
      time: event.time || undefined,
      venue: event.venue || undefined,
      ticketUrl: event.ticketUrl || undefined,
      price: event.price || undefined,
    }));

    if (category && category !== 'geral') {
      return mappedEvents.filter(e => e.category === category);
    }

    return mappedEvents;
  }

  async cleanupOldEvents(daysOld: number = 2): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    const result = await db.execute(
      sql`DELETE FROM ${eventsTable} 
          WHERE "date" < ${cutoffDate.toISOString()} 
          RETURNING id`
    );

    const deletedCount = Array.isArray(result) ? result.length : 0;

    if (deletedCount > 0) {
      console.log(`🗑️  Deleted ${deletedCount} events older than ${daysOld} days`);
      await this.clearEventsCache();
    }

    return deletedCount;
  }

  async clearAllEvents(): Promise<number> {
    const result = await db.delete(eventsTable);
    await this.clearEventsCache();
    console.log("🗑️  Cleared all events from database");
    return 0;
  }

  async cleanupNonRioturAutoEvents(): Promise<number> {
    const result = await db.execute(
      sql`DELETE FROM ${eventsTable}
          WHERE "is_manual" = false
          AND coalesce("source", '') <> 'riotur'
          RETURNING id`
    );
    const deletedCount = Array.isArray(result) ? result.length : 0;
    if (deletedCount > 0) {
      await this.clearEventsCache();
    }
    return deletedCount;
  }

  async saveNews(articles: NewsArticle[]): Promise<number> {
    let savedCount = 0;

    // Build lookup maps across existing Redação + recent RSS rows to prevent title/URL AND image collisions
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const existingRows = await db
      .select({
        id: newsArticlesTable.id,
        title: newsArticlesTable.title,
        source: newsArticlesTable.source,
        publishedAt: newsArticlesTable.publishedAt,
        url: newsArticlesTable.url,
        imageUrl: newsArticlesTable.imageUrl,
        imageHash: newsArticlesTable.imageHash,
        isManual: newsArticlesTable.isManual,
      })
      .from(newsArticlesTable)
      .where(or(eq(newsArticlesTable.isManual, true), gte(newsArticlesTable.publishedAt, thirtyDaysAgo)));

    const existingById = new Map<string, { imageUrl: string | null; imageHash: string | null; isManual: boolean }>();
    const recentActiveForDedupe: DedupeCandidateArticle[] = [];
    const fortyEightHoursAgo = Date.now() - 48 * 60 * 60 * 1000;
    const byTitle = new Map<string, string>();
    const byUrl = new Map<string, string>();
    const usedImageOwner = new Map<string, string>();
    const allUsedUrls = new Set<string>();

    // Register Redação (manual) image ownership FIRST so Redação ALWAYS wins any collision
    const sortedRows = [...existingRows].sort((a, b) => (a.isManual === b.isManual ? 0 : a.isManual ? -1 : 1));
    for (const row of sortedRows) {
      existingById.set(row.id, {
        imageUrl: row.imageUrl || null,
        imageHash: row.imageHash || null,
        isManual: Boolean(row.isManual),
      });
      if (new Date(row.publishedAt).getTime() >= fortyEightHoursAgo) {
        recentActiveForDedupe.push({
          id: row.id,
          title: row.title,
          source: row.source,
          publishedAt: row.publishedAt,
          imageUrl: row.imageUrl,
          imageHash: row.imageHash,
          isManual: row.isManual,
        });
      }
      if (!row.isManual) {
        const tk = newsKey(row);
        if (tk && !byTitle.has(tk)) byTitle.set(tk, row.id);
        const uk = stripUrlFragment(row.url);
        if (uk && !byUrl.has(uk)) byUrl.set(uk, row.id);
      }
      if (row.imageUrl) {
        allUsedUrls.add(row.imageUrl);
        const ik = normalizeImageKey(row.imageUrl);
        if (ik && !usedImageOwner.has(ik)) {
          usedImageOwner.set(ik, row.id);
        }
      }
    }

    const isStockUrl = (u?: string | null) =>
      Boolean(u && /images\.pexels\.com|pixabay\.com\/get|cdn\.pixabay\.com/i.test(u));
    const isBadPlaceholder = (u?: string | null) =>
      !u || isGenericShareImage(u) || /\.svg(\?|$)|ebc\.png|[?&]o=rss|pixel|1x1|logo|assets-ebc|[?&](?:w|width)=(?:[1-9]\d?|[1-3]\d{2})(?:&|$)/i.test(u);

    for (const article of articles) {
      const titleKey = newsKey(article);
      const cleanUrl = stripUrlFragment(article.url);
      const existingId = (titleKey ? byTitle.get(titleKey) : undefined) || (cleanUrl ? byUrl.get(cleanUrl) : undefined);
      const targetId = existingId || article.id;
      const existingRow = existingById.get(targetId);

      // NEVER alter or replace an original RSS article's photo with a stock photo.
      // Only reuse the previously saved URL when the feed temporarily omits imageUrl AND the saved URL is itself a real original photo (not stock/placeholder).
      let finalImageUrl: string | undefined = article.imageUrl;
      let finalIsDraft = Boolean(article.isDraft);

      if (!finalImageUrl && existingRow?.imageUrl && !isBadPlaceholder(existingRow.imageUrl) && !isStockUrl(existingRow.imageUrl)) {
        finalImageUrl = existingRow.imageUrl;
      }

      if (finalImageUrl && isBadPlaceholder(finalImageUrl)) {
        finalImageUrl = undefined;
      }

      // If an RSS article has no verified original photo, keep it as radar-only (Agência Brasil) or skip saving.
      if (!finalImageUrl) {
        if (article.source.startsWith("Agência Brasil")) {
          finalIsDraft = true;
        } else {
          continue;
        }
      }

      // Compute perceptual dHash (16x16 = 256 bits) for new/changed photos; never blocks import if unreadable
      let finalImageHash: string | null =
        existingRow && existingRow.imageUrl === finalImageUrl && existingRow.imageHash
          ? existingRow.imageHash
          : null;
      if (!finalImageHash && finalImageUrl && !isStandardDefaultImage(finalImageUrl)) {
        finalImageHash = await computeImageDHash(finalImageUrl, 4000).catch(() => null);
      }

      // Hold brand-new suspicious articles BEFORE publishing (released on next AI check or after 15 min)
      const isNewArticle = !existingRow;
      const candidateMeta: DedupeCandidateArticle = {
        id: targetId,
        title: article.title,
        description: article.description,
        source: article.source,
        publishedAt: article.publishedAt,
        imageUrl: finalImageUrl,
        imageHash: finalImageHash,
        isManual: false,
      };
      const holdForDedupe =
        isNewArticle && !finalIsDraft && shouldHoldForDedupe(candidateMeta, recentActiveForDedupe);

      const newsData = {
        id: targetId,
        title: article.title,
        description: article.description,
        content: article.content || null,
        imageUrl: finalImageUrl,
        imageHash: finalImageHash,
        dedupePendingSince: holdForDedupe ? new Date() : null,
        category: article.category,
        source: article.source,
        publishedAt: new Date(article.publishedAt),
        url: cleanUrl || article.url,
        author: article.author || null,
        isManual: false,
        isDraft: finalIsDraft,
        tags: article.tags ?? [],
      };

      try {
        await db.insert(newsArticlesTable)
          .values(newsData)
          .onConflictDoUpdate({
            target: newsArticlesTable.id,
            set: {
              title: newsData.title,
              description: newsData.description,
              content: newsData.content,
              imageUrl: newsData.imageUrl,
              imageHash: sql`COALESCE(${newsData.imageHash}, ${newsArticlesTable.imageHash})`,
              category: newsData.category,
              source: newsData.source,
              publishedAt: newsData.publishedAt,
              url: newsData.url,
              author: newsData.author,
              isDraft: newsData.isDraft,
              tags: newsData.tags,
            },
          });
        existingById.set(targetId, { imageUrl: finalImageUrl || null, imageHash: finalImageHash, isManual: false });
        if (isNewArticle && !finalIsDraft) {
          recentActiveForDedupe.push(candidateMeta);
        }
        if (titleKey) byTitle.set(titleKey, targetId);
        if (cleanUrl) byUrl.set(cleanUrl, targetId);
        if (finalImageUrl) {
          allUsedUrls.add(finalImageUrl);
          const ik = normalizeImageKey(finalImageUrl);
          if (ik) usedImageOwner.set(ik, targetId);
        }
        savedCount++;
      } catch (error) {
        console.error(`Error saving news article ${targetId}:`, error);
      }
    }

    return savedCount;
  }

  async getNews(category?: NewsCategory, limit?: number, offset?: number): Promise<NewsArticle[]> {
    const query = db.select().from(newsArticlesTable)
      .where(recentNewsFilter(category))
      .orderBy(...recentNewsOrder(category));

    const allRows = limit !== undefined
      ? await query.limit(Math.max((limit + (offset ?? 0)) + 24, 60))
      : await query;

    const deduped = separateSamePhotoCards(
      deduplicateByTitle(allRows.map((article: any) => mapArticle(article))),
      limit ?? 12
    );
    return limit !== undefined
      ? deduped.slice(offset ?? 0, (offset ?? 0) + limit)
      : deduped;
  }

  async getNewsPage({ category, limit, offset, sort = "recentes" }: {
    category?: NewsCategory;
    limit: number;
    offset: number;
    sort?: "recentes" | "popular";
  }): Promise<{ news: NewsArticle[]; total: number }> {
    const where = recentNewsFilter(category);
    const order = recentNewsOrder(category);
    const windowSize = Math.min(400, Math.max(offset + limit * 3, 60));

    const [rows, [{ total }]] = await Promise.all([
      db.select().from(newsArticlesTable)
        .where(where)
        .orderBy(...(sort === "popular" ? [desc(newsArticlesTable.views), ...order] : order))
        .limit(windowSize),
      db.select({ total: sql<number>`count(*)::int` }).from(newsArticlesTable).where(where),
    ]);

    const mapped = deduplicateByTitle(rows.map((article: any) => mapArticle(article)));
    const separated = separateSamePhotoCards(mapped, limit);
    return { news: separated.slice(offset, offset + limit), total };
  }

  // Published originals with a full body, without the 7-day window (sitemaps and RSS)
  async getGuides(): Promise<NewsArticle[]> {
    const guides = await db.select().from(newsArticlesTable).where(and(
      eq(newsArticlesTable.isManual, true), eq(newsArticlesTable.isDraft, false),
      isNull(newsArticlesTable.duplicateOfId),
      isNull(newsArticlesTable.dedupePendingSince),
      sql`${newsArticlesTable.tags}::jsonb @> '["guia-rio"]'::jsonb`
    )).orderBy(desc(newsArticlesTable.publishedAt));
    return guides.map(mapArticle);
  }

  async getOriginalArticles(limit: number, since?: Date): Promise<NewsArticle[]> {
    const rows = await db.select().from(newsArticlesTable)
      .where(
        and(
          eq(newsArticlesTable.isDraft, false),
          isNull(newsArticlesTable.duplicateOfId),
          isNull(newsArticlesTable.dedupePendingSince),
          eq(newsArticlesTable.isManual, true),
          eq(newsArticlesTable.source, "Olá Carioca"),
          sql`${newsArticlesTable.publishedAt} <= now()`,
          sql`length(trim(${newsArticlesTable.content})) >= 300`,
          since ? gte(newsArticlesTable.publishedAt, since) : undefined
        )
      )
      .orderBy(desc(newsArticlesTable.publishedAt))
      .limit(limit);

    return rows.map((article: any) => mapArticle(article));
  }

  async incrementViews(id: string, reader: string): Promise<boolean> {
    // Resolve aliases before claiming a rolling window. Only its winner increments.
    const rows = await db.execute(sql`
      WITH article AS (
        SELECT id FROM news_articles
        WHERE (id = ${id} OR slug = ${id}) AND NOT is_draft
        ORDER BY (id = ${id}) DESC LIMIT 1
      ), claim AS (
        INSERT INTO article_view_windows (view_key, counted_at)
        SELECT encode(sha256(convert_to(${reader}::text || ':' || id, 'UTF8')), 'hex'), now()
        FROM article
        ON CONFLICT (view_key) DO UPDATE SET counted_at = excluded.counted_at
        WHERE article_view_windows.counted_at <= now() - interval '24 hours'
        RETURNING view_key
      )
      UPDATE news_articles SET views = views + 1
      WHERE id IN (SELECT id FROM article) AND EXISTS (SELECT 1 FROM claim)
      RETURNING id
    `);
    return rows.length === 1;
  }

  async getMostRead(limit: number = 5): Promise<NewsArticle[]> {
    const oneDayAgo = new Date(Date.now() - 86_400_000);

    const rows = await db.select().from(newsArticlesTable)
      .where(
        and(
          eq(newsArticlesTable.isDraft, false),
          isNull(newsArticlesTable.duplicateOfId),
          isNull(newsArticlesTable.dedupePendingSince),
          sql`${newsArticlesTable.views} > 0`,
          gte(newsArticlesTable.publishedAt, oneDayAgo)
        )
      )
      .orderBy(desc(newsArticlesTable.views), desc(newsArticlesTable.publishedAt))
      .limit(limit * 2);

    return separateSamePhotoCards(rows.map((article: any) => mapArticle(article)), limit).slice(0, limit);
  }

  async getNewsById(id: string, includeDrafts: boolean = false): Promise<NewsArticle | undefined> {
    const result = await db.select().from(newsArticlesTable).where(or(eq(newsArticlesTable.id, id), eq(newsArticlesTable.slug, id)));

    if (result.length === 0) return undefined;

    let article = result[0];

    if (!includeDrafts && article.isDraft) {
      return undefined;
    }

    // If this article was marked as duplicate of a canonical article, resolve to the canonical!
    if (!includeDrafts && article.duplicateOfId) {
      const canonicalRows = await db.select().from(newsArticlesTable)
        .where(eq(newsArticlesTable.id, article.duplicateOfId))
        .limit(1);
      if (canonicalRows.length > 0 && !canonicalRows[0].isDraft) {
        article = canonicalRows[0];
      }
    }

    return mapArticle(article);
  }

  async createNewsArticle(articleData: any): Promise<NewsArticle> {
    const id = randomUUID();
    if (!articleData.isDraft && !articleData.tags?.includes("guia-rio")) {
      requireStockCover(articleData.imageUrl, articleData.photoCredit);
    }
    const baseSlug = slugifyTitle(articleData.slug || articleData.title);
    const existingSlug = await db.select({ id: newsArticlesTable.id })
      .from(newsArticlesTable)
      .where(eq(newsArticlesTable.slug, baseSlug))
      .limit(1);
    const slug = existingSlug.length > 0 ? `${baseSlug}-${id.slice(0, 6)}` : baseSlug;

    const newsData = {
      id,
      title: articleData.title,
      slug,
      description: articleData.description,
      content: articleData.content || null,
      imageUrl: articleData.imageUrl || null,
      photoCredit: articleData.photoCredit || null,
      category: articleData.category,
      source: articleData.source || 'Olá Carioca',
      publishedAt: articleData.publishedAt ? new Date(articleData.publishedAt) : new Date(),
      url: articleData.url || '',
      author: articleData.author || null,
      isManual: true,
      isDraft: articleData.isDraft || false,
      tags: Array.isArray(articleData.tags) ? articleData.tags : [],
    };

    await db.insert(newsArticlesTable).values(newsData);

    if (publishedByNewsroom(newsData)) {
      // Notifica o Google em background (fire and forget)
      seoService.notifyGoogle(`${SITE_URL}/noticia/${encodeURIComponent(newsData.slug || newsData.id)}`, "URL_UPDATED").catch(console.error);
    }

    return {
      id: newsData.id,
      title: newsData.title,
      slug: newsData.slug,
      description: newsData.description,
      content: newsData.content || undefined,
      imageUrl: newsData.imageUrl || undefined,
      photoCredit: newsData.photoCredit || undefined,
      category: newsData.category as NewsCategory,
      source: newsData.source,
      publishedAt: newsData.publishedAt.toISOString(),
      url: newsData.url,
      author: newsData.author || undefined,
      tags: newsData.tags,
      isManual: true,
      isDraft: newsData.isDraft,
    };
  }

  async getAllNewsForAdmin(category?: NewsCategory): Promise<any[]> {
    const [allNews, videoRows] = await Promise.all([
      db.select().from(newsArticlesTable).orderBy(desc(newsArticlesTable.publishedAt)),
      db.select({
        articleId: editorialVideosTable.articleId,
        videoUrl: editorialVideosTable.videoUrl,
        provider: editorialVideosTable.provider,
        matchReason: editorialVideosTable.matchReason,
      }).from(editorialVideosTable).catch(() => []),
    ]);

    const videoByArticle = new Map<string, { videoUrl: string | null; provider: string | null; matchReason: string | null }>();
    for (const v of videoRows) {
      videoByArticle.set(v.articleId, {
        videoUrl: v.videoUrl || null,
        provider: v.provider || null,
        matchReason: v.matchReason || null,
      });
    }

    const mappedNews = allNews.map((article: any) => {
      const media = videoByArticle.get(article.id);
      return {
        id: article.id,
        title: article.title,
        slug: article.slug || undefined,
        description: article.description,
        content: article.content || undefined,
        imageUrl: article.imageUrl || undefined,
        photoMotion: currentMotion(article),
        photoCredit: article.photoCredit ?? undefined,
        category: article.category as NewsCategory,
        source: article.source,
        publishedAt: article.publishedAt.toISOString(),
        url: article.url,
        author: article.author || undefined,
        views: article.views ?? 0,
        tags: Array.isArray(article.tags) ? article.tags : [],
        isDraft: article.isDraft,
        isManual: article.isManual,
        editorialVideoUrl: media?.videoUrl || null,
        editorialVideoProvider: media?.provider || null,
        editorialMediaReason: media?.matchReason || null,
      };
    });

    if (category) {
      return mappedNews.filter((n: any) => n.category === category);
    }

    return mappedNews;
  }

  async updateNewsArticle(id: string, articleData: any): Promise<NewsArticle> {
    const existing = await db.select().from(newsArticlesTable).where(eq(newsArticlesTable.id, id));
    if (existing.length === 0) {
      throw new Error('Article not found');
    }

    const current = existing[0];
    if (current.isManual && !current.tags?.includes("guia-rio") && !(articleData.isDraft ?? current.isDraft)) {
      requireStockCover(
        articleData.imageUrl === undefined ? current.imageUrl : articleData.imageUrl,
        articleData.photoCredit === undefined ? current.photoCredit : articleData.photoCredit
      );
    }
    const updateData: any = {};

    if (articleData.title !== undefined) updateData.title = articleData.title;
    if (articleData.description !== undefined) updateData.description = articleData.description;
    if (articleData.content !== undefined) updateData.content = articleData.content || null;
    if (articleData.imageUrl !== undefined) updateData.imageUrl = articleData.imageUrl || null;
    if (articleData.photoCredit !== undefined) updateData.photoCredit = articleData.photoCredit || null;
    if (articleData.category !== undefined) updateData.category = articleData.category;
    if (articleData.source !== undefined) updateData.source = articleData.source;
    if (articleData.url !== undefined) updateData.url = articleData.url;
    if (articleData.author !== undefined) updateData.author = articleData.author || null;
    if (articleData.isDraft !== undefined) updateData.isDraft = articleData.isDraft;
    if (articleData.publishedAt !== undefined) updateData.publishedAt = new Date(articleData.publishedAt);
    if (articleData.tags !== undefined) updateData.tags = Array.isArray(articleData.tags) ? articleData.tags : [];
    if (articleData.slug !== undefined && String(articleData.slug).trim()) {
      const cleanSlug = slugifyTitle(String(articleData.slug));
      const conflict = await db.select({ id: newsArticlesTable.id })
        .from(newsArticlesTable)
        .where(and(eq(newsArticlesTable.slug, cleanSlug), sql`${newsArticlesTable.id} <> ${id}`))
        .limit(1);
      updateData.slug = conflict.length > 0 ? `${cleanSlug}-${id.slice(0, 6)}` : cleanSlug;
    }

    if (Object.keys(updateData).length === 0) {
      return this.getNewsById(id, true) as Promise<NewsArticle>;
    }

    await db.transaction(async tx => {
      await tx.update(newsArticlesTable).set(updateData).where(eq(newsArticlesTable.id, id));
      const textChanged = (["title", "description", "content"] as const)
        .some(key => key in updateData && updateData[key] !== current[key]);
      if (current.isManual && textChanged) {
        await tx.delete(articleTranslations).where(eq(articleTranslations.articleId, id));
      }
    });

    const updated = await this.getNewsById(id, true);
    if (!updated) {
      throw new Error('Article not found after update');
    }

    if (publishedByNewsroom(updated)) {
      seoService.notifyGoogle(`${SITE_URL}/noticia/${encodeURIComponent(updated.slug || updated.id)}`, "URL_UPDATED").catch(console.error);
    } else if (publishedByNewsroom(current) && updated.isDraft === true) {
      seoService.notifyGoogle(`${SITE_URL}/noticia/${encodeURIComponent(updated.slug || updated.id)}`, "URL_DELETED").catch(console.error);
    }

    return updated;
  }

  async deleteNewsArticle(id: string): Promise<boolean> {
    const article = await this.getNewsById(id, true);
    const result = await db.delete(newsArticlesTable).where(eq(newsArticlesTable.id, id));
    
    if (article && publishedByNewsroom(article)) {
      seoService.notifyGoogle(`${SITE_URL}/noticia/${encodeURIComponent(article.slug || id)}`, "URL_DELETED").catch(console.error);
    }
    
    return true;
  }

  async cleanupOldNews(daysOld: number = 7): Promise<number> {
    await db.execute(sql`DELETE FROM article_view_windows WHERE counted_at <= now() - interval '24 hours'`);
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    // Delete only non-manual articles older than cutoff date
    const result = await db.execute(
      sql`DELETE FROM ${newsArticlesTable} 
          WHERE "published_at" < ${cutoffDate.toISOString()} 
          AND "is_manual" = false
          RETURNING id`
    );

    const deletedCount = Array.isArray(result) ? result.length : 0;

    if (deletedCount > 0) {
      console.log(`🗑️  Deleted ${deletedCount} news articles older than ${daysOld} days`);
      await this.clearCache();
    }

    return deletedCount;
  }

  async addNewsletterSubscriber(email: string, lang: string, country: string | null): Promise<void> {
    await db.insert(newsletterSubscribers)
      .values({ email, lang, country })
      .onConflictDoNothing();
  }

  async getNewsletterSubscribers() {
    const { id, email, subscribedAt, isActive, country } = newsletterSubscribers;
    return db.select({ id, email, country }).from(newsletterSubscribers)
      .where(eq(isActive, true)).orderBy(desc(subscribedAt));
  }

  async deleteNewsletterSubscriber(id: string) {
    const deleted = await db.delete(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, id))
      .returning({ id: newsletterSubscribers.id });
    return deleted.length === 1;
  }

  async getNewsletterSubscriberCount(): Promise<number> {
    const rows = await db.select({ count: sql<number>`count(*)::int` }).from(newsletterSubscribers);
    return rows[0]?.count ?? 0;
  }

  async getEventsCount(): Promise<number> {
    const rows = await db.select({ count: sql<number>`count(*)::int` }).from(eventsTable);
    return rows[0]?.count ?? 0;
  }
}

export const storage = new MemStorage();
