import { and, desc, eq, gte, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { newsArticles as newsArticlesTable } from "../../shared/schema.js";
import { isGenericShareImage } from "./ge-image.js";
import { geminiJson } from "./gemini.js";
import {
  callCloudflareText,
  extractJsonString,
  getCloudflareConfig,
  isCloudflareBudgetAvailable,
  isGroqModelCoolingDown,
  recordAICall,
  recordGroqModelCooldown,
  selectProviderOrder,
} from "./ai-provider-guard.js";

export const DHASH_SIZE = 16; // 16x16 = 256 bits = 64 hex chars
export const SAME_PHOTO_MAX_HAMMING = 10;

const STANDARD_IMAGE_RE =
  /olacarioca\.com\.br\/og-default\.png|diariodocarioca|cor-?rio|centro[-_ ]de[-_ ]operac|assets-ebc|ebc\.png|logo[-_./]|placeholder|(?<!\/sites)\/default[-_./]|default[-_](?:image|img|thumb|photo|share|og)|avatar|favicon|\.svg(\?|$)|ofluminense.*\/(?:logo|default)|prefeitura\.rio\/wp-content\/uploads\/.*(?:banner|logo|aviso|selo|identidade)/i;

const PT_STOPWORDS = new Set([
  "a", "o", "as", "os", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das",
  "em", "no", "na", "nos", "nas", "por", "pelo", "pela", "pelos", "pelas", "para",
  "com", "sem", "sob", "sobre", "entre", "apos", "antes", "ate", "mais", "menos",
  "que", "se", "ao", "aos", "e", "ou", "mas", "como", "ja", "nao", "sim", "ser",
  "foi", "sao", "esta", "este", "essa", "esse", "isso", "ele", "ela", "seu", "sua",
  "seus", "suas", "nos", "tem", "ter", "vai", "faz", "diz", "disse", "ano", "anos",
  "dia", "dias", "mes", "meses", "semana", "hoje", "ontem", "amanha", "novo", "nova",
  "novos", "novas", "apos", "contra", "durante", "pode", "podem", "veja", "saiba",
  "fala", "conta", "mostra", "pede", "confirma", "anuncia", "revela", "aponta",
]);

/**
 * Excludes standard/default banners (COR-Rio, logos, default OG art, generic share images)
 * so they never falsely count as duplicate proof.
 */
export function isStandardDefaultImage(rawUrl?: string | null): boolean {
  if (!rawUrl || !rawUrl.trim()) return true;
  if (isGenericShareImage(rawUrl)) return true;
  if (STANDARD_IMAGE_RE.test(rawUrl)) return true;
  return false;
}

/**
 * Computes a 16x16 difference hash (dHash, 256 bits = 64 lowercase hex chars)
 * from raw image bytes using sharp. Returns null if decoding fails.
 */
export async function computeDHashFromBuffer(buf: Buffer): Promise<string | null> {
  if (!buf || buf.length < 32) return null;
  try {
    const sharpMod = (await import("sharp")).default;
    const raw = await sharpMod(buf)
      .resize(DHASH_SIZE + 1, DHASH_SIZE, { fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer();

    const expected = (DHASH_SIZE + 1) * DHASH_SIZE;
    if (raw.length < expected) return null;

    let bits = "";
    for (let y = 0; y < DHASH_SIZE; y++) {
      const rowOffset = y * (DHASH_SIZE + 1);
      for (let x = 0; x < DHASH_SIZE; x++) {
        bits += raw[rowOffset + x] > raw[rowOffset + x + 1] ? "1" : "0";
      }
    }
    let hex = "";
    for (let i = 0; i < bits.length; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return hex.length === 64 ? hex : null;
  } catch {
    return null;
  }
}

/**
 * Fetches an image URL and returns its 256-bit dHash hex string, or null on any failure.
 * Never throws or blocks imports.
 */
export async function computeImageDHash(
  imageUrl?: string | null,
  timeoutMs = 5500
): Promise<string | null> {
  if (!imageUrl || isStandardDefaultImage(imageUrl)) return null;
  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  } catch {
    return null;
  }
  try {
    const resp = await fetch(parsed, {
      redirect: "follow",
      signal: AbortSignal.timeout(Math.max(1200, timeoutMs)),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; OlaCarioca/1.0; +https://olacarioca.com.br)",
        Accept: "image/*",
      },
    });
    if (!resp.ok || !resp.body) return null;
    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    if (ct && !ct.startsWith("image/") && !ct.includes("octet-stream")) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = resp.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 6_000_000) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return await computeDHashFromBuffer(Buffer.concat(chunks));
  } catch {
    return null;
  }
}

const POPCOUNT_NIBBLE = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * Pure Hamming distance between two 64-char hex dHashes (0..256).
 * Returns Infinity if either hash is invalid.
 */
export function hammingDistanceHex(a?: string | null, b?: string | null): number {
  if (!a || !b || a.length !== 64 || b.length !== 64) return Infinity;
  let dist = 0;
  for (let i = 0; i < 64; i++) {
    const va = parseInt(a[i], 16);
    const vb = parseInt(b[i], 16);
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return Infinity;
    dist += POPCOUNT_NIBBLE[va ^ vb];
  }
  return dist;
}

export function isSamePhotoHash(
  a?: string | null,
  b?: string | null,
  maxBits = SAME_PHOTO_MAX_HAMMING
): boolean {
  return hammingDistanceHex(a, b) <= maxBits;
}

function normalizeTokens(text: string): Set<string> {
  const norm = String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9,.\s]+/g, " ")
    .replace(/\b(\d+),(\d+)\b/g, "$1.$2")
    .replace(/[.,]+(?=\s|$)/g, " ");
  const out = new Set<string>();
  for (const raw of norm.split(/\s+/)) {
    const w = raw.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
    if (!w) continue;
    if (/^\d/.test(w) || (w.length >= 3 && !PT_STOPWORDS.has(w))) {
      out.add(w);
    }
  }
  return out;
}

