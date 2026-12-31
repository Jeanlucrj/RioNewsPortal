import Anthropic from "@anthropic-ai/sdk";
import { geminiJson } from "./gemini.js";
import axios from "axios";
import type { NewsArticle } from "../../shared/schema.js";
import { compatibleClip, mediaBrief, mediaSelection, mediaPlan } from "./editorial-media.js";
import { verifyMediaWithVision } from "./media-vision-guard.js";
import { selectLicensedPhotoWithAI } from "./licensed-photo-sources.js";
import {
  callCloudflareText,
  computeProviderTimeoutMs,
  extractJsonString,
  getCloudflareConfig,
  isCloudflareArticleWritingEnabled,
  isCloudflareBudgetAvailable,
  isGroqModelCoolingDown,
  recordAICall,
  recordGroqModelCooldown,
  selectProviderOrder,
} from "./ai-provider-guard.js";
import type { PhotoCredit } from "../../shared/schema.js";
import { searchStockCandidates } from "./stock-image-service.js";

export type AIProvider = "auto" | "anthropic" | "gemini" | "groq";

export interface GeneratedArticle {
  title: string;
  titleOptions: string[];
  description: string;
  content: string;
  category: string;
  tags: string[];
  sources: string[];
  sourceUrls: string[];
  imageUrl?: string;
  photoCredit?: PhotoCredit;
  qualityScore: number;
  reviewNotes: string[];
  wordCount: number;
  providerUsed: "anthropic" | "gemini" | "groq";
}

export interface ReviewResult {
  title: string;
  titleOptions: string[];
  description: string;
  content: string;
  tags: string[];
  qualityScore: number;
  reviewNotes: string[];
  wordCount: number;
  providerUsed: "anthropic" | "gemini" | "groq";
}

export interface GenerateOptions {
  category: string;
  sourceArticles: NewsArticle[];
  tone?: "jornalistico" | "descontraido" | "analitico";
  focus?: string;
  usedImageUrls?: string[];
  provider?: AIProvider;
  primaryArticleId?: string;
}

export function getAvailableAIProviders() {
  const anthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const gemini = Boolean(process.env.GEMINI_API_KEY);
  const groq = Boolean(process.env.GROQ_API_KEY);
  return {
    anthropic,
    gemini,
    groq,
    defaultProvider: (groq ? "groq" : gemini ? "gemini" : anthropic ? "anthropic" : null) as
      | "anthropic"
      | "gemini"
      | "groq"
      | null,
  };
}

function resolveProvider(requested: AIProvider = "auto"): "anthropic" | "gemini" | "groq" {
  const avail = getAvailableAIProviders();
  if (requested === "anthropic") {
    if (!avail.anthropic) throw new Error("ANTHROPIC_API_KEY não configurada no servidor.");
    return "anthropic";
  }
  if (requested === "gemini") {
    if (!avail.gemini) throw new Error("GEMINI_API_KEY não configurada no servidor.");
    return "gemini";
  }
  if (requested === "groq") {
    if (!avail.groq && avail.gemini) return "gemini";
    if (!avail.groq) throw new Error("GROQ_API_KEY não configurada no servidor.");
    return "groq";
  }
  if (!avail.defaultProvider) {
    throw new Error(
      "Nenhuma chave de IA configurada. Defina GROQ_API_KEY (grátis), GEMINI_API_KEY (grátis) ou ANTHROPIC_API_KEY no .env."
    );
  }
  return avail.defaultProvider;
}

async function callLLM(
  prompt: string,
  provider: "anthropic" | "gemini" | "groq",
  systemPrompt?: string,
  onFallback?: () => void
): Promise<string> {
  if (provider === "anthropic") {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6";
    const resp = await client.messages.create({
      model,
      // Thinking tokens count toward max_tokens; low effort keeps both steps inside Vercel's 60s limit
      max_tokens: 16000,
      output_config: { effort: "low" },
      system: systemPrompt,
      messages: [{ role: "user", content: prompt }],
    });
    if (resp.stop_reason === "refusal") throw new Error("O Claude recusou gerar este conteúdo.");
    if (resp.stop_reason === "max_tokens") throw new Error("Resposta do Claude foi cortada pelo limite de tokens.");
    const textBlock = resp.content.find((b) => b.type === "text");
    return textBlock && "text" in textBlock ? textBlock.text : "";
  }

  if (provider === "groq") {
    const deadlineMs = Date.now() + 45_000;
    const geminiReserveMs = process.env.GEMINI_API_KEY ? 15_000 : 0;
    const cfEnabled = isCloudflareArticleWritingEnabled() && (await isCloudflareBudgetAvailable("other"));
    const order = selectProviderOrder({
      hasGroq: Boolean(process.env.GROQ_API_KEY),
      hasCloudflare: cfEnabled,
      hasGemini: Boolean(process.env.GEMINI_API_KEY),
      cloudflareNeuronsToday: cfEnabled ? 0 : 9500,
      purpose: "other",
    });

    for (const activeProvider of order) {
      if (activeProvider === "groq") {
        const model = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
        if (await isGroqModelCoolingDown(model)) continue;
        const timeout = computeProviderTimeoutMs({
          deadlineMs,
          reserveForNextMs: geminiReserveMs,
          maxAttemptMs: 16_000,
        });
        if (timeout <= 0) continue;
        const messages: Array<{ role: "system" | "user"; content: string }> = [];
        if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
        messages.push({ role: "user", content: prompt });
        try {
          const resp = await axios.post(
            "https://api.groq.com/openai/v1/chat/completions",
            { model, messages, temperature: 0.4, max_tokens: 4096 },
            {
              timeout,
              headers: {
                Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
                "Content-Type": "application/json",
              },
            }
          );
          const content = resp.data?.choices?.[0]?.message?.content?.trim();
          if (!content) throw new Error("Groq sem resposta válida");
          parseJsonFromLLM(content);
          await recordAICall("groq", model, "other", true);
          return content;
        } catch (err: any) {
          await recordAICall("groq", model, "other", false);
          if (err?.response?.status === 429) {
            await recordGroqModelCooldown(model, err?.response?.headers?.["retry-after"], 429, err?.message || "rate limit");
          } else {
            console.warn(`[EditorialAI] Groq model=${model} falhou (${err?.response?.status || err?.message}) — seguindo para próxima IA`);
          }
          onFallback?.();
        }
        continue;
      }

      if (activeProvider === "cloudflare") {
        const messages: Array<{ role: "system" | "user"; content: string }> = [];
        if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
        messages.push({ role: "user", content: prompt });
        const cfOut = await callCloudflareText({
          messages,
          purpose: "other",
          temperature: 0.4,
          maxTokens: 3200,
          timeoutMs: 16_000,
          deadlineMs,
          reserveForGeminiMs: geminiReserveMs,
        });
        const jsonStr = cfOut ? extractJsonString(cfOut.content) : null;
        if (jsonStr) {
          try {
            parseJsonFromLLM(jsonStr);
            return jsonStr;
          } catch {
            console.warn(`[EditorialAI] Cloudflare model=${cfOut?.model} retornou JSON inválido — caindo para Gemini`);
          }
        }
        continue;
      }

      if (activeProvider === "gemini") {
        const out = await geminiJson(prompt, systemPrompt);
        await recordAICall("gemini", process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "other", Boolean(out));
        return out;
      }
    }
    throw new Error("Groq, Cloudflare e Gemini indisponíveis para redação.");
  }
  return geminiJson(prompt, systemPrompt);
}

