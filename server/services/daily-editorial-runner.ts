import type { NewsArticle, NewsCategory } from "../../shared/schema.js";
import { schedulePhotoMotion } from "./photo-motion.js";
import { invalidateArticleCache } from "./editorial-cache.js";
import { storage } from "../storage.js";
import {
  NEUTRAL_BRAND_IMAGE_URL,
  OutdatedSourceError,
  generateArticle,
  getAvailableAIProviders,
} from "./ai-editorial-service.js";
import { selectLicensedPhotoWithAI } from "./licensed-photo-sources.js";
import { confirmSameFactBatchWithAI, DEDUPE_BATCH_SIZE, type DedupeCandidateArticle } from "./news-dedupe.js";
import { getDailyEditorialStatus, getTodayStartBRT } from "./daily-editorial-planner.js";
import { getEditorialSettings } from "./editorial-settings-service.js";
import { translateSingleArticle } from "./translation-service.js";
import {
  DAILY_EDITORIAL_VIDEO_QUOTA,
  cachePhotoOnlyDecision,
  resolveAndCacheEditorialVideo,
  selectEditorialVideo,
  verifyVideoPlayable,
} from "./stock-video-service.js";
import { db } from "../../db/index.js";
import { editorialVideos, newsArticles } from "../../shared/schema.js";
import { and, desc, eq, gte, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";

const STOPWORDS = new Set([
  "para", "como", "mais", "pela", "pelo", "pelos", "pelas", "entre", "sobre", "apos",
  "contra", "depois", "antes", "onde", "quando", "porque", "tambem", "pode", "podem",
  "sera", "esta", "estao", "foram", "isso", "esse", "essa", "este", "aqui", "novo",
  "nova", "novos", "novas", "anos", "dias", "hoje", "ontem", "amanha", "janeiro",
  "brasil", "cidade", "disse", "fazer", "apos", "todos", "todas", "pelo", "pela",
]);

function normalizeText(input: string): string {
  return (input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function sameHeadline(previous: string, next: string) {
  const normalize = (s: string) => normalizeText(s).replace(/[^a-z0-9]+/g, " ").trim();
  return normalize(previous) === normalize(next);
}

function tokenizeTitle(title: string): Set<string> {
  return new Set(
    normalizeText(title)
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w))
  );
}

const RJ_SOURCES = [
  "prefeitura do rio",
  "veja rio",
  "jornal o dia",
  "agenda cultural rio de janeiro",
  "o globo rio",
];

const RJ_TERMS_REGEX =
  /\b(rio de janeiro|carioca|cariocas|fluminense|rj|copacabana|ipanema|leblon|barra da tijuca|tijuca|botafogo|flamengo|vasco|maracana|niteroi|duque de caxias|nova iguacu|baixada fluminense|zona sul|zona norte|zona oeste|cet-rio|cet rio|metrorio|metro rio|brt|supervia|galeao|santos dumont|lapa|santa teresa|recreio|jacarepagua|campo grande|bangu|madureira|alerj|eduardo paes|eduardo cavaliere|claudio castro|carnaval|sapucai|rock in rio|praia)\b/i;

const OUT_OF_STATE_LOCAL_REGEX =
  /\b(df|distrito federal|samambaia|ceilandia|taguatinga|aguas claras|planaltina|sobradinho|asa sul|asa norte|belo horizonte|bh|minas gerais|curitiba|porto alegre|salvador|recife|fortaleza|manaus|goiania|florianopolis|campinas|guarulhos|grande sp|zona leste de sp|zona sul de sp)\b/i;

const NATIONAL_CONSUMER_REGEX =
  /\b(salario minimo|inss|enem|stf|banco central|receita federal|bandeira tarifaria|energia|combustivel|selic|ipca|bolsa familia|sus|vacina|vacinacao|fgts|imposto de renda|pix|gov\.br)\b/i;

const RIO_CLUB_REGEX =
  /\b(flamengo|fluminense|vasco|botafogo|maracana|carioca|selecao brasileira)\b/i;

export function filterAndPrioritizeRJSources(
  sources: NewsArticle[],
  category: NewsCategory,
  isFrontPage: boolean,
  recentManualTitles: string[]
): NewsArticle[] {
  const recentTokenSets = recentManualTitles.map((t) => tokenizeTitle(t));

  // 1. Exclude stories that overlap >= 2 meaningful title tokens with recent Redação articles (72h)
  const fresh = sources.filter((s) => {
    const tokens = tokenizeTitle(s.title);
    for (const prev of recentTokenSets) {
      let overlap = 0;
      tokens.forEach((tok) => {
        if (prev.has(tok)) overlap++;
      });
      if (overlap >= 2) return false;
    }
    return true;
  });



  const scored = fresh.map((a) => {
    const normSrc = normalizeText(a.source || "");
    const normText = normalizeText(`${a.title || ""} ${a.description || ""}`);

    let rjScore = 0;
    if (RJ_SOURCES.some((rs) => normSrc.includes(rs))) rjScore += 3;
    const rjMatches = normText.match(new RegExp(RJ_TERMS_REGEX.source, "gi"));
    if (rjMatches) rjScore += Math.min(4, rjMatches.length * 2);

    const hasOutOfState = OUT_OF_STATE_LOCAL_REGEX.test(normText);
    const hasNationalConsumer = NATIONAL_CONSUMER_REGEX.test(normText);
    const isOutOfStateLocal = hasOutOfState && rjScore === 0 && !hasNationalConsumer;

    const clubMatches = normText.match(new RegExp(RIO_CLUB_REGEX.source, "gi"));
    const rioClubScore = clubMatches ? Math.min(4, clubMatches.length * 2) : 0;

    return { article: a, rjScore, rioClubScore, isOutOfStateLocal };
  });

  const shouldFilterOutOfState =
    isFrontPage ||
    ["cidade", "geral", "shows", "gastronomia", "vida-noturna", "cultura", "internacional"].includes(category);

  let eligible = shouldFilterOutOfState
    ? scored.filter((item) => !item.isOutOfStateLocal)
    : scored;

  if (eligible.length === 0) {
    eligible = scored;
  }

  eligible.sort((a, b) => {
    if (category === "esportes") {
      if (b.rioClubScore !== a.rioClubScore) return b.rioClubScore - a.rioClubScore;
    }
    if (b.rjScore !== a.rjScore) return b.rjScore - a.rjScore;
    return new Date(b.article.publishedAt).getTime() - new Date(a.article.publishedAt).getTime();
  });

  return eligible.map((item) => item.article);
}

let aiGenerationRunning = false;
let lastAiGenerationMs = 0;

export async function getTodayManualArticlesWithVideoCount() {
  const todayStart = getTodayStartBRT();
  const todayRows = await db
    .select()
    .from(newsArticles)
    .where(
      and(
        eq(newsArticles.isManual, true),
        eq(newsArticles.isDraft, false),
        gte(newsArticles.publishedAt, todayStart)
      )
    )
    .orderBy(desc(newsArticles.publishedAt));

  const nonGuideRows = todayRows.filter((row) => {
    const tags = Array.isArray(row.tags) ? row.tags : [];
    return !tags.includes("guia-rio");
  });

  if (nonGuideRows.length === 0) {
    return { articles: nonGuideRows, videoCount: 0, videoIds: new Set<string>() };
  }

  const videoRows = await db
    .select({ articleId: editorialVideos.articleId })
    .from(editorialVideos)
    .where(isNotNull(editorialVideos.videoUrl));

  const videoIds = new Set(videoRows.map((v) => v.articleId));
  const videoCount = nonGuideRows.filter((r) => videoIds.has(r.id)).length;
  return { articles: nonGuideRows, videoCount, videoIds };
}

/**
 * Minimum video quota disabled: dailyVideoQuota is strictly a maximum cap.
 * Articles without a faithful, vision-approved video stay on animated photo.
 */
export async function ensureDailyEditorialVideoQuota(_quota = DAILY_EDITORIAL_VIDEO_QUOTA): Promise<number> {
  const { videoCount } = await getTodayManualArticlesWithVideoCount();
  return videoCount;
}

/**
 * Generates up to 15 original AI articles per day (America/Sao_Paulo):
 *   - 3 shifts × 5 articles (Manhã 07h–11h, Tarde 13h–17h, Noite 19h–23h)
 *   - Slot 1 of each shift: Front-page lead (alternating cidade / geral) tagged "destaque-capa"
 *   - Slots 2–3 of each shift: Most-read sections inside balanced daily pool
 *   - Slots 4–5 of each shift: Rotation across sections longest without an original article
 */
export async function isSameFactAsRecentRedacao(
  candidate: { title: string; description?: string; source?: string },
  recentManual24h: DedupeCandidateArticle[],
  options?: {
    customChecker?: (
      pairs: Array<{ a: DedupeCandidateArticle; b: DedupeCandidateArticle }>
    ) => Promise<Map<number, { sameFact: boolean; reason: string }>>;
  }
): Promise<{ duplicate: boolean; matchedTitle?: string; reason?: string }> {
  if (recentManual24h.length === 0) return { duplicate: false };
  const exactHit = recentManual24h.find((r) => sameHeadline(r.title, candidate.title));
  if (exactHit) {
    return { duplicate: true, matchedTitle: exactHit.title, reason: "Título idêntico já publicado." };
  }

  const candObj: DedupeCandidateArticle = {
    id: "__candidate__",
    title: candidate.title,
    description: candidate.description || "",
    source: candidate.source || "Olá Carioca",
    publishedAt: new Date().toISOString(),
  };

  for (let start = 0; start < recentManual24h.length; start += DEDUPE_BATCH_SIZE) {
    const chunk = recentManual24h.slice(start, start + DEDUPE_BATCH_SIZE);
    const pairs = chunk.map((r) => ({ a: r, b: candObj }));
    const res = options?.customChecker
      ? await options.customChecker(pairs)
      : await confirmSameFactBatchWithAI(pairs, { deadlineMs: Date.now() + 18_000 });
    for (let i = 0; i < chunk.length; i++) {
      const v = res.get(i + 1);
      if (v?.sameFact) {
        return { duplicate: true, matchedTitle: chunk[i].title, reason: v.reason };
      }
    }
  }
  return { duplicate: false };
}

export async function runDailyEditorialSlot(trigger: "startup" | "scheduled" | "manual") {
  if (!getAvailableAIProviders().defaultProvider) {
    return { skipped: true, reason: "no_ai_provider" as const };
  }

  const now = Date.now();
  const minGapMs = trigger === "manual" ? 65_000 : process.env.VERCEL ? 60_000 : 20 * 60 * 1000;
  if (aiGenerationRunning || now - lastAiGenerationMs < minGapMs) {
    const waitSec = Math.max(1, Math.ceil((minGapMs - (now - lastAiGenerationMs)) / 1000));
    console.log(`⏭️  [AI] Geração ignorada — outra em andamento ou recente (aguarde ~${waitSec}s)`);
    return {
      skipped: true,
      reason: (aiGenerationRunning ? "already_running" : "rate_limited") as "already_running" | "rate_limited",
      waitSeconds: waitSec,
    };
  }
  aiGenerationRunning = true;
  lastAiGenerationMs = now;

  let chosenCategory: NewsCategory = "cidade";
  try {
    const plan = await getDailyEditorialStatus();
    if (!plan.nextSlot || plan.remaining <= 0) {
      console.log(`⏭️  [AI] Meta diária atingida (${plan.publishedToday}/${plan.quota}) — aguardando próximo dia`);
      return { skipped: true, reason: "quota_reached" as const, plan };
    }

    const slot = plan.nextSlot;
    chosenCategory = slot.category;
    const isFrontPage = slot.role === "primeira-pagina" || slot.role === "urgente";
    console.log(`🤖 [AI] [${slot.slotNumber}/${plan.quota} · ${slot.roleLabel}] Gerando em "${chosenCategory}" (${trigger})`);

    // Load all admin rows once to extract recent manual titles (72h dedup) & all existing image URLs
    const allAdminRows = await storage.getAllNewsForAdmin();
    const seventyTwoHoursAgo = Date.now() - 72 * 60 * 60 * 1000;
    const twentyFourHoursAgo = Date.now() - 24 * 60 * 60 * 1000;
    const recentManualTitles = allAdminRows
      .filter((a) => a.isManual && new Date(a.publishedAt).getTime() >= seventyTwoHoursAgo)
      .map((a) => a.title);
    const recentManual24h: DedupeCandidateArticle[] = allAdminRows
      .filter((a) => a.isManual && !a.isDraft && new Date(a.publishedAt).getTime() >= twentyFourHoursAgo)
      .map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description || "",
        source: a.source || "Olá Carioca",
        publishedAt: a.publishedAt,
      }));

    const usedImageUrls = allAdminRows
      .filter((a) => a.imageUrl)
      .map((a) => a.imageUrl as string);

    // Get candidate sources excluding Olá Carioca / Diário do Carioca (also includes radar-only Agência Brasil drafts)
    let sources = slot.urgentSourceIds
      ? allAdminRows.filter(a => slot.urgentSourceIds!.includes(a.id))
      : await storage.getNews(chosenCategory, 25, 0);
    sources = sources.filter((a) => a.source !== "Olá Carioca" && a.source !== "Diário do Carioca" && !a.isManual);

    if (!slot.urgentSourceIds && sources.length < 10) {
      const seenIds = new Set(sources.map((s) => s.id));
      for (const item of allAdminRows) {
        if (item.category === chosenCategory && !item.isManual && item.source !== "Olá Carioca" && item.source !== "Diário do Carioca" && !seenIds.has(item.id)) {
          sources.push(item);
          seenIds.add(item.id);
        }
      }
    }

    // For front-page leads, enrich pool with cidade + geral RJ items so RJ always leads
    if (isFrontPage && !slot.urgentSourceIds) {
      const seenIds = new Set(sources.map((s) => s.id));
      for (const item of allAdminRows) {
        if (
          (item.category === "cidade" || item.category === "geral") &&
          !item.isManual &&
          item.source !== "Olá Carioca" &&
          item.source !== "Diário do Carioca" &&
          !seenIds.has(item.id)
        ) {
          sources.push(item);
          seenIds.add(item.id);
        }
      }
    }

    if (!slot.urgentSourceIds && sources.length === 0) {
      const anyRecent = await storage.getNews(undefined, 25, 0);
      sources = anyRecent.filter((a) => a.source !== "Olá Carioca" && a.source !== "Diário do Carioca" && !a.isManual);
    }
    if (sources.length === 0) {
      console.log(`⚠️  [AI] Sem artigos fonte para "${chosenCategory}" — pulando`);
      return { skipped: true, reason: "no_sources" as const, slot };
    }

    const maxAgeMs = 72 * 60 * 60 * 1000;
    const isFreshReliableSource = (a: NewsArticle) => {
      const ms = Date.parse(a.publishedAt || "");
      if (Number.isNaN(ms)) return false;
      const age = Date.now() - ms;
      return age >= -24 * 60 * 60 * 1000 && age <= maxAgeMs;
    };

    const prioritizedSources = slot.urgentSourceIds
      ? slot.urgentSourceIds.map(id => sources.find(a => a.id === id))
          .filter((a): a is NewsArticle => !!a && !a.isManual && isFreshReliableSource(a))
      : filterAndPrioritizeRJSources(sources, chosenCategory, isFrontPage, recentManualTitles)
          .filter(isFreshReliableSource);

    if (prioritizedSources.length < (slot.urgentSourceIds ? 2 : 1)) {
      console.log(`⚠️  [AI] Sem fontes recentes (<= 72h) com data confiável para "${chosenCategory}" — pulando`);
      return { skipped: true, reason: "no_fresh_sources" as const, slot };
    }

    let generated = null;
    for (let attempt = 0; attempt < Math.min(5, prioritizedSources.length); attempt++) {
      const primary = prioritizedSources[attempt];
      const pool = slot.urgentSourceIds
        ? prioritizedSources.slice(attempt, attempt + 3)
        : [primary, ...prioritizedSources.filter((s) => s.id !== primary.id)].slice(0, 10);
      if (slot.urgentSourceIds && pool.length < 2) break;
      try {
        const candidate = await generateArticle({
          category: chosenCategory,
          sourceArticles: pool,
          usedImageUrls,
          focus: slot.focus,
          primaryArticleId: primary.id,
        });
        if (recentManualTitles.some(title => sameHeadline(title, candidate.title))) {
          console.log("[AI] Título já publicado. Tentando outra pauta.");
          continue;
        }
        const factCheck = await isSameFactAsRecentRedacao(
          { title: candidate.title, description: candidate.description, source: "Olá Carioca" },
          recentManual24h
        );
        if (factCheck.duplicate) {
          console.log(`⏭️  [AI] Mesmo fato já publicado nas últimas 24h ("${factCheck.matchedTitle?.slice(0, 48)}"): ${factCheck.reason || "repetido"}. Tentando outra pauta.`);
          continue;
        }
        generated = candidate;
        break;
      } catch (err: any) {
        if (err instanceof OutdatedSourceError) {
          console.warn(`⏭️  [AI] Fonte recusada por validade temporal (${chosenCategory}): ${err.message}`);
          continue;
        }
        throw err;
      }
    }

    if (!generated) {
      console.log(`⚠️  [AI] Todas as fontes candidatas para "${chosenCategory}" foram recusadas por data, evento encerrado ou repetição — pulando`);
      return { skipped: true, reason: "outdated_sources" as const, slot };
    }

    const tags = Array.isArray(generated.tags) ? [...generated.tags] : [];
    if (slot.urgentSourceIds && !tags.includes("urgente")) tags.push("urgente");
    if (isFrontPage && !tags.includes("destaque-capa")) {
      tags.push("destaque-capa");
    }

    const article = await storage.createNewsArticle({
      title: generated.title,
      description: generated.description,
      content: generated.content,
      category: generated.category,
      tags,
      source: "Olá Carioca",
      author: "Redação",
      imageUrl: generated.imageUrl,
      photoCredit: generated.photoCredit,
      isManual: true,
      isDraft: false,
    });

    await storage.clearCache();

    // Auto-pre-translate each new Redação article into ES and EN so multilingual views load instantly
    try {
      await translateSingleArticle(article, "es");
      await translateSingleArticle(article, "en");
    } catch (trErr: any) {
      console.warn(`⚠️  [AI] Pré-tradução ES/EN ignorada:`, trErr?.message || trErr);
    }

    // Media policy controlled by Admin Editorial Settings (auto | photo | video)
    try {
      const settings = await getEditorialSettings();
      if (settings.dailyMediaMode === "photo") {
        await cachePhotoOnlyDecision(article, "Configurado no admin como somente foto em movimento (Ken Burns).");
      } else if (settings.dailyMediaMode === "video") {
        await resolveAndCacheEditorialVideo(article, {
          allowSafeThematicFallback: false,
          dailyCapReached: false,
        });
      } else {
        const quota = settings.dailyVideoQuota ?? DAILY_EDITORIAL_VIDEO_QUOTA;
        const { videoCount } = await getTodayManualArticlesWithVideoCount();
        if (quota > 0 && videoCount < quota) {
          await resolveAndCacheEditorialVideo(article, {
            allowSafeThematicFallback: false,
          });
        } else {
          await cachePhotoOnlyDecision(article);
        }
      }
    } catch (vidErr: any) {
      console.warn(`⚠️  [AI] Curadoria de vídeo ignorada:`, vidErr?.message || vidErr);
    }
    if (article.imageUrl && article.imageUrl !== NEUTRAL_BRAND_IMAGE_URL) {
      schedulePhotoMotion(article.id);
    }

    console.log(`✅ [AI] [${slot.slotNumber}/${plan.quota} · ${slot.roleLabel}] Publicado em "${chosenCategory}" (nota ${generated.qualityScore}): "${generated.title}"`);
    return {
      skipped: false,
      article,
      slot,
      qualityScore: generated.qualityScore,
    };
  } catch (error: any) {
    console.error(`❌ [AI] Falha na geração (${chosenCategory}):`, error.message);
    return { skipped: true, reason: "error" as const, error: error.message };
  } finally {
    aiGenerationRunning = false;
  }
}

