import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";

export type AIProviderName = "groq" | "cloudflare" | "gemini";
export type AICallPurpose = "vision" | "photo-motion" | "video-text" | "translation" | "dedupe" | "other";

/**
 * Single centralized AI provider priority order for the ENTIRE site:
 *   1. Groq (free)
 *   2. Cloudflare Workers AI (free, 10k neurons/day, capped at 9,500; 6,000 reserved for photo/video)
 *   3. Gemini (last fallback)
 */
export const AI_PROVIDER_ORDER: readonly AIProviderName[] = ["groq", "cloudflare", "gemini"] as const;

export const CLOUDFLARE_NEURONS_DAILY_CAP = 9500;
export const CLOUDFLARE_MEDIA_RESERVED_NEURONS = 6000;
export const CLOUDFLARE_TEXT_NEURONS_CAP =
  CLOUDFLARE_NEURONS_DAILY_CAP - CLOUDFLARE_MEDIA_RESERVED_NEURONS; // 3500

export const CLOUDFLARE_VISION_MODELS = [
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
  "@cf/qwen/qwen3.8-27b",
] as const;

// Simple tasks only (e.g. search queries)
export const CLOUDFLARE_SIMPLE_TEXT_MODELS = [
  "@cf/meta/llama-3.1-8b-instruct-fast",
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
] as const;

// Translations: Mistral Small 3.1 beat Llama 8B across the 7 target languages
export const CLOUDFLARE_TRANSLATION_MODELS = [
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
] as const;

// Article writing (callLLM): NEVER use Llama 8B — Mistral Small 3.1 only
export const CLOUDFLARE_ARTICLE_MODELS = [
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
] as const;

export const CLOUDFLARE_TEXT_MODELS = CLOUDFLARE_SIMPLE_TEXT_MODELS;

export function isMediaPurpose(purpose: AICallPurpose): boolean {
  return purpose === "vision" || purpose === "photo-motion";
}

/**
 * Dynamic Cloudflare neuron reserve:
 * - When Cloudflare vision is ON: reserves 6,000 neurons/day for photo/video (text cap = 3,500).
 * - When Cloudflare vision is OFF: releases all 9,500 neurons/day for text/translation/dedupe.
 */
export function getCloudflareMediaReserved(visionEnabled = isCloudflareVisionEnabled()): number {
  return visionEnabled ? CLOUDFLARE_MEDIA_RESERVED_NEURONS : 0;
}

export function getCloudflareTextCap(visionEnabled = isCloudflareVisionEnabled()): number {
  return CLOUDFLARE_NEURONS_DAILY_CAP - getCloudflareMediaReserved(visionEnabled);
}

export function isCloudflareBudgetOkForPurpose(
  neuronsUsedToday: number,
  purpose: AICallPurpose,
  visionEnabled = isCloudflareVisionEnabled()
): boolean {
  const used = Number.isFinite(neuronsUsedToday) ? Math.max(0, neuronsUsedToday) : 0;
  const limit = isMediaPurpose(purpose)
    ? CLOUDFLARE_NEURONS_DAILY_CAP
    : getCloudflareTextCap(visionEnabled);
  return used < limit;
}

export function getCloudflareConfig(): { accountId: string; token: string; endpoint: string } | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_AI_TOKEN?.trim();
  if (!accountId || !token) return null;
  return {
    accountId,
    token,
    endpoint: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
  };
}

/**
 * Cloudflare vision stays gated OFF by default until a vision model passes the
 * 10-approved / 10-rejected safety check with 0 false approvals.
 * Set CLOUDFLARE_VISION_ENABLED=true once validated.
 */
export function isCloudflareVisionEnabled(): boolean {
  return Boolean(getCloudflareConfig()) && process.env.CLOUDFLARE_VISION_ENABLED === "true";
}

/**
 * Article writing (callLLM) on Cloudflare stays gated OFF by default until
 * 5 real articles pass side-by-side vs Groq with 0 invented facts/names/numbers/dates/labels.
 * (Mistral Small 3.1 added "O criminoso" in article #3, not present in source.)
 */