export async function callFastLLM(
  prompt: string,
  provider: "anthropic" | "gemini" | "groq",
  systemPrompt?: string
): Promise<string> {
  if (provider === "groq") {
    const deadlineMs = Date.now() + 26_000;
    const geminiReserveMs = process.env.GEMINI_API_KEY ? 10_000 : 0;
    const cfEnabled = isCloudflareArticleWritingEnabled() && (await isCloudflareBudgetAvailable("other"));
    const order = selectProviderOrder({
      hasGroq: Boolean(process.env.GROQ_API_KEY),
      hasCloudflare: cfEnabled,
      hasGemini: Boolean(process.env.GEMINI_API_KEY),
      cloudflareNeuronsToday: cfEnabled ? 0 : 9500,
      purpose: "other",
    });

    for (const activeProvider of order) {
      if (activeProvider === "groq") {
        const model = process.env.GROQ_FAST_MODEL || "openai/gpt-oss-20b";
        if (await isGroqModelCoolingDown(model)) continue;
        const timeout = computeProviderTimeoutMs({
          deadlineMs,
          reserveForNextMs: geminiReserveMs,
          maxAttemptMs: 8_000,
        });
        if (timeout <= 0) continue;
        const messages: Array<{ role: "system" | "user"; content: string }> = [];
        if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
        messages.push({ role: "user", content: prompt });
        try {
          const resp = await axios.post(
            "https://api.groq.com/openai/v1/chat/completions",
            {
              model,
              messages,
              temperature: 0.2,
              max_tokens: 1500,
              reasoning_effort: "low",
              response_format: { type: "json_object" },
            },
            {
              timeout,
              headers: {
                Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
                "Content-Type": "application/json",
              },
            }
          );
          const content = resp.data?.choices?.[0]?.message?.content?.trim();
          if (!content) throw new Error("Groq sem resposta válida");
          parseJsonFromLLM(content);
          await recordAICall("groq", model, "other", true);
          return content;
        } catch (err: any) {
          await recordAICall("groq", model, "other", false);
          if (err?.response?.status === 429) {
            await recordGroqModelCooldown(model, err?.response?.headers?.["retry-after"], 429, err?.message || "rate limit");
          }
        }
        continue;
      }

      if (activeProvider === "cloudflare") {
        const messages: Array<{ role: "system" | "user"; content: string }> = [];
        if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
        messages.push({ role: "user", content: prompt });
        const cfOut = await callCloudflareText({
          messages,
          purpose: "other",
          temperature: 0.2,
          maxTokens: 1500,
          timeoutMs: 10_000,
          deadlineMs,
          reserveForGeminiMs: geminiReserveMs,
        });
        const jsonStr = cfOut ? extractJsonString(cfOut.content) : null;
        if (jsonStr) {
          try {
            parseJsonFromLLM(jsonStr);
            return jsonStr;
          } catch {
            // Fall through to Gemini
          }
        }
        continue;
      }

      if (activeProvider === "gemini") {
        const out = await geminiJson(prompt, systemPrompt);
        await recordAICall("gemini", process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "other", Boolean(out));
        return out;
      }
    }
    throw new Error("Groq, Cloudflare e Gemini indisponíveis.");
  }
  return callLLM(prompt, provider, systemPrompt);
}

const STOPWORDS = new Set([
  "para", "como", "mais", "pela", "pelo", "pelos", "pelas", "entre", "sobre", "apos", "após",
  "contra", "depois", "antes", "onde", "quando", "porque", "tambem", "também", "pode", "podem",
  "sera", "será", "esta", "está", "estao", "estão", "foi", "foram", "isso", "esse", "essa",
  "este", "esta", "aqui", "novo", "nova", "novos", "novas", "anos", "dias", "hoje", "ontem",
  "amanha", "amanhã", "rio", "janeiro", "rj", "brasil", "cidade", "diz", "disse", "faz", "fazer",
]);

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w))
  );
}

function selectFocusedSources(
  sourceArticles: NewsArticle[],
  primaryArticleId?: string,
  focus?: string
): NewsArticle[] {
  if (sourceArticles.length <= 3) return sourceArticles;

  let primary = primaryArticleId
    ? sourceArticles.find((a) => a.id === primaryArticleId || a.slug === primaryArticleId)
    : undefined;

  if (!primary && focus?.trim()) {
    const focusTokens = tokenize(focus);
    if (focusTokens.size > 0) {
      let bestScore = 0;
      for (const a of sourceArticles) {
        const t = tokenize(`${a.title} ${a.description || ""}`);
        let overlap = 0;
        focusTokens.forEach((tok) => {
          if (t.has(tok)) overlap++;
        });
        if (overlap > bestScore) {
          bestScore = overlap;
          primary = a;
        }
      }
    }
  }

  if (!primary) {
    primary = [...sourceArticles].sort(
      (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    )[0];
  }

  const primaryTokens = tokenize(primary.title);
  const scored = sourceArticles
    .filter((a) => a.id !== primary!.id)
    .map((a) => {
      const t = tokenize(`${a.title} ${a.description || ""}`);
      let overlap = 0;
      primaryTokens.forEach((tok) => {
        if (t.has(tok)) overlap++;
      });
      return { article: a, overlap };
    })
    .filter((item) => item.overlap >= 2)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 2)
    .map((item) => item.article);

  return [primary, ...scored];
}

function decodeEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

export function photoHintFromUrl(imageUrl?: string): string {
  if (!imageUrl) return "";
  try {
    const parsed = new URL(imageUrl);
    const filename = parsed.pathname.split("/").pop() || "";
    const base = filename.replace(/\.[a-z0-9]+$/i, "");
    const cleaned = decodeURIComponent(base)
      .replace(/[-_]+/g, " ")
      .replace(/\b\d{4,}\b/g, " ")
      .replace(/\b[a-f0-9]{12,}\b/gi, " ")
      .replace(/\b(whatsapp|image|img|dsc|pxl|photo|foto|thumb|thumbnail|resized|large|medium|small|cropped|scaled|copy|default|auto|compress|jpeg|jpg|png|webp|itok)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const meaningfulWords = cleaned.split(" ").filter((w) => w.length >= 3 && /[a-z]/i.test(w));
    return meaningfulWords.length >= 2 ? meaningfulWords.slice(0, 12).join(" ") : "";
  } catch {
    return "";
  }
}

export class OutdatedSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutdatedSourceError";
  }
}