function extractNumbers(text: string): Set<string> {
  const norm = String(text || "").replace(/(\d+),(\d+)/g, "$1.$2");
  return new Set(norm.match(/\b\d+(?:\.\d+)?\b/g) || []);
}

/**
 * Pure lexical similarity (Jaccard over normalized non-stopword tokens).
 * Used ONLY to select candidate pairs for AI confirmation — NEVER to auto-hide!
 */
export function titleSimilarity(titleA: string, titleB: string): number {
  const a = normalizeTokens(titleA);
  const b = normalizeTokens(titleB);
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  a.forEach((t) => { if (b.has(t)) inter++; });
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export interface DedupeCandidateArticle {
  id: string;
  title: string;
  description?: string | null;
  source: string;
  publishedAt: string | Date;
  imageUrl?: string | null;
  imageHash?: string | null;
  isManual?: boolean | null;
}

/**
 * Determines whether two articles should be sent to the AI for same-fact confirmation.
 * True when:
 *  - same perceptual photo hash (dHash 16x16, <= 10 bits difference, excluding standard images)
 *  - OR high title similarity (>= 0.28 Jaccard)
 *  - OR shared distinctive decimal/large number (e.g. "90.33") with >= 0.18 token overlap
 */
export function areDedupeCandidates(
  a: DedupeCandidateArticle,
  b: DedupeCandidateArticle
): { candidate: boolean; samePhoto: boolean; titleSim: number } {
  if (a.id === b.id) return { candidate: false, samePhoto: false, titleSim: 0 };
  const validPhotoA = !isStandardDefaultImage(a.imageUrl) ? a.imageHash : null;
  const validPhotoB = !isStandardDefaultImage(b.imageUrl) ? b.imageHash : null;
  const samePhoto = isSamePhotoHash(validPhotoA, validPhotoB);
  const titleSim = titleSimilarity(a.title, b.title);

  const toksA = normalizeTokens(a.title);
  const toksB = normalizeTokens(b.title);
  let sharedCount = 0;
  toksA.forEach((t) => { if (toksB.has(t)) sharedCount++; });

  if (samePhoto || titleSim >= 0.25 || sharedCount >= 3) {
    return { candidate: true, samePhoto, titleSim };
  }

  // Boost candidate detection when exact decimal numbers match (e.g. Brent US$ 90,33)
  const numsA = extractNumbers(a.title);
  const numsB = extractNumbers(b.title);
  let hasDistinctiveSharedNumber = false;
  numsA.forEach((n) => {
    if (numsB.has(n) && (n.includes(".") || n.length >= 3)) hasDistinctiveSharedNumber = true;
  });
  if (hasDistinctiveSharedNumber && titleSim >= 0.18) {
    return { candidate: true, samePhoto, titleSim };
  }

  return { candidate: false, samePhoto, titleSim };
}

/**
 * Picks which article stays visible as canonical.
 * Rule:
 *  1. Redação (isManual=true) is NEVER hidden by an external site article.
 *  2. Otherwise, the FIRST published article stays visible.
 */
export function pickCanonicalArticle<T extends { id: string; publishedAt: string | Date; isManual?: boolean | null }>(
  a: T,
  b: T
): { canonical: T; duplicate: T } {
  const aManual = Boolean(a.isManual);
  const bManual = Boolean(b.isManual);
  if (aManual && !bManual) return { canonical: a, duplicate: b };
  if (bManual && !aManual) return { canonical: b, duplicate: a };

  const ta = new Date(a.publishedAt).getTime();
  const tb = new Date(b.publishedAt).getTime();
  if (ta < tb) return { canonical: a, duplicate: b };
  if (tb < ta) return { canonical: b, duplicate: a };
  return a.id <= b.id ? { canonical: a, duplicate: b } : { canonical: b, duplicate: a };
}

/**
 * Pure helper: normalizes COR-Rio template art series URLs (e.g. SITE_rio2027-1.png / -2.png / -3.png)
 * so repeated visual artworks with numbered filenames are never shown on the same page.
 */
function visualArtGroupKey(rawUrl?: string | null): string {
  const clean = String(rawUrl || "").split("?")[0].trim().toLowerCase();
  if (!clean) return "";
  if (clean.includes("cor.rio/")) {
    return clean.replace(/-\d+(?=\.(?:png|jpe?g|webp)$)/i, "");
  }
  return clean;
}

/**
 * Pure helper: ensures two DIFFERENT articles with the same photo (dHash <= 10 bits,
 * same non-empty URL, OR same COR-Rio standard art series) NEVER appear on the same
 * page / block / related list. The older card moves cleanly to the next page without disappearing.
 */
export function separateSamePhotoCards<
  T extends { id: string; imageUrl?: string | null; imageHash?: string | null }
>(items: T[], pageSize: number): T[] {
  if (pageSize <= 1 || items.length <= 1) return items;

  const samePhoto = (x: T, y: T): boolean => {
    if (!x.imageUrl?.trim() || !y.imageUrl?.trim()) return false;
    if (x.imageHash && y.imageHash && isSamePhotoHash(x.imageHash, y.imageHash)) return true;
    const gx = visualArtGroupKey(x.imageUrl);
    const gy = visualArtGroupKey(y.imageUrl);
    return Boolean(gx && gy && gx === gy);
  };

  const remaining = [...items];
  const result: T[] = [];

  while (remaining.length > 0) {
    const page: T[] = [];
    const deferred: T[] = [];

    for (const item of remaining) {
      if (page.length >= pageSize) {
        deferred.push(item);
        continue;
      }
      if (page.some((picked) => samePhoto(picked, item))) {
        deferred.push(item);
      } else {
        page.push(item);
      }
    }

    // Safety: if every remaining item collides with the current page, flush one to guarantee termination
    if (page.length === 0 && deferred.length > 0) {
      page.push(deferred.shift()!);
    }

    result.push(...page);
    remaining.length = 0;
    remaining.push(...deferred);
  }

  return result;
}

export interface DedupeVerdictResult {
  sameFact: boolean;
  reason: string;
  provider: "Groq" | "Cloudflare" | "Gemini";
}

export const DEDUPE_BATCH_SIZE = 5;

export interface DedupePairInput {
  a: DedupeCandidateArticle;
  b: DedupeCandidateArticle;
}

function parseBoolValue(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const s = raw.toLowerCase().trim();
    if (/^(sim|yes|true)$/.test(s)) return true;
    if (/^(n[aã]o|no|false)$/.test(s)) return false;
  }
  return null;
}