export function isCloudflareArticleWritingEnabled(): boolean {
  return Boolean(getCloudflareConfig()) && process.env.CLOUDFLARE_EDITORIAL_ENABLED === "true";
}

/**
 * Pure helper: returns true ONLY when a Cloudflare HTTP 429 error body clearly
 * indicates DAILY neuron/allocation exhaustion (not a per-minute rate limit).
 */
export function isCloudflareDailyQuotaError(errorBody?: string | null): boolean {
  const txt = String(errorBody || "").toLowerCase();
  if (!txt) return false;
  if (/per[-_\s]?minute|rate[-_\s]?limit.*minute|\brpm\b|too many requests.*second/.test(txt)) {
    return false;
  }
  return /daily|neurons?\b|per[-_\s]?day|00:00\s*utc|allocation.*exhausted|day\s+limit/.test(txt);
}

/**
 * Pure helper: computes remaining timeout budget for one provider attempt
 * inside a single shared deadline while reserving time for Gemini fallback + DB save.
 */
export function computeProviderTimeoutMs(params: {
  deadlineMs: number;
  nowMs?: number;
  reserveForNextMs?: number;
  maxAttemptMs: number;
  minAttemptMs?: number;
}): number {
  const now = params.nowMs ?? Date.now();
  const minMs = params.minAttemptMs ?? 2000;
  const reserve = Math.max(0, params.reserveForNextMs ?? 0);
  const avail = params.deadlineMs - now - reserve;
  if (avail < minMs) return 0;
  return Math.min(params.maxAttemptMs, Math.round(avail));
}
export function nextUtcMidnightMs(nowMs = Date.now()): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 5);
}

const memCooldowns = new Map<string, number>(); // model -> unavailableUntilMs

/**
 * Pure helper: parses HTTP `Retry-After` header (seconds or HTTP-date) into milliseconds.
 * Clamps between 15s and 24h; defaults to 60s when absent on a 429 response.
 */
export function parseRetryAfterMs(headerValue?: string | null, nowMs = Date.now(), defaultMs = 60_000): number {
  const raw = String(headerValue || "").trim();
  if (!raw) return defaultMs;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(24 * 60 * 60 * 1000, Math.max(15_000, Math.round(secs * 1000)));
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    return Math.min(24 * 60 * 60 * 1000, Math.max(15_000, dateMs - nowMs));
  }
  return defaultMs;
}

/**
 * Pure helper: true only while cooldown expiry is in the future.
 */
export function isModelInCooldown(unavailableUntil?: string | number | null, nowMs = Date.now()): boolean {
  if (!unavailableUntil) return false;
  const ms = typeof unavailableUntil === "number" ? unavailableUntil : Date.parse(unavailableUntil);
  return Number.isFinite(ms) && ms > nowMs;
}

/**
 * Pure helper: returns the SINGLE centralized provider order (Groq -> Cloudflare -> Gemini)
 * respecting active 429 cooldowns and Cloudflare's neuron budget (9,500 total; 6,000 reserved for media).
 */
export function selectProviderOrder(params: {
  hasGroq: boolean;
  hasCloudflare?: boolean;
  hasGemini: boolean;
  groqCooldownUntil?: string | number | null;
  cloudflareCooldownUntil?: string | number | null;
  cloudflareNeuronsToday?: number;
  cloudflareVisionEnabled?: boolean;
  purpose?: AICallPurpose;
  nowMs?: number;
}): AIProviderName[] {
  const order: AIProviderName[] = [];
  const purpose = params.purpose || "other";
  const neurons = params.cloudflareNeuronsToday ?? 0;

  for (const provider of AI_PROVIDER_ORDER) {
    if (provider === "groq") {
      if (params.hasGroq && !isModelInCooldown(params.groqCooldownUntil, params.nowMs)) {
        order.push("groq");
      }
    } else if (provider === "cloudflare") {
      if (
        params.hasCloudflare &&
        !isModelInCooldown(params.cloudflareCooldownUntil, params.nowMs) &&
        isCloudflareBudgetOkForPurpose(neurons, purpose, params.cloudflareVisionEnabled)
      ) {
        order.push("cloudflare");
      }
    } else if (provider === "gemini") {
      if (params.hasGemini) {
        order.push("gemini");
      }
    }
  }
  return order;
}