export function parseLastVideoAttemptMs(matchReason?: string | null): number {
  const m = String(matchReason || "").match(/\[tentativa=([^\]]+)\]/i);
  if (!m?.[1]) return 0;
  const ms = Date.parse(m[1]);
  return Number.isFinite(ms) ? ms : 0;
}

export function stampVideoAttempt(matchReason: string | null | undefined, iso = new Date().toISOString()): string {
  const clean = String(matchReason || "").replace(/\s*\[tentativa=[^\]]+\]/gi, "").trim();
  return `${clean} [tentativa=${iso}]`.trim();
}

const OLD_VIDEO_REJECTION_RE =
  /(\[foto-temporaria\]|Sem vídeo exclusivo compatível|Sem vídeo fiel aprovado|Foto em movimento de banco)/i;

export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Stamps [tentativa=ISO] (or creates a [foto-temporaria] row when missing)
 * BEFORE starting an article's media search, so if the run is cut off mid-item
 * the next round automatically moves on to a different article.
 */
export function buildPreAttemptMatchReason(
  previousMatchReason: string | null | undefined,
  iso = new Date().toISOString()
): string {
  const base = previousMatchReason && previousMatchReason.trim()
    ? previousMatchReason.trim()
    : "[foto-temporaria] Na fila automática de vídeo.";
  return stampVideoAttempt(base, iso);
}