export function parseBatchVerdictJson(
  raw: string,
  expectedCount: number
): Map<number, { sameFact: boolean; reason: string }> {
  const out = new Map<number, { sameFact: boolean; reason: string }>();
  try {
    const cleaned = extractJsonString(raw);
    if (!cleaned) return out;
    const obj = JSON.parse(cleaned) as {
      results?: Array<{ i?: number; index?: number; sameFact?: unknown; same_fact?: unknown; resposta?: unknown; reason?: unknown }>;
      sameFact?: unknown;
      same_fact?: unknown;
      resposta?: unknown;
      reason?: unknown;
    };

    if (Array.isArray(obj.results)) {
      for (const item of obj.results) {
        const idx = Number(item?.i ?? item?.index);
        if (!Number.isInteger(idx) || idx < 1 || idx > expectedCount) continue;
        const val = parseBoolValue(item?.sameFact ?? item?.same_fact ?? item?.resposta);
        if (val === null) continue;
        out.set(idx, { sameFact: val, reason: String(item?.reason || "").trim().slice(0, 240) });
      }
      return out;
    }

    // Back-compat: accept single-object verdict when only 1 pair was requested
    if (expectedCount === 1) {
      const val = parseBoolValue(obj.sameFact ?? obj.same_fact ?? obj.resposta);
      if (val !== null) {
        out.set(1, { sameFact: val, reason: String(obj.reason || "").trim().slice(0, 240) });
      }
    }
    return out;
  } catch {
    return out;
  }
}