const MAX_SOURCE_AGE_HOURS = 72;

const PT_MONTHS: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

function getSaoPauloToday(now: Date = new Date()): {
  iso: string;
  formatted: string;
  year: number;
  month: number;
  day: number;
  utcMs: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value || now.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === "month")?.value || now.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === "day")?.value || now.getUTCDate());
  const formatted = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(now);
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { iso, formatted, year, month, day, utcMs: Date.UTC(year, month - 1, day) };
}

function parseReliableDateMs(raw?: string | null): number | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return null;
  // Sanity bounds: reject dates before 2000 or more than 24h in the future
  if (ms < Date.UTC(2000, 0, 1) || ms > Date.now() + 24 * 60 * 60 * 1000) return null;
  return ms;
}

function detectExpiredEventOrPastSeason(
  headlineAndLead: string,
  fullText: string,
  today = getSaoPauloToday()
): string | null {
  const normHead = headlineAndLead
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const normFull = fullText
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  // 1. Headline/lead framing a past year as a current event or season (e.g. "primeira semana de 2025", "programação para 2025")
  const pastYearEventRe =
    /\b(primeira\s+semana|programacao|agenda|cartela|temporada|estreia|chega|renovam?|mostra|exposicao|festival|show|turne|carnaval|reveillon|edicao|em\s+cartaz)[^.!?\n]{0,80}\b(202[0-5])\b/i;
  const pastYearMatch = normHead.match(pastYearEventRe);
  if (pastYearMatch) {
    const yr = Number(pastYearMatch[2]);
    if (yr < today.year) {
      return `Título/lead anuncia evento ou temporada do ano passado (${yr}) como atual.`;
    }
  }

  // Also check explicit "programação para 2025" / "temporada de 2025" in opening text
  const openingPastRe =
    /\b(programacao|cartela|agenda|temporada|calendario)\s+(?:de|para)\s+(202[0-5])\b/i;
  const openingMatch = normFull.slice(0, 1200).match(openingPastRe);
  if (openingMatch) {
    const yr = Number(openingMatch[2]);
    if (yr < today.year) {
      return `Texto divulga programação/temporada de ${yr} como atual (hoje é ${today.formatted}).`;
    }
  }

  // 2. Explicit deadline/exhibition end date ("até 3 de agosto", "até 7 de março") already passed
  const untilRe =
    /\bate\s+(?:o\s+dia\s+)?(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?:\s+de\s+(20\d{2}))?/gi;
  let m: RegExpExecArray | null;
  while ((m = untilRe.exec(normFull)) !== null) {
    const day = Number(m[1]);
    const month = PT_MONTHS[m[2]];
    if (!month || day < 1 || day > 31) continue;

    // Explicit past year ("até 3 de agosto de 2025")
    if (m[3]) {
      const explicitYear = Number(m[3]);
      const targetMs = Date.UTC(explicitYear, month - 1, day);
      if (targetMs < today.utcMs - 24 * 60 * 60 * 1000) {
        return `Prazo/evento encerrado ("até ${day} de ${m[2]} de ${explicitYear}").`;
      }
      continue;
    }

    // No explicit year: if the date in the current year has already passed by > 2 days
    // and we're talking about an exhibition/show/season, check if a future month wraps cleanly
    // (only flag clearly past months when NOT inside a late-year preview of Jan/Feb next year)
    const isCurrentYearPast = Date.UTC(today.year, month - 1, day) < today.utcMs - 2 * 24 * 60 * 60 * 1000;
    const isLikelyNextYearRollover = today.month >= 11 && month <= 3;
    if (isCurrentYearPast && !isLikelyNextYearRollover) {
      return `Evento/prazo já encerrado ("até ${day} de ${m[2]}" — hoje é ${today.formatted}).`;
    }
  }

  return null;
}