export function isVideoQueueEligible(
  article: { guideUpdate?: { videoUrl?: string | null } | null },
  videoRow?: { videoUrl?: string | null; matchReason?: string | null } | null,
  isBrokenVideo = false
): boolean {
  // Guides that already have their own guideUpdate.videoUrl stay out of the queue
  if (article.guideUpdate?.videoUrl) return false;
  if (isBrokenVideo) return true;
  // Transient failure on publish leaves NO editorial_videos row -> MUST enter queue!
  if (!videoRow) return true;
  if (!videoRow.videoUrl) {
    return OLD_VIDEO_REJECTION_RE.test(videoRow.matchReason || "") || !videoRow.matchReason;
  }
  return false;
}

export function canAssignVideoUnderQuota(
  dailyVideoCount: number,
  dailyVideoQuota: number,
  isBrokenReplacement: boolean
): boolean {
  if (isBrokenReplacement) return true; // Replacing a broken video never counts against quota
  return dailyVideoQuota > 0 && dailyVideoCount < dailyVideoQuota;
}

function brtDayKey(date: Date | string): string {
  const d = date instanceof Date ? date : new Date(date);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Priority order for automatic video queue:
 *   1. Broken video (priority 0)
 *   2. New / no editorial_videos row (priority 1, newest first)
 *   3. Retries ([foto-temporaria] / old rejections) ordered oldest-attempt-first (priority 2)
 */
export function prioritizeVideoQueue<
  T extends {
    articleId: string;
    isBroken?: boolean;
    hasRow?: boolean;
    publishedAt?: Date | string;
    matchReason?: string | null;
  }
>(rows: T[]): T[] {
  const bucket = (r: T) => (r.isBroken ? 0 : !r.hasRow ? 1 : 2);
  const pubMs = (r: T) => (r.publishedAt ? new Date(r.publishedAt).getTime() : 0);
  return [...rows].sort((a, b) => {
    const ba = bucket(a);
    const bb = bucket(b);
    if (ba !== bb) return ba - bb;
    if (ba === 1) return pubMs(b) - pubMs(a); // newest no-row first
    return parseLastVideoAttemptMs(a.matchReason) - parseLastVideoAttemptMs(b.matchReason); // oldest attempt first
  });
}

/**
 * Orders pending [foto-temporaria] video retries oldest-attempt-first
 * (never-attempted rows first), guaranteeing every pending article gets its turn.
 */
export function orderVideoRetryQueue<T extends { articleId: string; matchReason?: string | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => parseLastVideoAttemptMs(a.matchReason) - parseLastVideoAttemptMs(b.matchReason));
}