function buildDedupeBatchPrompt(pairs: DedupePairInput[]): { system: string; prompt: string } {
  const system =
    'Você é editor-chefe de jornalismo comparando pares de notícias. Responda APENAS JSON válido no formato {"results":[{"i":1,"sameFact":true,"reason":"motivo curto em PT-BR"}]}.';
  const blocks = pairs
    .map(
      (p, idx) => `### Par ${idx + 1}
Notícia A (${p.a.source}):
Título: ${p.a.title}
Resumo: ${(p.a.description || "").slice(0, 220)}
Notícia B (${p.b.source}):
Título: ${p.b.title}
Resumo: ${(p.b.description || "").slice(0, 220)}`
    )
    .join("\n\n");

  const prompt = `Para cada par abaixo, responda RIGORAMENTE:
"É o mesmo fato, sem novidade relevante? sim/não"

Regras gerais:
- Marque sameFact=true quando ambas relatam o MESMO fato, decisão, anúncio, declaração oficial ou episódio histórico principal — mesmo com títulos diferentes, ângulos distintos, fontes diferentes ou quando uma manchete omite um número ou detalhe secundário presente na outra.
- Marque sameFact=false SOMENTE quando houver DESDOBRAMENTO REAL com fato novo e verificável:
  * Morte confirmada que não existia na notícia anterior
  * Decreto, medida oficial ou estado de emergência novo
  * Informação nova de serviço, agenda, data ou local
  * Novo relato de testemunha, acusação ou investigação formal
  * Primeira declaração direta de pessoa recém-nomeada ou citada
  * Declarações, reações, apoio diplomático ou ações de autoridades, países ou órgãos diferentes sobre um mesmo conflito ou crise
  * Assuntos claramente distintos sobre a mesma entidade, órgão ou equipe
  * Sempre avalie cada par de forma independente (não misture o assunto de um par com o de outro)

Devolva EXATAMENTE ${pairs.length} item(ns) em "results", com "i" de 1 a ${pairs.length}:
{"results":[{"i":1,"sameFact":true,"reason":"motivo curto em PT-BR"}]}

${blocks}`;

  return { system, prompt };
}

/**
 * Confirms up to 5 candidate pairs in ONE AI request following centralized order:
 *   Groq -> Cloudflare -> Gemini
 * - Each provider attempt uses its OWN per-call timeout (never skips Groq/Cloudflare to reserve time for Gemini).
 * - If the loop deadline is too short (< 5s), returns an empty map so remaining pairs stay for the next cycle.
 * - Logs every provider under the dedicated purpose "dedupe".
 * - Fail-open: missing pairs are omitted from the returned map (caller must NOT hide them).
 */