export async function extractArticleDetails(
  url: string
): Promise<{ text: string; photoHint: string; publishedAt: string | null }> {
  try {
    const res = await axios.get(url, {
      timeout: 8000,
      responseType: "text",
      maxContentLength: 2_000_000,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    const html = typeof res.data === "string" ? res.data : "";
    if (!html) return { text: "", photoHint: "", publishedAt: null };

    // Extract original publication date from HTML metadata (article:published_time / JSON-LD datePublished / <time>)
    let publishedAt: string | null = null;
    const dateCandidates: Array<string | undefined> = [
      html.match(/<meta[^>]+property=["'](?:article|og:article):published_time["'][^>]+content=["']([^"']+)["']/i)?.[1],
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["'](?:article|og:article):published_time["']/i)?.[1],
      html.match(/"datePublished"\s*:\s*"([^"]+)"/i)?.[1],
      html.match(/<time[^>]+datetime=["']([^"']+)["']/i)?.[1],
    ];
    for (const candidate of dateCandidates) {
      const ms = parseReliableDateMs(candidate);
      if (ms !== null) {
        publishedAt = new Date(ms).toISOString();
        break;
      }
    }

    const hints: string[] = [];
    const ogAlt =
      html.match(/<meta[^>]+property=["']og:image:alt["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image:alt["']/i) ||
      html.match(/<meta[^>]+name=["']twitter:image:alt["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image:alt["']/i);
    if (ogAlt?.[1]) {
      const val = decodeEntities(ogAlt[1]).replace(/\s+/g, " ").trim();
      if (val.length >= 10 && val.length <= 220) hints.push(val);
    }

    const cleaned = html
      .replace(/<(script|style|noscript|nav|header|footer|aside|svg|form)[\s\S]*?<\/\1>/gi, " ");

    const figcap = cleaned.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
    if (figcap?.[1]) {
      const val = decodeEntities(figcap[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (val.length >= 10 && val.length <= 220 && !hints.includes(val)) hints.push(val);
    }

    if (hints.length === 0) {
      const articleScope = cleaned.match(/<article[\s\S]*?<\/article>/i)?.[0] || cleaned;
      const imgMatches = articleScope.matchAll(/<img[^>]+alt=["']([^"']+)["'][^>]*>/gi);
      for (const m of imgMatches) {
        const val = decodeEntities(m[1]).replace(/\s+/g, " ").trim();
        if (val.length >= 15 && val.length <= 180 && !/logo|avatar|icon|publicidade|banner|menu/i.test(val)) {
          hints.push(val);
          break;
        }
      }
    }

    const paragraphs: string[] = [];
    const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
    let match: RegExpExecArray | null;
    while ((match = pRegex.exec(cleaned)) !== null) {
      const text = decodeEntities(match[1].replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
      if (text.length >= 45 && !/clique aqui|todos os direitos reservados|cookies|política de privacidade|siga o canal/i.test(text)) {
        paragraphs.push(text);
      }
      if (paragraphs.join("\n").length > 2500) break;
    }

    return {
      text: paragraphs.join("\n").slice(0, 2500),
      photoHint: hints.slice(0, 2).join(" | ").slice(0, 280),
      publishedAt,
    };
  } catch {
    return { text: "", photoHint: "", publishedAt: null };
  }
}

export const NEUTRAL_BRAND_IMAGE_URL = "https://olacarioca.com.br/og-default.png";

export async function selectContextualImageWithAI(input: {
  title: string;
  description: string;
  category: string;
  tags?: string[];
  originalPhotoHint?: string;
  people?: string[];
  imageSearchQueries?: string[];
  visualSubject?: string;
  usedImageUrls?: string[];
  provider?: AIProvider;
}): Promise<{ imageUrl: string | null; provider?: string; matchedDescription?: string; queriesUsed: string[] }> {
  const usedSet = new Set(input.usedImageUrls || []);
  let people = input.people;
  let aiProvider: "anthropic" | "gemini" | "groq" | null = null;
  try {
    aiProvider = resolveProvider(input.provider || "auto");
  } catch {
    aiProvider = null;
  }

  let visualSubject = (input.visualSubject || "").trim();
  let queries = (input.imageSearchQueries || []).map((q) => q.trim()).filter((q) => q.length >= 2).slice(0, 3);

  // Step A: Generate 3 concrete visual English queries when not provided
  if ((!queries.length || !Array.isArray(people)) && aiProvider) {
    try {
      const queryPrompt = `Você é o **Editor de Fotografia** de um jornal brasileiro (Olá Carioca).
Defina o que a foto de capa deve mostrar (diferente da foto original, mas 100% no mesmo contexto visual) e crie 3 buscas em INGLÊS curtas e concretas para bancos de imagem (Pexels / Pixabay).

## Matéria:
Categoria: ${input.category}
Título: ${input.title}
Lead: ${input.description}
${input.originalPhotoHint ? `Pista visual da foto original: ${input.originalPhotoHint}` : ""}

${mediaBrief}
## Regras para as buscas:
1. Cada busca deve ter 2 a 4 palavras em INGLÊS descrevendo uma CENA REAL fotografável (nunca nomes de pessoas famosas, marcas protegidas ou franquias de games/filmes que não existem em banco grátis).
   Exemplos:
   - Kart cross / rali -> "kart racing dirt track", "rally car dirt road", "motorsport helmet cockpit"
   - Estrela de Belém / cometa -> "bright comet night sky", "starry night sky desert", "telescope night stars"
   - Trailer de filme de fantasia/jogo -> "movie theater cinema screen", "video game controller dark", "medieval sword forest"
   - Trânsito/show em Copacabana -> "Copacabana beach Rio de Janeiro", "Rio de Janeiro traffic night", "crowd outdoor concert beach"
   - Homicídio/polícia -> "police car flashing lights night", "crime scene tape police", "police patrol street"
2. Prefira cenas concretas que representem o ASSUNTO PRINCIPAL do título.

## Responda APENAS com JSON válido:
{
  "people": [],
  "visualSubject": "Descrição curta em PT-BR do que a foto deve mostrar",
  "imageSearchQueries": ["query 1", "query 2", "query 3"]
}`;
      const raw = await callFastLLM(
        queryPrompt,
        aiProvider,
        "Você é um editor de fotojornalismo objetivo. Sempre responde apenas JSON válido."
      );
      const parsed = parseJsonFromLLM<{ people?: string[]; visualSubject?: string; imageSearchQueries?: string[] }>(raw);
      people = parsed.people ?? people;
      if (parsed.visualSubject) visualSubject = parsed.visualSubject.trim();
      if (Array.isArray(parsed.imageSearchQueries)) {
        queries = parsed.imageSearchQueries
          .map((q) => String(q || "").trim())
          .filter((q) => q.length >= 2)
          .slice(0, 3);
      }
    } catch (err: any) {
      console.warn(`⚠️  [PhotoDirector] Falha ao gerar queries:`, err?.message || err);
    }
  }

  // Step B: Search Pexels + Pixabay candidates with descriptions (alt / tags)
  const plan = mediaPlan(input, people, queries);
  queries = plan.queries;
  const topic = input.title + " " + input.description;
  const candidates = (await searchStockCandidates(queries, usedSet, 30, plan.rank))
    .filter(c => compatibleClip(topic, c.description));

  // Step C: Let the AI Photo Editor pick the single best-matching candidate
  if (candidates.length > 0) {
    const described = candidates.filter((c) => c.description.trim().length >= 3);
    const pool = described.sort((a, b) => plan.rank(b.description) - plan.rank(a.description));

    let rankedIndices: number[] = [];
    if (aiProvider) {
      try {
        const listText = pool
          .map((c, idx) => `${idx + 1}. [${c.provider}] ${c.description || "(sem descrição)"}`)
          .join("\n");

        const pickPrompt = `Escolha a MELHOR foto de capa para a notícia abaixo. Rejeite fotos genéricas, retratos desconexos ou esportes/lugares errados.

## Notícia:
Título: ${input.title}
Lead: ${input.description}
${visualSubject ? `Cena ideal: ${visualSubject}` : ""}
${input.originalPhotoHint ? `Pista da foto original: ${input.originalPhotoHint}` : ""}

${mediaSelection}
## Candidatas disponíveis:
${listText}

## Responda APENAS com JSON válido:
{
  "selectedIndex": 1,
  "backupIndex": 2,
  "reason": "Justificativa curta em PT-BR"
}`;
        const pickRaw = await callFastLLM(
          pickPrompt,
          aiProvider,
          "Você é um editor de fotografia rigoroso de jornal. Escolha sempre a foto mais fiel ao contexto visual da notícia. Responda apenas JSON válido."
        );
        const picked = parseJsonFromLLM<{ selectedIndex?: number; backupIndex?: number; reason?: string }>(pickRaw);
        const sIdx = Number(picked.selectedIndex);
        const bIdx = Number(picked.backupIndex);
        if (Number.isInteger(sIdx) && sIdx >= 1 && sIdx <= pool.length) {
          rankedIndices.push(sIdx - 1);
        }
        if (rankedIndices.length && Number.isInteger(bIdx) && bIdx >= 1 && bIdx <= pool.length && !rankedIndices.includes(bIdx - 1)) {
          rankedIndices.push(bIdx - 1);
        }
        if (picked.reason) {
          console.log(`🎬 [PhotoDirector] Escolha #${sIdx}: ${picked.reason}`);
        }
      } catch (err: any) {
        console.warn(`⚠️  [PhotoDirector] Falha ao escolher candidata:`, err?.message || err);
      }
    }

    rankedIndices.sort((a, b) => plan.rank(pool[b].description) - plan.rank(pool[a].description));

    // Add remaining compatible pool indices after AI picks so vision can find the best match
    const orderedIndices = [
      ...rankedIndices,
      ...pool.map((_, i) => i).filter((i) => !rankedIndices.includes(i)),
    ];

    for (const idx of orderedIndices.slice(0, 6)) {
      const candidate = pool[idx];
      if (/pixabay\.com\/get\//i.test(candidate.url)) continue;
      try {
        const head = await axios.head(candidate.url, {
          timeout: 5000,
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
        });
        const ct = String(head.headers?.["content-type"] || "").toLowerCase();
        if (head.status !== 200 || !ct.startsWith("image/") || ct.includes("svg")) continue;
        const vision = await verifyMediaWithVision(candidate.url, input, "photo");
        if (!vision.approved) {
          console.log(`🚫 [PhotoVision] Reprovada "${input.title.slice(0, 40)}" (nota ${vision.score}/10: ${vision.reason})`);
          continue;
        }
        console.log(`✅ [PhotoVision] Aprovada "${input.title.slice(0, 40)}" (nota ${vision.score}/10, ${vision.provider})`);
        return {
          imageUrl: candidate.url,
          provider: candidate.provider,
          matchedDescription: candidate.description,
          queriesUsed: queries,
        };
      } catch {
        // Try next candidate
      }
    }
  }

  // Subject-based (NOT generic category skyline / Rio postcard) safe fallback queries
  function resolveSubjectFallbackQueries(topicText: string): string[] {
    const t = topicText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (/\b(transito|cet[- ]rio|interdic|faixas? reversive|br[- ]?101|rodovia|avenida|estrada|corrida)\b/.test(t)) {
      return ["highway traffic asphalt", "urban road cars"];
    }
    if (/\b(energia|luz|apagao|eletric|blackout)\b/.test(t)) {
      return ["power lines electricity", "electrical substation"];
    }
    if (/\b(lixo|limpeza|entulho|coleta|gari|residuo)\b/.test(t)) {
      return ["garbage truck street", "waste recycling bins"];
    }
    if (/\b(policia|apreend|fuzil|granada|cocaina|droga|preso|detido|prisao|prf|seop|homicidio|crime|balead)\b/.test(t)) {
      return ["police siren lights night", "handcuffs dark metal"];
    }
    if (/\b(hemodialise|hospital|clinica|saude|vacina|medico)\b/.test(t)) {
      return ["medical equipment hospital", "empty hospital corridor"];
    }
    if (/\b(hidratacao|calor|agua|suco|melancia|gengibre)\b/.test(t)) {
      return ["glass cold water ice", "watermelon juice glass"];
    }
    if (/\b(filme|cinema|serie|hbo|streaming|trailer|thriller)\b/.test(t)) {
      return ["movie theater seats dark", "cinema film projector"];
    }
    if (/\b(basquete|nbb|nba|\d{2,3}\s*(?:a|x)\s*\d{2,3})\b/.test(t)) {
      return ["basketball hoop indoor", "basketball court"];
    }
    if (/\b(futebol|brasileirao|libertadores|maracana|copa feminina|estadio)\b/.test(t)) {
      return ["empty soccer stadium pitch", "soccer ball grass"];
    }
    if (/\b(universidade|mestrado|vestibular|doutorado|escola)\b/.test(t)) {
      return ["university library books", "university classroom"];
    }
    if (/\b(demolicao|casarao|obra|licitacao|auditorio|arquitetura)\b/.test(t)) {
      return ["building demolition excavator", "modern concrete architecture"];
    }
    if (/\b(elefante[- ]marinho|foca|leao[- ]marinho)\b/.test(t)) {
      return ["elephant seal beach", "seal ocean shore"];
    }
    if (/\b(carnaval|sapucai|desfile|samba)\b/.test(t)) {
      return ["brazil carnival parade colorful", "carnival feathers drums"];
    }
    if (/\b(reveillon|ano[- ]novo|fogos)\b/.test(t)) {
      return ["fireworks night sky", "new year fireworks celebration"];
    }
    if (/\b(trump|cuba|havana|israel|hezbollah|guerra|ataque|ucrania|russia|congresso|diplomacia)\b/.test(t)) {
      return ["world globe dark map", "diplomatic flags building"];
    }
    return ["newspaper journalism desk", "notebook pen desk"];
  }

  const humanTokenRe = /\b(man|men|woman|women|person|people|boy|girl|child|children|kid|kids|portrait|face|faces|crowd|player|athlete|fan|singer|artist|speaker|politician|president|actor|model|homem|mulher|pessoa|retrato)\b/i;

  const fallbackQueries = resolveSubjectFallbackQueries(topic);
  const safePool = await searchStockCandidates(fallbackQueries, usedSet, 12);
  const safeNoHuman = safePool.filter(
    (c) =>
      !/pixabay\.com\/get\//i.test(c.url) &&
      compatibleClip(topic, c.description) &&
      !humanTokenRe.test(c.description || "")
  );
  for (const candidate of safeNoHuman.slice(0, 6)) {
    try {
      const head = await axios.head(candidate.url, {
        timeout: 5000,
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
      });
      const ct = String(head.headers?.["content-type"] || "").toLowerCase();
      if (head.status !== 200 || !ct.startsWith("image/") || ct.includes("svg")) continue;
      const vision = await verifyMediaWithVision(candidate.url, input, "photo");
      if (!vision.approved) continue;
      return {
        imageUrl: candidate.url,
        provider: candidate.provider,
        matchedDescription: candidate.description,
        queriesUsed: [...queries, ...fallbackQueries],
      };
    } catch {
      // Try next safe scenic candidate
    }
  }

  return { imageUrl: null, provider: "fallback", queriesUsed: [...queries, ...fallbackQueries] };
}

function countWords(html: string): number {
  const plain = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!plain) return 0;
  return plain.split(" ").length;
}

function parseJsonFromLLM<T>(text: string): T {
  const match =
    text.match(/```json\s*([\s\S]*?)\s*```/i) ||
    text.match(/```\s*([\s\S]*?)\s*```/) ||
    text.match(/(\{[\s\S]*\})/);

  if (!match) {
    throw new Error("Resposta da IA não contém JSON válido");
  }

  let jsonStr = (match[1] || match[0]).trim();
  jsonStr = jsonStr.replace(/("(?:[^"\\]|\\.)*")/g, (m) =>
    m.replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")
  );

  try {
    return JSON.parse(jsonStr) as T;
  } catch {
    const lastBrace = jsonStr.lastIndexOf("}");
    return JSON.parse(jsonStr.slice(0, lastBrace + 1)) as T;
  }
}

const ANTI_CLICHE_LIST = [
  "vale ressaltar",
  "em suma",
  "no cenário atual",
  "cidade maravilhosa",
  "promete agitar",
  "fique por dentro",
  "é importante destacar",
  "mergulhe",
  "imperdível",
  "diante desse cenário",
  "não é segredo",
  "mais do que nunca",
  "confira todos os detalhes",
  "um marco",
].join(", ");

const categoryPrompts: Record<string, string> = {
  cultura: "cultura carioca, arte, museus, música, literatura e expressões culturais do Rio de Janeiro",
  esportes: "esportes com foco em futebol carioca (Flamengo, Fluminense, Vasco, Botafogo), escalações, tabela, onde assistir e impacto para o torcedor do Rio",
  shows: "shows, festivais, eventos gratuitos, espetáculos, cinema e agenda cultural de destaque no Rio de Janeiro",
  gastronomia: "gastronomia, restaurantes, bares, estreias e experiências gastronômicas cariocas com informações práticas",
  internacional: "notícias internacionais explicando de forma direta o impacto prático para o público brasileiro e carioca",
  "vida-noturna": "vida noturna, bares, blocos, festas e programação noturna nos bairros do Rio de Janeiro",
  geral: "notícias quentes do Rio de Janeiro: cotidiano, clima, alertas, benefícios sociais estaduais/municipais, economia local e temas de alto interesse do carioca",
  cidade: "serviços e rotina da cidade do Rio de Janeiro: trânsito e CET-Rio, metrô, BRT, ônibus, obras, saúde pública, escolas, benefícios municipais/estaduais e bairros afetados",
};

const SYSTEM_JOURNALIST = `Você integra a Redação do Olá Carioca, um portal de linha editorial de direita. Escreva em português brasileiro, com clareza e precisão. Aplique a mesma linha ao redigir, titular e revisar.

Em pautas de interesse público, escolha o ângulo mais relevante sustentado pelas fontes. Dê atenção à liberdade individual, à livre iniciativa, à responsabilidade fiscal, à segurança pública e aos limites do poder estatal. Ao cobrir uma medida de governo, apure quanto custa, quem paga, como afeta moradores e empreendedores e quais resultados podem ser verificados. Em assuntos internacionais, examine também as liberdades civis e a atuação dos governos envolvidos quando houver evidências.

Em reportagens, abra pelo fato principal. Diferencie fatos verificados, alegações e avaliações. Atribua declarações e preserve o contexto, inclusive evidências relevantes que contrariem a linha do portal. Aplique o mesmo rigor a todos os governos e partidos. Nunca invente números, nomes, datas, declarações ou consequências. Evite slogans, rótulos partidários e comentários políticos sem relação com a pauta.

Somente em textos expressamente solicitados ou identificados como editorial ou opinião, defenda uma tese de direita com argumentos baseados nos fatos disponíveis. Identifique esse gênero no início do texto e mantenha as opiniões distintas das informações apuradas.

Responda apenas com JSON válido.`;

export async function generateArticle(options: GenerateOptions): Promise<GeneratedArticle> {
  const {
    category,
    sourceArticles,
    tone = "jornalistico",
    focus,
    usedImageUrls = [],
    provider: requestedProvider = "auto",
    primaryArticleId,
  } = options;

  if (sourceArticles.length === 0) {
    throw new Error("Nenhum artigo fonte fornecido para geração");
  }

  let provider = resolveProvider(requestedProvider);
  const focusedSources = selectFocusedSources(sourceArticles, primaryArticleId, focus);

  // Enrich sources with real article body text + original publication date + visual clues
  const enrichedDetails = await Promise.all(
    focusedSources.map((a) =>
      a.url?.startsWith("http")
        ? extractArticleDetails(a.url)
        : Promise.resolve({ text: "", photoHint: "", publishedAt: null })
    )
  );

  // Verify original publication date & freshness BEFORE invoking AI Writer
  const today = getSaoPauloToday();
  const primarySource = focusedSources[0];
  const rssDateMs = parseReliableDateMs(primarySource?.publishedAt);
  const htmlDateMs = parseReliableDateMs(enrichedDetails[0]?.publishedAt);

  if (rssDateMs === null && htmlDateMs === null) {
    throw new OutdatedSourceError(
      `Fonte principal sem data confiável: "${primarySource?.title?.slice(0, 60) || ""}"`
    );
  }

  // If both dates exist, trust the OLDER one (catches republished old articles whose RSS pubDate was bumped to today)
  const effectiveMs =
    rssDateMs !== null && htmlDateMs !== null
      ? Math.min(rssDateMs, htmlDateMs)
      : (htmlDateMs ?? rssDateMs!);
  const ageHours = (Date.now() - effectiveMs) / (60 * 60 * 1000);
  if (ageHours > MAX_SOURCE_AGE_HOURS) {
    throw new OutdatedSourceError(
      `Fonte antiga (${Math.round(ageHours)}h, data ${new Date(effectiveMs).toISOString().slice(0, 10)}): "${primarySource?.title?.slice(0, 60) || ""}"`
    );
  }

  // Deterministic check on the primary source text to catch recycled articles with spoofed 2026 dates (e.g. Veja Rio)
  const sourceExpiredReason = detectExpiredEventOrPastSeason(
    `${primarySource?.title || ""} ${primarySource?.description || ""}`,
    `${primarySource?.title || ""} ${primarySource?.description || ""} ${enrichedDetails[0]?.text || ""}`,
    today
  );
  if (sourceExpiredReason) {
    throw new OutdatedSourceError(sourceExpiredReason);
  }

  const primaryPhotoHint = [
    enrichedDetails[0]?.photoHint || "",
    photoHintFromUrl(focusedSources[0]?.imageUrl),
  ]
    .filter(Boolean)
    .join(" | ")
    .slice(0, 320);

  const sourceSummary = focusedSources
    .map((a, i) => {
      const body = enrichedDetails[i]?.text || a.content || "";
      const srcDate = enrichedDetails[i]?.publishedAt || a.publishedAt || "(sem data)";
      return [
        `[Fonte ${i + 1}] ${a.source}`,
        `Data da fonte: ${srcDate}`,
        `Título: ${a.title}`,
        `Resumo: ${a.description || ""}`,
        body ? `Fatos extraídos:\n${body}` : "",
        a.url ? `URL: ${a.url}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n---\n\n");

  const categoryContext = categoryPrompts[category] || categoryPrompts.geral;
  const toneDesc = {
    jornalistico: "jornalístico seco, objetivo, preciso e claro",
    descontraido: "leve e próximo do leitor carioca, sem gírias forçadas e sem perder credibilidade",
    analitico: "analítico e contextualizado, destacando causas e efeitos concretos",
  }[tone];

  const focusInstruction = focus?.trim() ? `\nFoco solicitado pelo editor: **${focus.trim()}**.` : "";

  // ── ETAPA 1: REDATOR (rascunho estritamente factual) ────────────────────────
  const writerPrompt = `Você é o **Redator** do Olá Carioca (olacarioca.com.br).

## Data atual (horário de Brasília): **${today.formatted}** (${today.iso})

## Categoria: ${category.toUpperCase()} (${categoryContext})
Tom: ${toneDesc}.${focusInstruction}

## Fontes da pauta única (use SOMENTE estes fatos):
${sourceSummary}

## Regras inegociáveis:
1. Foque em UMA história central — não misture assuntos desconexos.
2. ZERO invenção: não crie datas, horários, ruas, números ou declarações ausentes nas fontes.
3. Escreva 100% com suas palavras, sem copiar frases das fontes.
4. VALIDADE TEMPORAL: hoje é **${today.formatted}**. Se a fonte divulgar um evento já encerrado, prazo expirado ou programação de um ano anterior (ex.: 2025), ou não tiver data confiável, NÃO trate como novidade atual — sinalize em "isOutdatedOrExpired": true.
5. Tamanho proporcional aos fatos: entre 380 e 680 palavras densas (nunca encha linguiça).
6. Estrutura mobile: parágrafos curtos (2 a 3 linhas cada), 3 subtítulos <h2> escaneáveis e fechamento prático <h2>O que muda para o carioca</h2> (ou <h2>Serviço</h2>) se houver dados práticos. Quando fizer sentido e for 100% sustentado pelas fontes, inclua ao final <h2>Perguntas frequentes</h2> com 2 pares curtos de <h3>Pergunta direta?</h3><p>Resposta objetiva em 1 a 2 frases.</p> (sem inventar fatos).
7. Cite naturalmente o veículo ou órgão oficial de origem no texto.
8. Formatação editorial limpa: NÃO repita o texto de "description" (lead) no primeiro parágrafo (ele já aparece como linha fina acima da foto). Destaque 1 a 2 dados, datas ou locais-chave por seção com <strong> (nunca frases inteiras). Use <ul><li> ao enumerar 3 ou mais itens concretos (horários, serviço, cardápio, roteiro). Use <blockquote><p>...</p></blockquote> apenas para falas diretas reais presentes nas fontes (nunca invente citações).
9. PROIBIDO usar clichês de IA: ${ANTI_CLICHE_LIST}.

## Responda APENAS com JSON válido:
{
  "isOutdatedOrExpired": false,
  "outdatedReason": "",
  "title": "Título factual entre 60 e 80 caracteres",
  "description": "Lead direto em até 160 caracteres",
  "content": "HTML semântico (<p>, <h2>, <h3>, <strong>, <ul><li>, <blockquote>). Sem <h1>.",
  "tags": ["tag1", "tag2", "tag3", "tag4"],
  "sources": ["Nome da fonte 1"]
}`;

  const draftRaw = await callLLM(writerPrompt, provider, SYSTEM_JOURNALIST, () => { provider = "gemini"; });
  const draft = parseJsonFromLLM<{
    isOutdatedOrExpired?: boolean;
    outdatedReason?: string;
    title: string;
    description: string;
    content: string;
    tags?: string[];
    sources?: string[];
  }>(draftRaw);

  if (draft.isOutdatedOrExpired === true) {
    throw new OutdatedSourceError(
      draft.outdatedReason?.trim() || "Redator identificou fonte antiga ou evento já encerrado."
    );
  }

  if (!draft.title || !draft.description || !draft.content) {
    throw new Error("Rascunho inicial da IA incompleto.");
  }

  // ── ETAPA 2: EDITOR CHEFE (revisão factual, corte de clichês, 3 títulos, nota) ─
  const editorPrompt = `Você é o **Editor Chefe** do Olá Carioca. Revise rigorosamente o rascunho abaixo confrontando-o com os fatos das fontes.

## Data atual (horário de Brasília): **${today.formatted}** (${today.iso})

## Fontes originais:
${sourceSummary}

## Rascunho do Redator:
Título: ${draft.title}
Lead: ${draft.description}
${primaryPhotoHint ? `Foto original da fonte (pista visual): ${primaryPhotoHint}` : ""}
Corpo HTML:
${draft.content}

## Checklist do Editor Chefe:
1. CHECAGEM DE DATA (OBRIGATÓRIA): hoje é **${today.formatted}**. Se a matéria divulgar evento/exposição/temporada já encerrado, prazo expirado (ex.: "até 3 de agosto", "primeira semana de 2025"), conteúdo reciclado de anos anteriores ou sem data confiável, marque "isOutdatedOrExpired": true e explique em "outdatedReason". (Contexto histórico legítimo sobre uma notícia NOVA — ex.: "fundado em 2020" — NÃO torna a notícia antiga.)
2. Remova QUALQUER frase vazia, repetição ou clichê de IA (${ANTI_CLICHE_LIST}).
3. Remova ou corrija qualquer dado não sustentado pelas fontes.
4. Quebre parágrafos longos em blocos curtos (2–3 linhas) adequados para celular e anúncios in-article. Garanta que o 1º <p> NÃO repita o lead ("description"), mantenha <strong> pontual em números/datas/locais, <ul><li> em listas de 3+ itens e <blockquote><p>...</p></blockquote> somente para citações reais das fontes.
5. Gere exatamente 3 opções de título fortes para Google Discover (60–80 caracteres, factuais, que gerem curiosidade real sem clickbait enganoso e sem CAIXA ALTA). Escolha a melhor em "title".
6. Dê uma nota honesta "qualityScore" de 0 a 10 (use < 7.5 se faltarem fatos concretos ou o texto estiver raso).
7. Liste de 2 a 4 observações curtas em "reviewNotes".
${mediaBrief}
8. Sugira "visualSubject" (o que a foto de capa deve mostrar em PT-BR) e exatamente 3 buscas concretas em INGLÊS ("imageSearchQueries", 2–4 palavras cada, cenas reais fotografáveis para Pexels/Pixabay — sem nomes de pessoas famosas ou marcas protegidas).

## Responda APENAS com JSON válido:
{
  "isOutdatedOrExpired": false,
  "outdatedReason": "",
  "title": "Melhor título escolhido",
  "titleOptions": ["Opção 1", "Opção 2", "Opção 3"],
  "description": "Lead final direto (máx 160 caracteres)",
  "content": "HTML final revisado (<p>, <h2>, <h3>, <strong>, <ul><li>, <blockquote>)",
  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5"],
  "qualityScore": 8.4,
  "reviewNotes": ["Observação 1", "Observação 2"],
  "people": [],
  "visualSubject": "Cena visual ideal para a capa",
  "imageSearchQueries": ["query 1", "query 2", "query 3"]
}`;

  let finalData: {
    isOutdatedOrExpired?: boolean;
    outdatedReason?: string;
    title: string;
    titleOptions: string[];
    description: string;
    content: string;
    tags: string[];
    qualityScore: number;
    reviewNotes: string[];
    people?: string[];
    visualSubject?: string;
    imageSearchQueries?: string[];
  };

  try {
    const editedRaw = await callLLM(editorPrompt, provider, SYSTEM_JOURNALIST, () => { provider = "gemini"; });
    const edited = parseJsonFromLLM<typeof finalData>(editedRaw);
    if (edited.isOutdatedOrExpired === true) {
      throw new OutdatedSourceError(
        edited.outdatedReason?.trim() || "Editor Chefe recusou matéria antiga ou evento encerrado."
      );
    }
    const optionsList = Array.isArray(edited.titleOptions) && edited.titleOptions.length > 0
      ? edited.titleOptions.slice(0, 3)
      : [edited.title || draft.title];
    finalData = {
      title: edited.title || optionsList[0] || draft.title,
      titleOptions: optionsList,
      description: (edited.description || draft.description).slice(0, 180),
      content: edited.content || draft.content,
      tags: Array.isArray(edited.tags) && edited.tags.length > 0
        ? edited.tags.slice(0, 6)
        : (Array.isArray(draft.tags) ? draft.tags.slice(0, 6) : []),
      qualityScore: typeof edited.qualityScore === "number"
        ? Math.max(0, Math.min(10, Number(edited.qualityScore.toFixed(1))))
        : 7.5,
      reviewNotes: Array.isArray(edited.reviewNotes) ? edited.reviewNotes.slice(0, 5) : [],
      people: edited.people,
      visualSubject: edited.visualSubject,
      imageSearchQueries: Array.isArray(edited.imageSearchQueries)
        ? edited.imageSearchQueries.map((q) => String(q || "").trim()).filter(Boolean).slice(0, 3)
        : undefined,
    };
  } catch (err) {
    if (err instanceof OutdatedSourceError) throw err;
    finalData = {
      title: draft.title,
      titleOptions: [draft.title],
      description: draft.description,
      content: draft.content,
      tags: Array.isArray(draft.tags) ? draft.tags.slice(0, 6) : [],
      qualityScore: 7.0,
      reviewNotes: ["Revisão automática simplificada (Editor Chefe retornou formato inesperado). Revise manualmente antes de publicar."],
    };
  }

  // Final deterministic guard against expired events / past-year seasons in the generated output
  const finalExpiredReason = detectExpiredEventOrPastSeason(
    `${finalData.title} ${finalData.description}`,
    `${finalData.title} ${finalData.description} ${finalData.content.replace(/<[^>]+>/g, " ")}`,
    today
  );
  if (finalExpiredReason) {
    throw new OutdatedSourceError(finalExpiredReason);
  }

  // Always fetch a DISTINCT, licensed, vision-verified cover photo in priority order:
  //   1. Agência Brasil ("Nome/Agência Brasil")
  //   2. Wikimedia Commons (PD, CC0, CC BY, CC BY-SA)
  //   3. Pexels (with photographer credit — never pixabay.com/get/*)
  //   4. Neutral Olá Carioca brand card (never blocks publishing)
  const usedSet = new Set(usedImageUrls);
  for (const s of focusedSources) {
    if (s.imageUrl) usedSet.add(s.imageUrl);
  }
  const photoPick = await selectLicensedPhotoWithAI({
    title: finalData.title,
    description: finalData.description,
    category,
    enQueries: finalData.imageSearchQueries,
    usedImageUrls: Array.from(usedSet),
  });
  const imageUrl = photoPick.imageUrl || NEUTRAL_BRAND_IMAGE_URL;
  const photoCredit = photoPick.credit || undefined;

  return {
    title: finalData.title,
    titleOptions: finalData.titleOptions,
    description: finalData.description,
    content: finalData.content,
    category,
    tags: finalData.tags,
    sources: focusedSources.map((a) => a.source).filter((v, i, arr) => arr.indexOf(v) === i),
    sourceUrls: focusedSources.map((a) => a.url).filter((u): u is string => Boolean(u)),
    imageUrl,
    photoCredit,
    qualityScore: finalData.qualityScore,
    reviewNotes: finalData.reviewNotes,
    wordCount: countWords(finalData.content),
    providerUsed: provider,
  };
}

export async function reviewArticleWithAI(input: {
  title: string;
  description: string;
  content: string;
  category: string;
  provider?: AIProvider;
}): Promise<ReviewResult> {
  let provider = resolveProvider(input.provider || "auto");
  const today = getSaoPauloToday();

  const prompt = `Você é o **Editor Chefe** do Olá Carioca (${input.category.toUpperCase()}). Revise a matéria abaixo mantendo todos os fatos originais.

## Data atual (horário de Brasília): **${today.formatted}** (${today.iso})

## Matéria atual:
Título: ${input.title}
Lead: ${input.description}
Corpo HTML:
${input.content}

## Tarefa:
1. Melhore clareza, fluidez e ritmo para leitura no celular (parágrafos curtos de 2–3 linhas, subtítulos <h2>).
2. Elimine clichês de IA e repetições (${ANTI_CLICHE_LIST}).
3. Não invente nenhum fato novo.
4. Sugira 3 opções de título ideais para Google Discover (60–80 caracteres, factuais, sem clickbait).
5. Avalie com nota "qualityScore" de 0 a 10 e liste 2–4 "reviewNotes" objetivos.

## Responda APENAS com JSON válido:
{
  "title": "Melhor título revisado",
  "titleOptions": ["Opção 1", "Opção 2", "Opção 3"],
  "description": "Lead final (máx 160 caracteres)",
  "content": "HTML final revisado",
  "tags": ["tag1", "tag2", "tag3", "tag4"],
  "qualityScore": 8.5,
  "reviewNotes": ["Nota 1", "Nota 2"]
}`;

  const raw = await callLLM(prompt, provider, SYSTEM_JOURNALIST, () => { provider = "gemini"; });
  const parsed = parseJsonFromLLM<{
    title: string;
    titleOptions?: string[];
    description: string;
    content: string;
    tags?: string[];
    qualityScore?: number;
    reviewNotes?: string[];
  }>(raw);

  const content = parsed.content || input.content;
  const titleOptions = Array.isArray(parsed.titleOptions) && parsed.titleOptions.length > 0
    ? parsed.titleOptions.slice(0, 3)
    : [parsed.title || input.title];

  return {
    title: parsed.title || titleOptions[0] || input.title,
    titleOptions,
    description: parsed.description || input.description,
    content,
    tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 6) : [],
    qualityScore: typeof parsed.qualityScore === "number"
      ? Math.max(0, Math.min(10, Number(parsed.qualityScore.toFixed(1))))
      : 7.5,
    reviewNotes: Array.isArray(parsed.reviewNotes) ? parsed.reviewNotes.slice(0, 5) : [],
    wordCount: countWords(content),
    providerUsed: provider,
  };
}