export async function isMediaUrlHealthy(
  url: string | null | undefined,
  expectedType: "image" | "video",
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  if (!url || !/^https:\/\//i.test(url)) return false;
  if (expectedType === "image" && /pixabay\.com\/get\//i.test(url)) return false;
  try {
    let resp = await fetchImpl(url, { method: "HEAD", signal: AbortSignal.timeout(5000) });
    if (resp.status === 405 || resp.status === 403) {
      resp = await fetchImpl(url, {
        method: "GET",
        headers: { Range: "bytes=0-1024" },
        signal: AbortSignal.timeout(5000),
      });
    }
    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    const okStatus = resp.status === 200 || resp.status === 206;
    if (!okStatus) return false;
    return expectedType === "image" ? ct.startsWith("image/") && !ct.includes("svg") : ct.startsWith("video/");
  } catch {
    return false;
  }
}

/**
 * Orders pending photo retries oldest-attempt-first (never-attempted first),
 * using photo_credit.lastAttemptAt (zero schema migration).
 */
export function orderPhotoRetryQueue<T extends { id: string; photoCredit?: { lastAttemptAt?: string } | null }>(rows: T[]): T[] {
  const parse = (r: T) => {
    const ms = r.photoCredit?.lastAttemptAt ? Date.parse(r.photoCredit.lastAttemptAt) : 0;
    return Number.isFinite(ms) ? ms : 0;
  };
  return [...rows].sort((a, b) => parse(a) - parse(b));
}

/**
 * Pure persistence helper for video repairs — saves an approved replacement EVEN when
 * the article previously held a broken video URL (fixes the old `if (!v.videoUrl)` bug).
 * If no replacement is approved for a broken video, saves backup in match_reason and
 * moves the article to [foto-temporaria] with [tentativa=ISO].
 */
export async function applyVideoRepairDecision(params: {
  articleId: string;
  previousVideoUrl: string | null;
  previousMatchReason: string | null;
  replacement: {
    videoUrl: string;
    posterUrl: string | null;
    provider: "pexels" | "pixabay" | null;
    query: string | null;
    description: string | null;
    matchReason: string | null;
  } | null;
  attemptIso?: string;
  persist: (update: {
    videoUrl: string | null;
    posterUrl?: string | null;
    provider?: "pexels" | "pixabay" | null;
    query?: string | null;
    description?: string | null;
    matchReason: string;
    backupVideoUrl?: string | null;
  }) => Promise<void>;
}): Promise<"replaced" | "cleared_to_temp" | "stamped_retry"> {
  const attemptIso = params.attemptIso || new Date().toISOString();
  if (params.replacement?.videoUrl) {
    await params.persist({
      videoUrl: params.replacement.videoUrl,
      posterUrl: params.replacement.posterUrl,
      provider: params.replacement.provider,
      query: params.replacement.query,
      description: params.replacement.description,
      matchReason: params.replacement.matchReason || "Vídeo substituto aprovado pela visão.",
      backupVideoUrl: params.previousVideoUrl,
    });
    return "replaced";
  }
  if (params.previousVideoUrl) {
    const backupTag = `[backup-video=${params.previousVideoUrl}]`;
    const base = `[foto-temporaria] Vídeo anterior quebrado — sem substituto aprovado ainda. Retry diário por 7 dias. ${backupTag}`;
    await params.persist({
      videoUrl: null,
      posterUrl: null,
      provider: null,
      matchReason: stampVideoAttempt(base, attemptIso),
      backupVideoUrl: params.previousVideoUrl,
    });
    return "cleared_to_temp";
  }
  await params.persist({
    videoUrl: null,
    matchReason: stampVideoAttempt(params.previousMatchReason, attemptIso),
  });
  return "stamped_retry";
}

/**
 * Daily 7-day automatic media check & repair for ALL published Redação articles:
 * - Scans ALL articles from the last 7 days in batches (no 40-item truncation).
 * - Photos: rotating oldest-attempt-first queue so every pending/broken photo gets a turn.
 * - Videos: saves approved replacement even when replacing a BROKEN video URL; if none is
 *   approved, backs up the broken URL, clears it, marks [foto-temporaria] and retries for 7 days.
 * - Saves each item immediately as it completes and clears cache on any photo OR video update.
 * - Never modifies title, text, date, or slug.
 */
export async function repairPendingEditorialMedia(
  maxPerRun = 2,
  options?: { maxVideoRetries?: number; maxDurationMs?: number; fetchImpl?: typeof fetch }
): Promise<{
  checked: number;
  replaced: number;
  brokenPhotos: number;
  brokenVideos: number;
  queuedVideos: number;
  videosRetried: number;
  videosReplaced: number;
  stoppedEarly: boolean;
  rejections: Array<{ id: string; title: string; reason: string }>;
}> {
  if (!process.env.PEXELS_API_KEY) {
    return {
      checked: 0,
      replaced: 0,
      brokenPhotos: 0,
      brokenVideos: 0,
      queuedVideos: 0,
      videosRetried: 0,
      videosReplaced: 0,
      stoppedEarly: false,
      rejections: [],
    };
  }

  const startedAt = Date.now();
  const maxDurationMs = options?.maxDurationMs ?? 45_000;
  const deadlineMs = startedAt + maxDurationMs;
  const hasTimeBudget = () => Date.now() < deadlineMs;
  const fetchImpl = options?.fetchImpl || fetch;
  const maxVideoRetries = options?.maxVideoRetries ?? 3;
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const settings = await getEditorialSettings().catch(() => ({ dailyVideoQuota: DAILY_EDITORIAL_VIDEO_QUOTA }));
  const dailyVideoQuota = settings.dailyVideoQuota ?? DAILY_EDITORIAL_VIDEO_QUOTA;
  const rejections: Array<{ id: string; title: string; reason: string }> = [];
  let stoppedEarly = false;

  // Scan ALL Redação articles from the last 7 days in batches (no 40-item cap)
  const pageSize = 50;
  let offset = 0;
  const recent: Array<typeof newsArticles.$inferSelect> = [];
  while (true) {
    const batch = await db
      .select()
      .from(newsArticles)
      .where(
        and(
          eq(newsArticles.isManual, true),
          eq(newsArticles.isDraft, false),
          gte(newsArticles.publishedAt, sevenDaysAgo)
        )
      )
      .orderBy(desc(newsArticles.publishedAt))
      .limit(pageSize)
      .offset(offset);
    if (batch.length === 0) break;
    recent.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  // Check ALL photo links in parallel (max 8 concurrent), then rotate oldest-attempt-first
  const photoHealth = await mapWithConcurrency(recent, 8, async (r) => {
    const needsSwap =
      !r.imageUrl ||
      r.imageUrl === NEUTRAL_BRAND_IMAGE_URL ||
      /pixabay\.com\/get\//i.test(r.imageUrl) ||
      !(await isMediaUrlHealthy(r.imageUrl, "image", fetchImpl));
    return { r, needsSwap };
  });
  const pendingPhotoPool = photoHealth.filter((x) => x.needsSwap).map((x) => x.r);
  const brokenPhotoRows = orderPhotoRetryQueue(
    pendingPhotoPool.map((r) => ({ ...r, photoCredit: (r.photoCredit as any) || null }))
  ).slice(0, maxPerRun);

  let replaced = 0;
  if (brokenPhotoRows.length > 0 && hasTimeBudget()) {
    const allUrlsRows = await db
      .select({ id: newsArticles.id, imageUrl: newsArticles.imageUrl })
      .from(newsArticles)
      .where(isNotNull(newsArticles.imageUrl));

    for (const row of brokenPhotoRows) {
      if (!hasTimeBudget()) {
        stoppedEarly = true;
        break;
      }
      // Pre-stamp lastAttemptAt & increment attemptCount BEFORE searching so retries vary AI queries
      const prevAttemptCount = Number((row.photoCredit as any)?.attemptCount || 0);
      const nextAttemptCount = prevAttemptCount + 1;
      const preAttemptCredit = {
        author: row.photoCredit?.author || "Olá Carioca",
        source: row.photoCredit?.source || "Olá Carioca",
        isArchive: row.photoCredit?.isArchive ?? false,
        creditLine: row.photoCredit?.creditLine || "Arte: Olá Carioca",
        lastAttemptAt: new Date().toISOString(),
        attemptCount: nextAttemptCount,
      };
      await db
        .update(newsArticles)
        .set({ photoCredit: preAttemptCredit as any })
        .where(eq(newsArticles.id, row.id));

      const usedImageUrls = allUrlsRows
        .filter((u) => u.id !== row.id && u.imageUrl && u.imageUrl !== NEUTRAL_BRAND_IMAGE_URL)
        .map((u) => u.imageUrl as string);

      try {
        const pick = await selectLicensedPhotoWithAI({
          title: row.title,
          description: row.description || "",
          category: row.category,
          usedImageUrls,
          attemptNumber: prevAttemptCount,
          deadlineMs,
        });
        if (!pick.imageUrl || pick.imageUrl === NEUTRAL_BRAND_IMAGE_URL || /pixabay\.com\/get\//i.test(pick.imageUrl)) {
          continue;
        }
        await db
          .update(newsArticles)
          .set({ imageUrl: pick.imageUrl, photoCredit: pick.credit, photoMotion: null })
          .where(eq(newsArticles.id, row.id));
        allUrlsRows.push({ id: row.id, imageUrl: pick.imageUrl });
        schedulePhotoMotion(row.id);
        replaced++;
        await storage.clearCache();
        await invalidateArticleCache(row.id, { reason: "media-repair-photo" });
        console.log(`🔄 [MediaRepair] Foto atualizada (${pick.source}): "${row.title.slice(0, 50)}"`);
      } catch (err: any) {
        console.warn(`⚠️  [MediaRepair] Falha em "${row.title.slice(0, 40)}":`, err?.message || err);
      }
    }
  }

  // Real video health check + universal queue (broken -> no row/new -> [foto-temporaria]/old rejections)
  let brokenVideos = 0;
  let queuedVideos = 0;
  let videosRetried = 0;
  let videosReplaced = 0;
  if (recent.length > 0 && hasTimeBudget()) {
    const videoRows = await db.select().from(editorialVideos);
    const videoByArticle = new Map(videoRows.map((v) => [v.articleId, v]));
    const usedVideos = new Set<string>(
      videoRows.map((v) => v.videoUrl).filter((u): u is string => Boolean(u))
    );

    // Count existing videos per BRT publication day to strictly honor dailyVideoQuota
    const videosByDay = new Map<string, number>();
    for (const r of recent) {
      const v = videoByArticle.get(r.id);
      if (v?.videoUrl) {
        const day = brtDayKey(r.publishedAt);
        videosByDay.set(day, (videosByDay.get(day) || 0) + 1);
      }
    }

    const pendingQueue: Array<{
      articleId: string;
      row: typeof newsArticles.$inferSelect;
      v?: typeof editorialVideos.$inferSelect;
      isBroken: boolean;
      hasRow: boolean;
      publishedAt: Date;
      matchReason: string | null;
    }> = [];

    // Check ALL video links in parallel (max 8 concurrent)
    const videoChecks = await mapWithConcurrency(recent, 8, async (r) => {
      const v = videoByArticle.get(r.id);
      const isBroken = Boolean(v?.videoUrl && !(await isMediaUrlHealthy(v.videoUrl, "video", fetchImpl)));
      return { r, v, isBroken };
    });

    for (const { r, v, isBroken } of videoChecks) {
      if (isBroken) brokenVideos++;
      if (!isVideoQueueEligible(r, v, isBroken)) continue;
      pendingQueue.push({
        articleId: r.id,
        row: r,
        v,
        isBroken,
        hasRow: Boolean(v),
        publishedAt: r.publishedAt,
        matchReason: v?.matchReason || null,
      });
    }

    queuedVideos = pendingQueue.length;
    const ordered = prioritizeVideoQueue(pendingQueue);

    for (const item of ordered) {
      if (videosRetried >= maxVideoRetries) break;
      if (!hasTimeBudget()) {
        stoppedEarly = true;
        break;
      }
      const { row, v, isBroken } = item;
      const day = brtDayKey(row.publishedAt);
      const currentDayCount = videosByDay.get(day) || 0;
      if (!canAssignVideoUnderQuota(currentDayCount, dailyVideoQuota, isBroken)) {
        rejections.push({ id: row.id, title: row.title, reason: `Limite diário atingido (${currentDayCount}/${dailyVideoQuota}) em ${day}` });
        continue;
      }

      videosRetried++;
      // Pre-stamp [tentativa=ISO] (and create [foto-temporaria] row if missing) BEFORE starting search,
      // so if this run is cut off mid-item the next round moves straight to another article!
      const preMatchReason = buildPreAttemptMatchReason(v?.matchReason, new Date().toISOString());
      if (!v) {
        await db
          .insert(editorialVideos)
          .values({ articleId: row.id, matchReason: preMatchReason })
          .onConflictDoNothing();
      } else if (!v.videoUrl) {
        await db
          .update(editorialVideos)
          .set({ matchReason: preMatchReason })
          .where(eq(editorialVideos.articleId, row.id));
      }

      try {
        const pick = await selectEditorialVideo(
          {
            id: row.id,
            title: row.title,
            description: row.description || "",
            category: row.category as NewsCategory,
            tags: Array.isArray(row.tags) ? row.tags : [],
          },
          usedVideos,
          { deadlineMs }
        );
        const approved = pick.videoUrl && (await verifyVideoPlayable(pick.videoUrl)) ? pick : null;
        const outcome = await applyVideoRepairDecision({
          articleId: row.id,
          previousVideoUrl: v?.videoUrl || null,
          previousMatchReason: v?.matchReason || null,
          replacement: approved
            ? {
                videoUrl: approved.videoUrl!,
                posterUrl: approved.posterUrl,
                provider: approved.provider,
                query: approved.query,
                description: approved.description,
                matchReason: approved.matchReason,
              }
            : null,
          persist: async (upd) => {
            await db.transaction(async (tx) => {
              await tx.execute(sql`SELECT set_config('app.allow_editorial_media_repair', 'on', true)`);
              await tx
                .insert(editorialVideos)
                .values({
                  articleId: row.id,
                  videoUrl: upd.videoUrl,
                  posterUrl: upd.posterUrl ?? null,
                  provider: upd.provider ?? null,
                  query: upd.query ?? null,
                  description: upd.description ?? null,
                  matchReason: upd.matchReason,
                })
                .onConflictDoUpdate({
                  target: editorialVideos.articleId,
                  set: {
                    videoUrl: upd.videoUrl,
                    ...(upd.posterUrl !== undefined ? { posterUrl: upd.posterUrl } : {}),
                    ...(upd.provider !== undefined ? { provider: upd.provider } : {}),
                    ...(upd.query !== undefined ? { query: upd.query } : {}),
                    ...(upd.description !== undefined ? { description: upd.description } : {}),
                    matchReason: upd.matchReason,
                  },
                });
            });
          },
        });
        if (outcome === "replaced" && approved?.videoUrl) {
          usedVideos.add(approved.videoUrl);
          if (!isBroken) videosByDay.set(day, currentDayCount + 1);
          videosReplaced++;
          await storage.clearCache();
          await invalidateArticleCache(row.id, { reason: "media-repair-video" });
          console.log(`🎬 [MediaRepair] Vídeo substituto aprovado e salvo para "${row.title.slice(0, 45)}"`);
        } else if (outcome === "cleared_to_temp") {
          await storage.clearCache();
          await invalidateArticleCache(row.id, { reason: "media-repair-video-cleared" });
          rejections.push({ id: row.id, title: row.title, reason: pick.matchReason || "Sem substituto aprovado para vídeo quebrado" });
          console.log(`⚠️  [MediaRepair] Vídeo quebrado movido para [foto-temporaria]: "${row.title.slice(0, 45)}"`);
        } else {
          rejections.push({ id: row.id, title: row.title, reason: pick.matchReason || "Nenhum vídeo aprovado pela visão" });
        }
      } catch (err: any) {
        rejections.push({ id: row.id, title: row.title, reason: err?.message || "Erro na tentativa" });
        console.warn(`⚠️  [MediaRepair] Retry de vídeo falhou em "${row.title.slice(0, 40)}":`, err?.message || err);
      }
    }
  } else if (!hasTimeBudget()) {
    stoppedEarly = true;
  }

  return {
    checked: recent.length,
    replaced,
    brokenPhotos: pendingPhotoPool.length,
    brokenVideos,
    queuedVideos,
    videosRetried,
    videosReplaced,
    stoppedEarly,
    rejections,
  };
}