export async function confirmSameFactBatchWithAI(
  pairs: DedupePairInput[],
  options?: {
    deadlineMs?: number;
    perCallTimeoutMs?: number;
    customCaller?: (provider: "groq" | "cloudflare" | "gemini", pairs: DedupePairInput[]) => Promise<string | null>;
  }
): Promise<Map<number, DedupeVerdictResult>> {
  const results = new Map<number, DedupeVerdictResult>();
  if (pairs.length === 0) return results;

  const deadlineMs = options?.deadlineMs ?? Date.now() + 30_000;
  const perCallTimeoutMs = options?.perCallTimeoutMs ?? 11_000;

  // Never jump straight to Gemini when time runs low — leave remaining pairs for the next cycle.
  if (!options?.customCaller && deadlineMs - Date.now() < 5_000) {
    return results;
  }

  const { system, prompt } = buildDedupeBatchPrompt(pairs);
  const cfOk = Boolean(getCloudflareConfig()) && (await isCloudflareBudgetAvailable("dedupe"));
  const order = selectProviderOrder({
    hasGroq: Boolean(process.env.GROQ_API_KEY) || Boolean(options?.customCaller),
    hasCloudflare: options?.customCaller ? true : cfOk,
    hasGemini: Boolean(process.env.GEMINI_API_KEY) || Boolean(options?.customCaller),
    cloudflareNeuronsToday: cfOk || options?.customCaller ? 0 : 9500,
    purpose: "dedupe",
  });

  for (const provider of order) {
    if (options?.customCaller) {
      const raw = await options.customCaller(provider, pairs);
      const parsed = raw ? parseBatchVerdictJson(raw, pairs.length) : new Map();
      if (parsed.size > 0) {
        const label = provider === "groq" ? "Groq" : provider === "cloudflare" ? "Cloudflare" : "Gemini";
        parsed.forEach((v, idx) => results.set(idx, { ...v, provider: label }));
        return results;
      }
      continue;
    }

    const remaining = deadlineMs - Date.now();
    if (remaining < 4_000) break;

    if (provider === "groq") {
      const models = Array.from(new Set([process.env.GROQ_FAST_MODEL || "openai/gpt-oss-20b", "openai/gpt-oss-120b"]));
      for (const model of models) {
        if (await isGroqModelCoolingDown(model)) continue;
        const left = deadlineMs - Date.now();
        if (left < 4_000) break;
        const timeout = Math.min(perCallTimeoutMs, left);
        try {
          const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            signal: AbortSignal.timeout(timeout),
            headers: {
              Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model,
              temperature: 0,
              max_tokens: Math.min(1200, 180 * pairs.length + 120),
              reasoning_effort: "low",
              response_format: { type: "json_object" },
              messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
            }),
          });
          if (r.ok) {
            const j: any = await r.json();
            const parsed = parseBatchVerdictJson(j?.choices?.[0]?.message?.content || "", pairs.length);
            if (parsed.size > 0) {
              await recordAICall("groq", model, "dedupe", true);
              parsed.forEach((v, idx) => results.set(idx, { ...v, provider: "Groq" }));
              return results;
            }
            await recordAICall("groq", model, "dedupe", false);
          } else {
            const eb = await r.text().catch(() => "");
            await recordAICall("groq", model, "dedupe", false);
            if (r.status === 429) {
              await recordGroqModelCooldown(model, r.headers.get("retry-after"), 429, eb);
            }
          }
        } catch {
          await recordAICall("groq", model, "dedupe", false);
        }
      }
      continue;
    }

    if (provider === "cloudflare") {
      const left = deadlineMs - Date.now();
      if (left < 4_000) break;
      const cfOut = await callCloudflareText({
        purpose: "dedupe",
        temperature: 0,
        maxTokens: Math.min(1200, 180 * pairs.length + 120),
        timeoutMs: Math.min(perCallTimeoutMs, left),
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      });
      const parsed = cfOut ? parseBatchVerdictJson(cfOut.content, pairs.length) : new Map();
      if (parsed.size > 0) {
        parsed.forEach((v, idx) => results.set(idx, { ...v, provider: "Cloudflare" }));
        return results;
      }
      continue;
    }

    if (provider === "gemini") {
      const left = deadlineMs - Date.now();
      if (left < 4_000) break;
      try {
        const raw = await geminiJson(prompt, system);
        const parsed = parseBatchVerdictJson(raw, pairs.length);
        await recordAICall("gemini", process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "dedupe", parsed.size > 0);
        if (parsed.size > 0) {
          parsed.forEach((v, idx) => results.set(idx, { ...v, provider: "Gemini" }));
          return results;
        }
      } catch {
        await recordAICall("gemini", process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "dedupe", false);
      }
    }
  }

  return results; // Fail-open: never hide when AI is unavailable
}