/**
 * Extracts raw JSON text even when wrapped in ```json ... ``` fences.
 */
export function extractJsonString(raw: string): string | null {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) return null;
  const match = cleaned.match(/\{[\s\S]*\}/);
  return (match ? match[0] : cleaned).trim();
}

function brtToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function isGroqModelCoolingDown(model: string): Promise<boolean> {
  const now = Date.now();
  const memUntil = memCooldowns.get(model);
  if (memUntil && memUntil > now) return true;
  if (memUntil && memUntil <= now) memCooldowns.delete(model);
  try {
    const rows = await db.execute<{ unavailable_until: string }>(sql`
      SELECT unavailable_until FROM ai_model_cooldowns
      WHERE model = ${model} AND unavailable_until > now()
      LIMIT 1
    `);
    const untilStr = rows[0]?.unavailable_until;
    if (untilStr) {
      const ms = Date.parse(untilStr);
      if (Number.isFinite(ms) && ms > now) {
        memCooldowns.set(model, ms);
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function recordGroqModelCooldown(
  model: string,
  retryAfterHeader: string | null | undefined,
  status: number,
  errorText = ""
): Promise<Date> {
  const waitMs = parseRetryAfterMs(retryAfterHeader, Date.now(), status === 429 ? 300_000 : 60_000);
  const until = new Date(Date.now() + waitMs);
  memCooldowns.set(model, until.getTime());
  const safeErr = String(errorText || "").slice(0, 200).replace(/gsk_[a-zA-Z0-9_-]+/g, "[REDACTED]");
  console.warn(`⏳ [AI-Cooldown] Groq model=${model} status=${status} indisponível até ${until.toISOString()} (${Math.round(waitMs / 1000)}s) ${safeErr ? `| ${safeErr}` : ""}`);
  try {
    await db.execute(sql`
      INSERT INTO ai_model_cooldowns (model, unavailable_until, last_status, last_error, updated_at)
      VALUES (${model}, ${until.toISOString()}::timestamptz, ${status}, ${safeErr}, now())
      ON CONFLICT (model) DO UPDATE SET
        unavailable_until = EXCLUDED.unavailable_until,
        last_status = EXCLUDED.last_status,
        last_error = EXCLUDED.last_error,
        updated_at = now()
    `);
  } catch {
    // Keep in-memory cooldown active even if DB write hiccups
  }
  return until;
}

export async function recordAICall(
  provider: AIProviderName,
  model: string,
  purpose: AICallPurpose,
  ok: boolean,
  neurons = 0
): Promise<void> {
  const day = brtToday();
  const incErr = ok ? 0 : 1;
  const incNeurons = Math.max(0, Math.ceil(neurons));
  try {
    await db.execute(sql`
      INSERT INTO ai_provider_calls (day, provider, model, purpose, calls, errors, neurons)
      VALUES (${day}::date, ${provider}, ${model}, ${purpose}, 1, ${incErr}, ${incNeurons})
      ON CONFLICT (day, provider, model, purpose) DO UPDATE SET
        calls = ai_provider_calls.calls + 1,
        errors = ai_provider_calls.errors + ${incErr},
        neurons = ai_provider_calls.neurons + ${incNeurons}
    `);
  } catch {
    // Non-blocking telemetry
  }
}

export async function getCloudflareNeuronsToday(): Promise<number> {
  const day = utcToday();
  try {
    const rows = await db.execute<{ neurons: number }>(sql`
      SELECT neurons::int AS neurons FROM cloudflare_daily_neurons WHERE utc_day = ${day}::date LIMIT 1
    `);
    return Number(rows[0]?.neurons || 0);
  } catch {
    return 0;
  }
}

export async function addCloudflareNeuronsToday(delta: number): Promise<number> {
  const inc = Math.max(0, Math.ceil(delta));
  const day = utcToday();
  try {
    const rows = await db.execute<{ neurons: number }>(sql`
      INSERT INTO cloudflare_daily_neurons (utc_day, neurons, updated_at)
      VALUES (${day}::date, ${inc}, now())
      ON CONFLICT (utc_day) DO UPDATE SET
        neurons = cloudflare_daily_neurons.neurons + ${inc},
        updated_at = now()
      RETURNING neurons::int AS neurons
    `);
    return Number(rows[0]?.neurons || inc);
  } catch {
    return inc;
  }
}

export async function isCloudflareBudgetAvailable(purpose: AICallPurpose = "vision"): Promise<boolean> {
  const used = await getCloudflareNeuronsToday();
  return isCloudflareBudgetOkForPurpose(used, purpose);
}

export async function recordCloudflareCooldown(
  model: string,
  status: number,
  retryAfterHeader?: string | null,
  errorText = ""
): Promise<{ until: Date; daily: boolean }> {
  const daily = isCloudflareDailyQuotaError(errorText);
  const waitMs = daily
    ? Math.max(60_000, nextUtcMidnightMs() - Date.now())
    : parseRetryAfterMs(retryAfterHeader, Date.now(), 60_000);
  const until = new Date(Date.now() + waitMs);
  memCooldowns.set(model, until.getTime());
  const safeErr = String(errorText || "").slice(0, 200).replace(/[A-Za-z0-9_-]{32,}/g, "[REDACTED]");
  console.warn(
    `⏳ [AI-Cooldown] Cloudflare model=${model} status=${status} tipo=${daily ? "cota-diaria-00UTC" : "limite-minuto"} indisponível até ${until.toISOString()} (${Math.round(waitMs / 1000)}s) ${safeErr ? `| ${safeErr}` : ""}`
  );
  try {
    await db.execute(sql`
      INSERT INTO ai_model_cooldowns (model, unavailable_until, last_status, last_error, updated_at)
      VALUES (${model}, ${until.toISOString()}::timestamptz, ${status}, ${safeErr}, now())
      ON CONFLICT (model) DO UPDATE SET
        unavailable_until = EXCLUDED.unavailable_until,
        last_status = EXCLUDED.last_status,
        last_error = EXCLUDED.last_error,
        updated_at = now()
    `);
  } catch {
    // Keep in-memory cooldown
  }
  return { until, daily };
}

export async function recordCloudflareDailyCooldown(model: string, status: number, errorText = ""): Promise<Date> {
  const { until } = await recordCloudflareCooldown(model, status, null, `daily neurons quota ${errorText}`);
  return until;
}

/**
 * Centralized Cloudflare Workers AI OpenAI-compatible call helper.
 * Respects daily neuron cap (9,500 total; 6,000 reserved for media -> text stops at 3,500),
 * single shared deadline, and distinguishes per-minute 429 vs daily quota 429. Never logs secrets.
 */
export async function callCloudflareText(params: {
  messages: Array<{ role: "system" | "user"; content: string }>;
  purpose: AICallPurpose;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  deadlineMs?: number;
  reserveForGeminiMs?: number;
  models?: readonly string[];
}): Promise<{ content: string; model: string; neuronsUsed: number } | null> {
  const cfg = getCloudflareConfig();
  if (!cfg) return null;
  if (!(await isCloudflareBudgetAvailable(params.purpose))) {
    return null;
  }

  const defaultModels =
    params.purpose === "translation" || params.purpose === "dedupe"
      ? CLOUDFLARE_TRANSLATION_MODELS
      : params.purpose === "video-text"
      ? CLOUDFLARE_SIMPLE_TEXT_MODELS
      : CLOUDFLARE_ARTICLE_MODELS;
  const models = params.models || defaultModels;
  for (const model of models) {
    if (await isGroqModelCoolingDown(model)) continue;
    const timeout = params.deadlineMs
      ? computeProviderTimeoutMs({
          deadlineMs: params.deadlineMs,
          reserveForNextMs: params.reserveForGeminiMs ?? 0,
          maxAttemptMs: params.timeoutMs ?? 15_000,
        })
      : (params.timeoutMs ?? 15_000);
    if (timeout <= 0) return null;
    try {
      const r = await fetch(cfg.endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(timeout),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.token}`,
        },
        body: JSON.stringify({
          model,
          messages: params.messages,
          temperature: params.temperature ?? 0.15,
          max_tokens: params.maxTokens ?? 1800,
        }),
      });
      if (r.ok) {
        const data = (await r.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { neurons?: number };
        };
        const neuronsUsed = Number(data?.usage?.neurons || 0);
        if (neuronsUsed > 0) await addCloudflareNeuronsToday(neuronsUsed);
        const content = String(data?.choices?.[0]?.message?.content || "").trim();
        if (content) {
          await recordAICall("cloudflare", model, params.purpose, true, neuronsUsed);
          return { content, model, neuronsUsed };
        }
        await recordAICall("cloudflare", model, params.purpose, false, neuronsUsed);
        console.warn(`[AI-Cloudflare] model=${model} purpose=${params.purpose} resposta vazia`);
      } else {
        const errBody = await r.text().catch(() => "");
        await recordAICall("cloudflare", model, params.purpose, false);
        if (r.status === 429) {
          await recordCloudflareCooldown(model, 429, r.headers.get("retry-after"), errBody);
          return null;
        }
        console.warn(`[AI-Cloudflare] model=${model} purpose=${params.purpose} status=${r.status}`);
      }
    } catch (err: any) {
      await recordAICall("cloudflare", model, params.purpose, false);
      console.warn(`[AI-Cloudflare] model=${model} purpose=${params.purpose} erro=${err?.name || "error"}`);
    }
  }
  return null;
}

export async function getDailyAICallStats(): Promise<{
  day: string;
  providerOrder: readonly AIProviderName[];
  groqCalls: number;
  cloudflareCalls: number;
  geminiCalls: number;
  groqErrors: number;
  cloudflareErrors: number;
  geminiErrors: number;
  cloudflareNeuronsToday: number;
  cloudflareNeuronsCap: number;
  cloudflareMediaReserved: number;
  cloudflareTextCap: number;
  cloudflareVisionEnabled: boolean;
  cloudflareConfigured: boolean;
  cooldowns: Array<{ model: string; unavailableUntil: string; lastStatus: number | null }>;
  byModel: Array<{ provider: string; model: string; purpose: string; calls: number; errors: number; neurons: number }>;
}> {
  const day = brtToday();
  const cloudflareConfigured = Boolean(getCloudflareConfig());
  const cloudflareVisionEnabled = isCloudflareVisionEnabled();
  const cloudflareMediaReserved = getCloudflareMediaReserved(cloudflareVisionEnabled);
  const cloudflareTextCap = getCloudflareTextCap(cloudflareVisionEnabled);
  try {
    const [rows, cooldownRows, cloudflareNeuronsToday] = await Promise.all([
      db.execute<{
        provider: string;
        model: string;
        purpose: string;
        calls: number;
        errors: number;
        neurons: number;
      }>(sql`
        SELECT provider, model, purpose, calls::int AS calls, errors::int AS errors, COALESCE(neurons, 0)::int AS neurons
        FROM ai_provider_calls
        WHERE day = ${day}::date
        ORDER BY calls DESC
      `),
      db.execute<{
        model: string;
        unavailable_until: string;
        last_status: number | null;
      }>(sql`
        SELECT model, unavailable_until, last_status
        FROM ai_model_cooldowns
        WHERE unavailable_until > now()
        ORDER BY unavailable_until DESC
      `),
      getCloudflareNeuronsToday(),
    ]);
    let groqCalls = 0, cloudflareCalls = 0, geminiCalls = 0;
    let groqErrors = 0, cloudflareErrors = 0, geminiErrors = 0;
    for (const r of rows) {
      if (r.provider === "groq") { groqCalls += r.calls; groqErrors += r.errors; }
      if (r.provider === "cloudflare") { cloudflareCalls += r.calls; cloudflareErrors += r.errors; }
      if (r.provider === "gemini") { geminiCalls += r.calls; geminiErrors += r.errors; }
    }
    return {
      day,
      providerOrder: AI_PROVIDER_ORDER,
      groqCalls,
      cloudflareCalls,
      geminiCalls,
      groqErrors,
      cloudflareErrors,
      geminiErrors,
      cloudflareNeuronsToday,
      cloudflareNeuronsCap: CLOUDFLARE_NEURONS_DAILY_CAP,
      cloudflareMediaReserved,
      cloudflareTextCap,
      cloudflareVisionEnabled,
      cloudflareConfigured,
      cooldowns: cooldownRows.map((c) => ({
        model: c.model,
        unavailableUntil: String(c.unavailable_until),
        lastStatus: c.last_status,
      })),
      byModel: rows.map((r) => ({ ...r })),
    };
  } catch {
    return {
      day,
      providerOrder: AI_PROVIDER_ORDER,
      groqCalls: 0,
      cloudflareCalls: 0,
      geminiCalls: 0,
      groqErrors: 0,
      cloudflareErrors: 0,
      geminiErrors: 0,
      cloudflareNeuronsToday: 0,
      cloudflareNeuronsCap: CLOUDFLARE_NEURONS_DAILY_CAP,
      cloudflareMediaReserved,
      cloudflareTextCap,
      cloudflareVisionEnabled,
      cloudflareConfigured,
      cooldowns: [],
      byModel: [],
    };
  }
}

export async function isVideoRejectedForArticle(articleId: string, clipKey: string): Promise<boolean> {
  try {
    const rows = await db.execute<{ n: number }>(sql`
      SELECT 1 AS n FROM editorial_video_rejections
      WHERE article_id = ${articleId} AND clip_key = ${clipKey}
      LIMIT 1
    `);
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function recordVideoRejectionForArticle(
  articleId: string,
  clipKey: string,
  score: number,
  reason: string
): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO editorial_video_rejections (article_id, clip_key, score, reason)
      VALUES (${articleId}, ${clipKey}, ${score}, ${String(reason || "").slice(0, 300)})
      ON CONFLICT (article_id, clip_key) DO NOTHING
    `);
  } catch {
    // Non-blocking cache
  }
}

/**
 * Stitches up to 3 video frame buffers horizontally into ONE compact ~960x180 JPEG
 * to slash vision API token usage (~60-70% lower than sending 3 separate images).
 * Falls back gracefully to null if sharp cannot decode.
 */
export async function stitchFramesHorizontally(
  frames: Array<{ mimeType: string; data: string }>,
  tileWidth = 320,
  tileHeight = 180
): Promise<{ mimeType: string; data: string } | null> {
  if (frames.length <= 1) return null;
  try {
    const sharpMod = (await import("sharp")).default;
    const resized = await Promise.all(
      frames.slice(0, 3).map(async (f, idx) => ({
        input: await sharpMod(Buffer.from(f.data, "base64"))
          .resize(tileWidth, tileHeight, { fit: "cover" })
          .toBuffer(),
        left: idx * tileWidth,
        top: 0,
      }))
    );
    const totalWidth = tileWidth * resized.length;
    const out = await sharpMod({
      create: {
        width: totalWidth,
        height: tileHeight,
        channels: 3,
        background: { r: 0, g: 0, b: 0 },
      },
    })
      .composite(resized)
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();
    return { mimeType: "image/jpeg", data: out.toString("base64") };
  } catch {
    return null;
  }
}