/**
 * Single-pair convenience wrapper around confirmSameFactBatchWithAI.
 */
export async function confirmSameFactWithAI(
  a: DedupeCandidateArticle,
  b: DedupeCandidateArticle,
  options?: { deadlineMs?: number; customCaller?: (provider: "groq" | "cloudflare" | "gemini") => Promise<string | null> }
): Promise<DedupeVerdictResult | null> {
  const map = await confirmSameFactBatchWithAI([{ a, b }], {
    deadlineMs: options?.deadlineMs,
    customCaller: options?.customCaller ? (p) => options.customCaller!(p) : undefined,
  });
  return map.get(1) ?? null;
}

function orderedPair(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a];
}

export interface DedupeRunSummary {
  scanned: number;
  hashed: number;
  candidates: number;
  cachedHits: number;
  aiChecks: number;
  aiFailures: number;
  deferred: number;
  released: number;
  durationMs: number;
  hidden: Array<{
    canonicalId: string;
    canonicalTitle: string;
    canonicalSource: string;
    duplicateId: string;
    duplicateTitle: string;
    duplicateSource: string;
    samePhoto: boolean;
    titleSim: number;
    provider: string;
    reason: string;
  }>;
}

/**
 * Pure helper: returns true if a brand-new incoming article should be HELD
 * (`dedupe_pending_since = now()`) for AI confirmation before appearing on the site.
 */
export function shouldHoldForDedupe(
  incoming: DedupeCandidateArticle,
  recentActive: DedupeCandidateArticle[]
): boolean {
  const incomingMs = new Date(incoming.publishedAt).getTime();
  for (const other of recentActive) {
    if (other.id === incoming.id) continue;
    const otherMs = new Date(other.publishedAt).getTime();
    if (Number.isFinite(incomingMs) && Number.isFinite(otherMs) && Math.abs(incomingMs - otherMs) > 48 * 60 * 60 * 1000) {
      continue;
    }
    if (areDedupeCandidates(incoming, other).candidate) {
      return true;
    }
  }
  return false;
}

/**
 * Automatic deduplication pass for the last `daysBack` days (48h on sync, 7d on cleanup).
 * - Prioritizes held pending articles (`dedupe_pending_since IS NOT NULL`) BEFORE publishing them.
 * - Releases pending articles after `maxHoldMinutes` (default 15m) if AI stays unavailable (fail-open).
 * - Checks cached verdicts in news_dedupe_verdicts so the AI is NEVER asked twice.
 * - Marks duplicate_of_id = canonical.id (NEVER deletes, NEVER hides is_manual behind external).
 */
export async function runDeduplicationPass(options?: {
  daysBack?: number;
  maxPairs?: number;
  maxHashBackfill?: number;
  maxHoldMinutes?: number;
  onlyPending?: boolean;
  deadlineMs?: number;
  dryRun?: boolean;
}): Promise<DedupeRunSummary> {
  const startedAt = Date.now();
  const daysBack = options?.daysBack ?? 2;
  const maxPairs = options?.maxPairs ?? 20;
  const maxHashBackfill = options?.maxHashBackfill ?? 40;
  const maxHoldMinutes = options?.maxHoldMinutes ?? 15;
  const onlyPending = Boolean(options?.onlyPending);
  const deadlineMs = options?.deadlineMs ?? Date.now() + 42_000;
  const dryRun = Boolean(options?.dryRun);

  const cutoff = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      id: newsArticlesTable.id,
      title: newsArticlesTable.title,
      description: newsArticlesTable.description,
      source: newsArticlesTable.source,
      publishedAt: newsArticlesTable.publishedAt,
      imageUrl: newsArticlesTable.imageUrl,
      imageHash: newsArticlesTable.imageHash,
      isManual: newsArticlesTable.isManual,
      dedupePendingSince: newsArticlesTable.dedupePendingSince,
    })
    .from(newsArticlesTable)
    .where(
      and(
        eq(newsArticlesTable.isDraft, false),
        isNull(newsArticlesTable.duplicateOfId),
        ne(newsArticlesTable.source, "O Fluminense"),
        gte(newsArticlesTable.publishedAt, cutoff)
      )
    )
    .orderBy(desc(newsArticlesTable.publishedAt));

  const summary: DedupeRunSummary = {
    scanned: rows.length,
    hashed: 0,
    candidates: 0,
    cachedHits: 0,
    aiChecks: 0,
    aiFailures: 0,
    deferred: 0,
    released: 0,
    durationMs: 0,
    hidden: [],
  };

  const pendingRows = rows.filter((r) => Boolean(r.dedupePendingSince));
  if (onlyPending && pendingRows.length === 0) {
    summary.durationMs = Date.now() - startedAt;
    return summary;
  }

  // 1) Backfill missing image_hash (max 8 concurrent, respecting deadline)
  const toHash = rows
    .filter((r) => !r.imageHash && r.imageUrl && !isStandardDefaultImage(r.imageUrl))
    .slice(0, maxHashBackfill);

  if (toHash.length > 0 && deadlineMs - Date.now() > 8000) {
    let idx = 0;
    const hashWorker = async () => {
      while (idx < toHash.length && deadlineMs - Date.now() > 6000) {
        const item = toHash[idx++];
        const hash = await computeImageDHash(item.imageUrl, Math.min(4500, deadlineMs - Date.now() - 3000));
        if (hash) {
          item.imageHash = hash;
          summary.hashed++;
          if (!dryRun) {
            await db
              .update(newsArticlesTable)
              .set({ imageHash: hash })
              .where(eq(newsArticlesTable.id, item.id));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, toHash.length) }, hashWorker));
  }

  // 2) Load cached verdicts
  const cachedMap = new Map<string, { sameFact: boolean; reason: string; provider: string }>();
  try {
    const verdictRows = await db.execute<{
      article_a: string;
      article_b: string;
      same_fact: boolean;
      reason: string | null;
      provider: string | null;
    }>(sql`
      SELECT article_a, article_b, same_fact, reason, provider
      FROM news_dedupe_verdicts
      WHERE checked_at >= now() - interval '14 days'
    `);
    for (const v of verdictRows) {
      cachedMap.set(`${v.article_a}|${v.article_b}`, {
        sameFact: Boolean(v.same_fact),
        reason: v.reason || "",
        provider: v.provider || "cache",
      });
    }
  } catch {
    // Continue cleanly if table unavailable
  }

  // 3) Collect candidate pairs within 48h (prioritizing pending held articles FIRST!)
  const pairs: Array<{
    a: typeof rows[number];
    b: typeof rows[number];
    samePhoto: boolean;
    titleSim: number;
    hasPending: boolean;
  }> = [];

  for (let i = 0; i < rows.length; i++) {
    const a = rows[i];
    const ta = new Date(a.publishedAt).getTime();
    for (let j = i + 1; j < rows.length; j++) {
      const b = rows[j];
      const hasPending = Boolean(a.dedupePendingSince || b.dedupePendingSince);
      if (onlyPending && !hasPending) continue;
      const tb = new Date(b.publishedAt).getTime();
      if (Math.abs(ta - tb) > 48 * 60 * 60 * 1000) continue;
      const check = areDedupeCandidates(a, b);
      if (check.candidate) {
        pairs.push({ a, b, samePhoto: check.samePhoto, titleSim: check.titleSim, hasPending });
      }
    }
  }

  pairs.sort(
    (x, y) =>
      Number(y.hasPending) - Number(x.hasPending) ||
      Number(y.samePhoto) - Number(x.samePhoto) ||
      y.titleSim - x.titleSim
  );
  summary.candidates = pairs.length;

  const hiddenIds = new Set<string>();
  const deferredPendingIds = new Set<string>();
  const toCheck: typeof pairs = [];

  const applyVerdict = async (
    pair: typeof pairs[number],
    verdict: { sameFact: boolean; reason: string; provider: string }
  ) => {
    if (!verdict.sameFact) return;
    if (hiddenIds.has(pair.a.id) || hiddenIds.has(pair.b.id)) return;
    const { canonical, duplicate } = pickCanonicalArticle(pair.a, pair.b);
    hiddenIds.add(duplicate.id);
    if (!dryRun) {
      await db
        .update(newsArticlesTable)
        .set({ duplicateOfId: canonical.id, dedupePendingSince: null })
        .where(and(eq(newsArticlesTable.id, duplicate.id), isNull(newsArticlesTable.duplicateOfId)));
    }
    summary.hidden.push({
      canonicalId: canonical.id,
      canonicalTitle: canonical.title,
      canonicalSource: canonical.source,
      duplicateId: duplicate.id,
      duplicateTitle: duplicate.title,
      duplicateSource: duplicate.source,
      samePhoto: pair.samePhoto,
      titleSim: Math.round(pair.titleSim * 100) / 100,
      provider: verdict.provider,
      reason: verdict.reason,
    });
  };

  for (const pair of pairs) {
    if (hiddenIds.has(pair.a.id) || hiddenIds.has(pair.b.id)) continue;
    const [idA, idB] = orderedPair(pair.a.id, pair.b.id);
    const cacheKey = `${idA}|${idB}`;
    const verdict = cachedMap.get(cacheKey);
    if (verdict) {
      summary.cachedHits++;
      await applyVerdict(pair, verdict);
    } else if (toCheck.length < maxPairs) {
      toCheck.push(pair);
    } else {
      if (pair.a.dedupePendingSince) deferredPendingIds.add(pair.a.id);
      if (pair.b.dedupePendingSince) deferredPendingIds.add(pair.b.id);
    }
  }

  // Batch up to DEDUPE_BATCH_SIZE (5) uncached pairs per AI request
  for (let start = 0; start < toCheck.length; start += DEDUPE_BATCH_SIZE) {
    const chunk = toCheck.slice(start, start + DEDUPE_BATCH_SIZE).filter(
      (p) => !hiddenIds.has(p.a.id) && !hiddenIds.has(p.b.id)
    );
    if (chunk.length === 0) continue;

    if (deadlineMs - Date.now() < 5_000) {
      for (const rest of toCheck.slice(start)) {
        if (rest.a.dedupePendingSince) deferredPendingIds.add(rest.a.id);
        if (rest.b.dedupePendingSince) deferredPendingIds.add(rest.b.id);
      }
      break;
    }

    summary.aiChecks += chunk.length;
    const batchRes = await confirmSameFactBatchWithAI(chunk, { deadlineMs });

    for (let i = 0; i < chunk.length; i++) {
      const pair = chunk[i];
      const aiRes = batchRes.get(i + 1);
      if (!aiRes) {
        summary.aiFailures++;
        if (pair.a.dedupePendingSince) deferredPendingIds.add(pair.a.id);
        if (pair.b.dedupePendingSince) deferredPendingIds.add(pair.b.id);
        continue; // Fail-open: do NOT hide and do NOT cache
      }
      const [idA, idB] = orderedPair(pair.a.id, pair.b.id);
      const verdict = { sameFact: aiRes.sameFact, reason: aiRes.reason, provider: aiRes.provider };
      cachedMap.set(`${idA}|${idB}`, verdict);
      if (!dryRun) {
        await db.execute(sql`
          INSERT INTO news_dedupe_verdicts (article_a, article_b, same_fact, same_photo, title_sim, provider, reason)
          VALUES (${idA}, ${idB}, ${aiRes.sameFact}, ${pair.samePhoto}, ${pair.titleSim}, ${aiRes.provider}, ${aiRes.reason})
          ON CONFLICT (article_a, article_b) DO NOTHING
        `);
      }
      await applyVerdict(pair, verdict);
    }
  }

  // 4) Release cleared pending articles OR expired pending articles (>= 15 min fail-open)
  const expireCutoffMs = Date.now() - maxHoldMinutes * 60 * 1000;
  for (const p of pendingRows) {
    if (hiddenIds.has(p.id)) continue;
    const pendingSinceMs = new Date(p.dedupePendingSince!).getTime();
    if (!deferredPendingIds.has(p.id) || pendingSinceMs <= expireCutoffMs) {
      if (!dryRun) {
        await db
          .update(newsArticlesTable)
          .set({ dedupePendingSince: null })
          .where(eq(newsArticlesTable.id, p.id));
      }
      summary.released++;
    } else {
      summary.deferred++;
    }
  }

  summary.durationMs = Date.now() - startedAt;
  return summary;
}
