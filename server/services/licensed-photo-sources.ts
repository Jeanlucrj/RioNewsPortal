import type { PhotoCredit } from "../../shared/schema.js";
import { verifyMediaWithVision } from "./media-vision-guard.js";
import { compatibleClip } from "./editorial-media.js";
import { normalizeImageKey } from "./stock-image-service.js";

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

export const NEUTRAL_BRAND_IMAGE_URL = "https://olacarioca.com.br/og-default.png";
export const USER_AGENT = "OlaCarioca/1.0 (https://olacarioca.com.br)";

export interface LicensedPhotoCandidate {
  url: string;
  alt: string;
  credit: PhotoCredit;
  source: PhotoCredit["source"];
  query: string;
}

const FORBIDDEN_CREDIT_RE =
  /\b(direitos reservados|divulga[çc][ãa]o|riotur|cbf|globo|ge\.globo|g1|folhapress|estad[ãa]o|reuters|afp|associated press|getty|shutterstock|alamy|google|instagram|facebook|twitter|x\.com|tiktok|youtube|flamengo|fluminense|vasco|botafogo|assessoria)\b/i;

const CRIME_TOPIC_RE =
  /\b(crime|homic[íi]dio|assassinat|executad|balead|tiroteio|mort[eo]|morre|preso|pris[ãa]o|detido|apreend|fuzil|granada|coca[íi]na|droga|tr[áa]fico|roubo|assalto|agredid|agress[ãa]o|suspeito)\b/i;

function stripHtml(input: string): string {
  return String(input || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function isCrimeArticle(article: { title?: string; description?: string }): boolean {
  return CRIME_TOPIC_RE.test(`${article.title || ""} ${article.description || ""}`);
}

export function isForbiddenPhotoSource(text: string): boolean {
  return FORBIDDEN_CREDIT_RE.test(stripHtml(text || ""));
}

export function formatPhotoCredit(credit: Omit<PhotoCredit, "creditLine">): string {
  const prefix = credit.isArchive ? "Foto de arquivo · " : "Foto: ";
  const base = `${prefix}${credit.author}/${credit.source}`;
  if (credit.source === "Wikimedia Commons" && credit.license) {
    return `${base} (${credit.license})`;
  }
  return base;
}

/**
 * Validates Agência Brasil credit strictly:
 * MUST match "<Photographer Name>/Agência Brasil" and MUST NOT contain
 * "direitos reservados", "divulgação", or any forbidden agency/club/network.
 */
export function validateAgenciaBrasilCredit(
  rawCredit: string,
  captionOrTitle = ""
): { ok: boolean; author?: string; reason?: string } {
  const cleaned = stripHtml(rawCredit);
  if (!cleaned) {
    return { ok: false, reason: "Crédito ausente." };
  }
  if (isForbiddenPhotoSource(cleaned) || isForbiddenPhotoSource(captionOrTitle)) {
    return { ok: false, reason: "Foto com direitos reservados, divulgação ou fonte proibida." };
  }
  const match = cleaned.match(/^(?:foto\s*:\s*)?([^/]{3,80}?)\s*\/\s*ag[êe]ncia brasil$/i);
  if (!match?.[1]) {
    return { ok: false, reason: `Crédito fora do padrão "Nome/Agência Brasil": "${cleaned}"` };
  }
  const rawAuthor = match[1]
    .replace(/^.*?\bfoto\s*:\s*/i, "")
    .replace(/^.*?\(/, "")
    .replace(/^.*?[.;]\s*/, "")
    .trim()
    .replace(/\s+/g, " ");
  const author = rawAuthor;
  if (!author || author.length < 3 || /^ag[êe]ncia brasil$/i.test(author) || /^arquivo$/i.test(author)) {
    return { ok: false, reason: "Nome do fotógrafo inválido." };
  }
  if (isForbiddenPhotoSource(author)) {
    return { ok: false, reason: "Autor/crédito proibido." };
  }
  return { ok: true, author };
}

/**
 * Validates Wikimedia Commons license strictly:
 * Accepts ONLY Public domain, CC0, CC BY, CC BY-SA (rejects NC, ND, missing license, missing author).
 */
export function validateWikimediaLicense(
  licenseShortName?: string | null,
  licenseUrl?: string | null,
  rawArtist?: string | null
): { ok: boolean; author?: string; license?: string; licenseUrl?: string; reason?: string } {
  const license = stripHtml(licenseShortName || "");
  const artist = stripHtml(rawArtist || "")
    .replace(/^No machine-readable author provided\.\s*/i, "")
    .replace(/\s*assumed\s*\(based on copyright claims\)\.?$/i, "")
    .trim()
    .slice(0, 90);
  const url = String(licenseUrl || "").trim();

  if (!artist || artist.length < 2) {
    return { ok: false, reason: "Autor ausente no Wikimedia Commons." };
  }
  if (isForbiddenPhotoSource(artist)) {
    return { ok: false, reason: `Autor/fonte proibida no Wikimedia: "${artist}"` };
  }
  if (!license) {
    return { ok: false, reason: "Licença ausente no Wikimedia Commons." };
  }
  if (/\b(nc|nd|non[- ]?commercial|no[- ]?derivatives|copyrighted|fair use|all rights reserved)\b/i.test(license)) {
    return { ok: false, reason: `Licença não permitida: "${license}"` };
  }

  const isPD = /^(public domain|pd(-[\w.]+)?)$/i.test(license) || /^pd\b/i.test(license);
  const isCC0 = /^cc0\b/i.test(license);
  const isCCBY = /^cc[- ]by(\s*\d\.\d)?(\s+[a-z]{2})?$/i.test(license);
  const isCCBYSA = /^cc[- ]by[- ]sa(\s*\d\.\d)?(\s+[a-z]{2})?$/i.test(license);

  if (!isPD && !isCC0 && !isCCBY && !isCCBYSA) {
    return { ok: false, reason: `Licença fora das aceitas (PD, CC0, CC BY, CC BY-SA): "${license}"` };
  }

  const fallbackLicenseUrl = isCC0
    ? "https://creativecommons.org/publicdomain/zero/1.0/"
    : isPD
      ? "https://creativecommons.org/publicdomain/mark/1.0/"
      : "";
  const finalUrl = /^https:\/\//i.test(url) ? url : fallbackLicenseUrl;

  if ((isCCBY || isCCBYSA) && !finalUrl) {
    return { ok: false, reason: "Link da licença CC ausente." };
  }

  return { ok: true, author: artist, license, licenseUrl: finalUrl || undefined };
}

/**
 * Gate ensuring NO photo (except the neutral Olá Carioca brand card) is ever saved/published
 * without confirmed author, allowed source, and valid license metadata (for Wikimedia).
 */
export function canPublishPhotoWithCredit(
  imageUrl?: string | null,
  credit?: PhotoCredit | null
): boolean {
  if (!imageUrl) return false;
  if (imageUrl === NEUTRAL_BRAND_IMAGE_URL) return true;
  if (/pixabay\.com\/get\//i.test(imageUrl)) return false;
  if (!credit) return false;
  if (!credit.author || credit.author.trim().length < 2) return false;
  if (isForbiddenPhotoSource(credit.author) || isForbiddenPhotoSource(credit.creditLine)) return false;
  if (credit.source === "Agência Brasil") {
    return validateAgenciaBrasilCredit(`${credit.author}/Agência Brasil`).ok;
  }
  if (credit.source === "Wikimedia Commons") {
    return validateWikimediaLicense(credit.license, credit.licenseUrl, credit.author).ok;
  }
  if (credit.source === "Pexels") {
    return Boolean(credit.creditLine && credit.creditLine.includes("Pexels"));
  }
  return false;
}

const RIO_PLACES: ReadonlyArray<{ re: RegExp; label: string; isNiteroi?: boolean; isBeach?: boolean }> = [
  { re: /\bniteroi\b/, label: "Niterói", isNiteroi: true },
  { re: /\bicarai\b/, label: "Praia de Icaraí Niterói", isNiteroi: true, isBeach: true },
  { re: /\bcamboinhas\b/, label: "Camboinhas Niterói", isNiteroi: true, isBeach: true },
  { re: /\bcaminho niemeyer\b/, label: "Caminho Niemeyer Niterói", isNiteroi: true },
  { re: /\bsao goncalo\b/, label: "São Gonçalo RJ" },
  { re: /\bmarica\b/, label: "Maricá RJ" },
  { re: /\bitaborai\b/, label: "Itaboraí RJ" },
  { re: /\brio bonito\b/, label: "Rio Bonito RJ" },
  { re: /\btangua\b/, label: "Tanguá RJ" },
  { re: /\bipanema\b/, label: "Ipanema", isBeach: true },
  { re: /\bcopacabana\b/, label: "Copacabana", isBeach: true },
  { re: /\bleblon\b/, label: "Leblon", isBeach: true },
  { re: /\bbarra da tijuca\b/, label: "Barra da Tijuca", isBeach: true },
  { re: /\brecreio\b/, label: "Recreio dos Bandeirantes", isBeach: true },
  { re: /\bmaracana\b/, label: "Maracanã" },
  { re: /\bnilton santos\b|\bengenhao\b/, label: "Estádio Nilton Santos" },
  { re: /\bsao januario\b/, label: "São Januário" },
  { re: /\bvila isabel\b/, label: "Vila Isabel" },
  { re: /\bmeier\b/, label: "Méier" },
  { re: /\btijuca\b/, label: "Tijuca" },
  { re: /\blapa\b/, label: "Lapa" },
  { re: /\bmadureira\b/, label: "Madureira" },
  { re: /\bbotafogo\b/, label: "Botafogo" },
  { re: /\bgaleao\b/, label: "Aeroporto Internacional do Galeão" },
  { re: /\bsantos dumont\b/, label: "Aeroporto Santos Dumont" },
  { re: /\bcentro do rio\b|\bcinelandia\b|\blargo da carioca\b/, label: "Centro Rio de Janeiro" },
  { re: /\bbr[- ]?101\b/, label: "BR-101 Rio de Janeiro" },
];

/**
 * Extracts cited RJ neighborhood/city fallback queries (used when AI query generation
 * fails AND as the last-resort archive place photo before falling back to og-default.png).
 */
export function buildPlaceFallbackQueries(article: {
  title: string;
  description?: string;
}): { pt: string[]; en: string[]; placeLabel: string | null } {
  const norm = `${article.title || ""} ${article.description || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const hit = RIO_PLACES.find((p) => p.re.test(norm));
  if (hit) {
    if (hit.isNiteroi) {
      return {
        pt: [`${hit.label}`, "Niterói RJ", "Niterói centro rua"],
        en: ["niteroi guanabara bay brazil", "niteroi city street"],
        placeLabel: hit.label,
      };
    }
    if (hit.isBeach) {
      return {
        pt: [`${hit.label} Rio de Janeiro rua`, `${hit.label} Rio de Janeiro praia`, `${hit.label} Rio de Janeiro`],
        en: [`${hit.label.toLowerCase()} rio de janeiro street`, `${hit.label.toLowerCase()} rio de janeiro`],
        placeLabel: hit.label,
      };
    }
    return {
      pt: [`${hit.label} Rio de Janeiro`, `${hit.label} Rio de Janeiro rua`, `${hit.label} Rio de Janeiro centro`],
      en: [`${hit.label.toLowerCase()} rio de janeiro`, "rio de janeiro street daytime"],
      placeLabel: hit.label,
    };
  }

  return {
    pt: ["Rio de Janeiro rua centro", "Rio de Janeiro cidade"],
    en: ["rio de janeiro street city", "brazil urban street"],
    placeLabel: null,
  };
}

/**
 * Pure THEMATIC PT + EN queries by general editorial subject ONLY.
 * NO article titles, NO people names, NO "first 5 words of title", NO "newspaper journalism desk".
 */
export function buildLicensedPhotoQueries(article: {
  title: string;
  description?: string;
  category?: string;
}): { pt: string[]; en: string[] } {
  const norm = `${article.title || ""} ${article.description || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const cat = (article.category || "").toLowerCase();

  if (/\bmaracana\b/.test(norm)) {
    return {
      pt: ["Maracanã estádio Rio de Janeiro", "Maracanã"],
      en: ["maracana stadium rio de janeiro"],
    };
  }
  if (/\bnilton santos\b|\bengenhao\b/.test(norm)) {
    return {
      pt: ["Estádio Nilton Santos Rio", "Estádio Nilton Santos"],
      en: ["nilton santos stadium rio de janeiro"],
    };
  }
  if (/\bsao januario\b/.test(norm)) {
    return {
      pt: ["Estádio São Januário", "São Januário Rio de Janeiro"],
      en: ["sao januario stadium rio"],
    };
  }
  if (/\bcaminho niemeyer\b/.test(norm)) {
    return {
      pt: ["Caminho Niemeyer Niterói", "MAC Niterói"],
      en: ["niteroi contemporary art museum"],
    };
  }
  if (/\bbr[- ]?101\b/.test(norm)) {
    return {
      pt: ["BR-101 Rio de Janeiro rodovia", "Rodovia BR-101"],
      en: ["highway road green mountains brazil"],
    };
  }
  if (/\bcarnaval\b/.test(norm)) {
    return {
      pt: ["Carnaval Rio de Janeiro Sapucaí", "Sambódromo Marquês de Sapucaí"],
      en: ["rio de janeiro carnival samba"],
    };
  }
  if (/\breveillon\b|\bano[- ]novo\b/.test(norm) && !/\btransito|cet[- ]rio|interdic|seguranca|apreend\b/.test(norm)) {
    return {
      pt: ["Réveillon Copacabana fogos", "fogos Copacabana"],
      en: ["fireworks beach night rio de janeiro"],
    };
  }
  if (/\bbasquete|basketball|nbb|nba\b/.test(norm)) {
    return {
      pt: ["basquete quadra cesta", "bola de basquete"],
      en: ["basketball hoop indoor court", "basketball ball court"],
    };
  }
  if (/\bfutebol|brasileirao|copinha|libertadores|gols?|zagueiro|atacante|goleiro|serie\s+[abcd]\b/.test(norm)) {
    return {
      pt: ["bola futebol gramado estádio", "campo de futebol vazio"],
      en: ["soccer ball green grass", "soccer goal net stadium"],
    };
  }
  if (/\btransito|cet[- ]rio|interdic|faixas? reversive|onibus|metro|brt\b/.test(norm)) {
    return {
      pt: ["trânsito avenida carros Rio de Janeiro", "operação de trânsito urbana"],
      en: ["city traffic avenue cars", "urban bus street"],
    };
  }
  if (/\blixo|coleta de lixo|gari|entulho|residuos?\b/.test(norm)) {
    return {
      pt: ["coleta de lixo urbana", "acúmulo de lixo rua"],
      en: ["garbage bags street sidewalk", "garbage truck collection"],
    };
  }
  if (/\bsaude|hospital|hemodialise|clinica|vacina|sus|upa\b/.test(norm)) {
    return {
      pt: ["atendimento hospitalar equipamento", "hospital público saúde"],
      en: ["hospital medical room equipment", "clinic health care"],
    };
  }
  if (/\bpolicia|preso|prisao|detido|apreend|droga|cocaina|fuzil|homicidio|crime|assalto\b/.test(norm)) {
    return {
      pt: ["operação policial viatura noite", "polícia segurança pública"],
      en: ["emergency flashing lights night", "police beacon light dark"],
    };
  }
  if (/\bfilme|cinema|cineasta|streaming|thriller|estreia nos cinemas\b/.test(norm)) {
    return {
      pt: ["sala de cinema poltronas", "cinema projeção"],
      en: ["empty cinema seats dark", "movie theater screen"],
    };
  }
  if (/\bshow|concert|festival de musica|palco\b/.test(norm) || cat === "shows") {
    return {
      pt: ["palco show luzes noite", "show ao vivo plateia"],
      en: ["concert stage lights night", "live music crowd stage"],
    };
  }
  if (/\bsuco|restaurante|culinaria|gastronomia|prato|cafe|padaria\b/.test(norm) || cat === "gastronomia") {
    return {
      pt: ["gastronomia mesa prato", "cozinha restaurante"],
      en: ["restaurant food table", "fresh drink glass"],
    };
  }
  if (/\beua|estados unidos|trump|congresso americano|washington\b/.test(norm) && !/\bira\b|\bcuba\b/.test(norm)) {
    return {
      pt: ["Capitólio Estados Unidos Washington", "Congresso dos Estados Unidos"],
      en: ["us capitol building washington dc"],
    };
  }
  if (/\bira\b|\bteera\b|\biran\b/.test(norm)) {
    return {
      pt: ["Teerã Irã cidade", "Irã bandeira diplomacia"],
      en: ["tehran iran skyline night", "iran flag diplomacy"],
    };
  }
  if (/\bisrael|netanyahu|jerusalem\b/.test(norm)) {
    return {
      pt: ["Jerusalém Israel", "Israel cidade"],
      en: ["jerusalem skyline dusk", "jerusalem old city"],
    };
  }
  if (/\bcuba|havana\b/.test(norm)) {
    return {
      pt: ["Havana Cuba", "bandeira de Cuba"],
      en: ["havana cuba coast", "havana street cuba"],
    };
  }
  if (/\bhezbollah|libano|beirute\b/.test(norm)) {
    return {
      pt: ["Beirute Líbano", "Líbano cidade"],
      en: ["beirut lebanon city"],
    };
  }

  // Fallback by cited RJ neighborhood/city + street/beach/center (never first 5 title words or "newspaper desk")
  const place = buildPlaceFallbackQueries(article);
  return { pt: place.pt, en: place.en };
}

/**
 * Generates 4 concise PT + 4 EN photo search queries (subject, object, place)
 * using the centralized AI order: Groq -> Cloudflare -> Gemini.
 * Varies search angles when `attemptNumber > 0`.
 */
export async function generateLicensedPhotoQueriesWithAI(
  article: { title: string; description?: string; category?: string },
  options?: { deadlineMs?: number; attemptNumber?: number }
): Promise<{ pt: string[]; en: string[] } | null> {
  const deadlineMs = options?.deadlineMs ?? Date.now() + 18_000;
  if (deadlineMs - Date.now() < 3_000) return null;

  const attempt = Math.max(0, options?.attemptNumber ?? 0);
  const varyNote =
    attempt > 0
      ? `\nTentativa #${attempt + 1}: gere buscas DIFERENTES e mais amplas sobre o assunto/objeto/local (evite repetir os termos mais óbvios da primeira tentativa).`
      : "";

  const system =
    'Você é editor de fotografia jornalística. Responda APENAS JSON válido: {"pt":["...","...","...","..."],"en":["...","...","...","..."]}.';
  const prompt = `Crie 4 buscas curtas em PORTUGUÊS (para Agência Brasil e Wikimedia Commons) e 4 buscas curtas em INGLÊS (para Pexels) para ilustrar a matéria abaixo.

Título: ${article.title}
Lead: ${(article.description || "").slice(0, 260)}
Categoria: ${article.category || "geral"}${varyNote}

Regras:
- Cada busca deve ter 2 a 5 palavras concretas: assunto, objeto ou lugar citado.
- PROIBIDO termos genéricos como "newspaper", "journalism desk", "notebook", "breaking news".
- Se a matéria citar bairro/cidade do Brasil (ex.: Ipanema, Copacabana, Niterói, Méier, Vila Isabel), inclua buscas do lugar + rua/praia/prédio.
- Em matéria de crime/morte, use cenas neutras (local, fachada, viatura/giroflex sem identificar país estrangeiro), nunca rostos de desconhecidos.`;

  const cfOk = Boolean(getCloudflareConfig()) && (await isCloudflareBudgetAvailable("video-text"));
  const order = selectProviderOrder({
    hasGroq: Boolean(process.env.GROQ_API_KEY),
    hasCloudflare: cfOk,
    hasGemini: Boolean(process.env.GEMINI_API_KEY),
    cloudflareNeuronsToday: cfOk ? 0 : 9500,
    purpose: "video-text",
  });

  const parseResult = (raw: string): { pt: string[]; en: string[] } | null => {
    try {
      const cleaned = extractJsonString(raw);
      if (!cleaned) return null;
      const obj = JSON.parse(cleaned) as { pt?: unknown; en?: unknown };
      const cleanArr = (val: unknown) =>
        Array.isArray(val)
          ? Array.from(
              new Set(
                val
                  .map((q) => String(q || "").trim())
                  .filter((q) => q.length >= 3 && q.length <= 60 && !/newspaper|journalism desk|notebook/i.test(q))
              )
            ).slice(0, 4)
          : [];
      const pt = cleanArr(obj.pt);
      const en = cleanArr(obj.en);
      return pt.length > 0 || en.length > 0 ? { pt, en } : null;
    } catch {
      return null;
    }
  };

  for (const provider of order) {
    const left = deadlineMs - Date.now();
    if (left < 2_500) break;

    if (provider === "groq") {
      const models = Array.from(new Set([process.env.GROQ_FAST_MODEL || "openai/gpt-oss-20b", "openai/gpt-oss-120b"]));
      for (const model of models) {
        if (await isGroqModelCoolingDown(model)) continue;
        const tLeft = deadlineMs - Date.now();
        if (tLeft < 2_500) break;
        try {
          const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            signal: AbortSignal.timeout(Math.min(7_500, tLeft)),
            headers: {
              Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model,
              temperature: attempt > 0 ? 0.4 : 0.15,
              max_tokens: 350,
              reasoning_effort: "low",
              response_format: { type: "json_object" },
              messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
            }),
          });
          if (r.ok) {
            const j: any = await r.json();
            const parsed = parseResult(j?.choices?.[0]?.message?.content || "");
            if (parsed) {
              await recordAICall("groq", model, "video-text", true);
              return parsed;
            }
            await recordAICall("groq", model, "video-text", false);
          } else {
            const eb = await r.text().catch(() => "");
            await recordAICall("groq", model, "video-text", false);
            if (r.status === 429) await recordGroqModelCooldown(model, r.headers.get("retry-after"), 429, eb);
          }
        } catch {
          await recordAICall("groq", model, "video-text", false);
        }
      }
      continue;
    }

    if (provider === "cloudflare") {
      const cfOut = await callCloudflareText({
        purpose: "video-text",
        temperature: attempt > 0 ? 0.4 : 0.15,
        maxTokens: 320,
        timeoutMs: Math.min(8_000, left),
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      });
      const parsed = cfOut ? parseResult(cfOut.content) : null;
      if (parsed) return parsed;
      continue;
    }

    if (provider === "gemini") {
      try {
        const raw = await geminiJson(prompt, system);
        const parsed = parseResult(raw);
        await recordAICall("gemini", process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "video-text", Boolean(parsed));
        if (parsed) return parsed;
      } catch {
        await recordAICall("gemini", process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "video-text", false);
      }
    }
  }
  return null;
}

function rotateArray<T>(items: T[], offset: number): T[] {
  if (items.length <= 1 || offset <= 0) return items;
  const k = offset % items.length;
  return [...items.slice(k), ...items.slice(0, k)];
}

async function fetchWithRetry(url: string, init: RequestInit = {}, attempts = 2): Promise<Response> {
  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fetch(url, {
        ...init,
        signal: init.signal || AbortSignal.timeout(9000),
        headers: { "User-Agent": USER_AGENT, ...(init.headers || {}) },
      });
    } catch (err) {
      lastErr = err;
      if (i < attempts) await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
  throw lastErr;
}

/**
 * 1) Agência Brasil (agenciabrasil.ebc.com.br/fotos)
 * Strictly validates photographer credit format "Nome/Agência Brasil".
 */
export async function searchAgenciaBrasilPhotos(
  query: string,
  usedKeys: Set<string>,
  limit = 6
): Promise<LicensedPhotoCandidate[]> {
  try {
    const searchUrl = `https://agenciabrasil.ebc.com.br/search?term=${encodeURIComponent(query)}&type=foto`;
    const res = await fetchWithRetry(searchUrl);
    if (!res.ok) return [];
    const html = await res.text();
    const rawLinks = Array.from(
      new Set(
        Array.from(html.matchAll(/href="((?:https:\/\/agenciabrasil\.ebc\.com\.br)?\/foto\/[^"]+)"/gi)).map((m) =>
          m[1].startsWith("http") ? m[1] : `https://agenciabrasil.ebc.com.br${m[1]}`
        )
      )
    ).slice(0, Math.min(limit * 2, 10));

    const results: LicensedPhotoCandidate[] = [];
    for (const pageUrl of rawLinks) {
      if (results.length >= limit) break;
      try {
        const pRes = await fetchWithRetry(pageUrl);
        if (!pRes.ok) continue;
        const pHtml = await pRes.text();
        const ogImg = pHtml.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1];
        const ogTitle = stripHtml(pHtml.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1] || "");
        if (!ogImg || !/^https:\/\/imagens\.ebc\.com\.br\//i.test(ogImg)) continue;
        if (usedKeys.has(normalizeImageKey(ogImg))) continue;

        // Extract photographer credit strictly from meta/caption/credit elements (NOT site footer!)
        const creditMatch = pHtml.match(/(?:Foto\s*:\s*|\()([A-ZÀ-Ú][A-Za-zÀ-ÿ.'’ -]{2,50}\/\s*Ag[êe]ncia Brasil)/i)
          || pHtml.match(/title="([A-ZÀ-Ú][A-Za-zÀ-ÿ.'’ -]{2,50}\/\s*Ag[êe]ncia Brasil)"/i);
        const rawCredit = creditMatch?.[1] || "";
        const validation = validateAgenciaBrasilCredit(rawCredit, ogTitle);
        if (!validation.ok || !validation.author) continue;

        const baseCredit = {
          author: validation.author,
          source: "Agência Brasil" as const,
          sourceUrl: pageUrl,
          isArchive: true,
        };
        const credit: PhotoCredit = {
          ...baseCredit,
          creditLine: formatPhotoCredit(baseCredit),
        };
        if (!canPublishPhotoWithCredit(ogImg, credit)) continue;

        results.push({
          url: ogImg,
          alt: ogTitle,
          credit,
          source: "Agência Brasil",
          query,
        });
      } catch {
        // Skip unreachable detail page
      }
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * 2) Wikimedia Commons (official API)
 * Strictly validates license (PD, CC0, CC BY, CC BY-SA) and non-empty artist.
 */
export async function searchWikimediaCommonsPhotos(
  query: string,
  usedKeys: Set<string>,
  limit = 6
): Promise<LicensedPhotoCandidate[]> {
  try {
    const sUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&list=search` +
      `&srsearch=${encodeURIComponent(query)}&srnamespace=6&srlimit=${Math.min(limit * 2, 12)}&format=json`;
    const sRes = await fetchWithRetry(sUrl);
    if (!sRes.ok) return [];
    const sJson = (await sRes.json()) as { query?: { search?: Array<{ title?: string }> } };
    const titles = (sJson.query?.search || [])
      .map((item) => item.title || "")
      .filter((t) => /\.(jpe?g|png|webp)$/i.test(t));
    if (titles.length === 0) return [];

    const iUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.join("|"))}` +
      `&prop=imageinfo&iiprop=url|extmetadata|size|mime&iiurlwidth=1280&format=json`;
    const iRes = await fetchWithRetry(iUrl);
    if (!iRes.ok) return [];
    const iJson = (await iRes.json()) as { query?: { pages?: Record<string, any> } };
    const pages = Object.values(iJson.query?.pages || {}) as any[];

    const results: LicensedPhotoCandidate[] = [];
    for (const p of pages) {
      if (results.length >= limit) break;
      const info = p.imageinfo?.[0];
      if (!info) continue;
      const mime = String(info.mime || "").toLowerCase();
      if (!/^image\/(jpeg|png|webp)$/.test(mime)) continue;
      const w = Number(info.width || 0);
      const h = Number(info.height || 0);
      if (w < 800 || h < 450 || w < h) continue;
      const imgUrl = String(info.thumburl || info.url || "").trim();
      if (!/^https:\/\//i.test(imgUrl) || usedKeys.has(normalizeImageKey(imgUrl))) continue;

      const ext = info.extmetadata || {};
      const lic = validateWikimediaLicense(
        ext.LicenseShortName?.value,
        ext.LicenseUrl?.value,
        ext.Artist?.value
      );
      if (!lic.ok || !lic.author || !lic.license) continue;

      const desc = stripHtml(ext.ImageDescription?.value || p.title || "").slice(0, 180);
      if (isForbiddenPhotoSource(desc)) continue;

      const pageUrl = `https://commons.wikimedia.org/wiki/${encodeURIComponent(String(p.title || "").replace(/ /g, "_"))}`;
      const baseCredit = {
        author: lic.author,
        source: "Wikimedia Commons" as const,
        license: lic.license,
        licenseUrl: lic.licenseUrl,
        sourceUrl: pageUrl,
        isArchive: true,
      };
      const credit: PhotoCredit = {
        ...baseCredit,
        creditLine: formatPhotoCredit(baseCredit),
      };
      if (!canPublishPhotoWithCredit(imgUrl, credit)) continue;

      results.push({
        url: imgUrl,
        alt: desc || String(p.title || ""),
        credit,
        source: "Wikimedia Commons",
        query,
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * 3) Pexels fallback (only used if Agência Brasil and Wikimedia Commons return no approved photo).
 * Always attaches photographer credit. Never uses expiring pixabay.com/get/* links.
 */
export async function searchPexelsLicensedPhotos(
  query: string,
  usedKeys: Set<string>,
  limit = 6
): Promise<LicensedPhotoCandidate[]> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return [];
  try {
    const resp = await fetchWithRetry(
      `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=10&page=1&orientation=landscape`,
      { headers: { Authorization: key } }
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      photos?: Array<{
        url?: string;
        photographer?: string;
        alt?: string;
        width?: number;
        height?: number;
        src?: { large2x?: string; large?: string };
      }>;
    };
    const results: LicensedPhotoCandidate[] = [];
    for (const p of data.photos || []) {
      if (results.length >= limit) break;
      const imgUrl = p.src?.large2x || p.src?.large || "";
      const author = stripHtml(p.photographer || "");
      if (!imgUrl || !author || (p.width ?? 0) < (p.height ?? 0)) continue;
      if (/pixabay\.com\/get\//i.test(imgUrl) || usedKeys.has(normalizeImageKey(imgUrl))) continue;

      const baseCredit = {
        author,
        source: "Pexels" as const,
        sourceUrl: p.url,
        isArchive: true,
      };
      const credit: PhotoCredit = {
        ...baseCredit,
        creditLine: formatPhotoCredit(baseCredit),
      };
      if (!canPublishPhotoWithCredit(imgUrl, credit)) continue;

      results.push({
        url: imgUrl,
        alt: stripHtml(p.alt || ""),
        credit,
        source: "Pexels",
        query,
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Unified priority photo selector for Redação:
 *   1. Agência Brasil ("Nome/Agência Brasil" only)
 *   2. Wikimedia Commons (PD, CC0, CC BY, CC BY-SA only)
 *   3. Pexels (with photographer credit — never pixabay.com/get/*)
 *   4. Neutral Olá Carioca art (never blocks publishing)
 *
 * Every candidate MUST pass vision AI (matchesSubject=true, placeOk=true, score>=8)
 * and credit validation before being returned.
 */
export async function selectLicensedPhotoWithAI(input: {
  title: string;
  description: string;
  category: string;
  usedImageUrls?: string[];
  enQueries?: string[];
  ptQueries?: string[];
  attemptNumber?: number;
  deadlineMs?: number;
  skipAIQueries?: boolean;
}): Promise<{
  imageUrl: string;
  credit: PhotoCredit | null;
  source: PhotoCredit["source"];
  visionScore?: number;
  visionReason?: string;
}> {
  const usedKeys = new Set<string>(
    (input.usedImageUrls || []).map((u) => normalizeImageKey(u)).filter(Boolean)
  );
  const attemptNumber = Math.max(0, input.attemptNumber ?? 0);
  const needsAIQueries =
    !input.skipAIQueries &&
    ((input.ptQueries?.length ?? 0) < 2 || (input.enQueries?.length ?? 0) < 2 || attemptNumber > 0);
  const aiQ = needsAIQueries
    ? await generateLicensedPhotoQueriesWithAI(input, { deadlineMs: input.deadlineMs, attemptNumber })
    : null;
  const autoQ = buildLicensedPhotoQueries(input);
  const placeQ = buildPlaceFallbackQueries(input);

  const ptQueries = rotateArray(
    Array.from(new Set([...(aiQ?.pt || []), ...(input.ptQueries || []), ...autoQ.pt])),
    attemptNumber
  ).slice(0, 6);
  const enQueries = rotateArray(
    Array.from(new Set([...(aiQ?.en || []), ...(input.enQueries || []), ...autoQ.en])),
    attemptNumber
  ).slice(0, 6);
  const topic = `${input.title} ${input.description}`;

  const pastDeadline = () => Boolean(input.deadlineMs && Date.now() >= input.deadlineMs);
  const tryCandidates = async (
    candidates: LicensedPhotoCandidate[],
    maxChecks = 4,
    allowPlaceArchive = false
  ) => {
    let checked = 0;
    for (const c of candidates) {
      if (pastDeadline() || checked >= maxChecks) return null;
      if (!canPublishPhotoWithCredit(c.url, c.credit)) continue;
      if (!compatibleClip(topic, c.alt, c.credit.sourceUrl || "")) continue;
      checked++;
      const metaDesc = `${c.alt || ""} ${c.credit.sourceUrl || ""}`.trim();
      const vision = await verifyMediaWithVision(
        c.url,
        { title: input.title, description: input.description, category: input.category },
        "photo",
        { metadataDescription: metaDesc, deadlineMs: input.deadlineMs, allowPlaceArchive }
      );
      if (vision.approved) {
        return {
          imageUrl: c.url,
          credit: c.credit,
          source: c.source,
          visionScore: vision.score,
          visionReason: vision.reason,
        };
      }
      console.log(`🚫 [LicensedPhoto:${c.source}] Reprovada "${input.title.slice(0, 38)}" (nota ${vision.score}/10: ${vision.reason})`);
    }
    return null;
  };

  // 1) Agência Brasil (cap checks so Wikimedia Commons & Pexels always get a turn within 60s)
  let abChecks = 0;
  for (const q of ptQueries) {
    if (pastDeadline() || abChecks >= 4) break;
    const cands = await searchAgenciaBrasilPhotos(q, usedKeys, 4);
    const remaining = Math.max(0, 4 - abChecks);
    const hit = await tryCandidates(cands, remaining);
    if (hit) return hit;
    abChecks += Math.min(cands.length, remaining);
  }

  // 2) Wikimedia Commons (great for RJ neighborhoods & Niterói landmarks)
  let wikiChecks = 0;
  for (const q of ptQueries) {
    if (pastDeadline() || wikiChecks >= 5) break;
    const cands = await searchWikimediaCommonsPhotos(q, usedKeys, 5);
    const remaining = Math.max(0, 5 - wikiChecks);
    const hit = await tryCandidates(cands, remaining);
    if (hit) return hit;
    wikiChecks += Math.min(cands.length, remaining);
  }

  // 3) Pexels fallback
  let pxChecks = 0;
  for (const q of enQueries) {
    if (pastDeadline() || pxChecks >= 5) break;
    const cands = await searchPexelsLicensedPhotos(q, usedKeys, 5);
    const remaining = Math.max(0, 5 - pxChecks);
    const hit = await tryCandidates(cands, remaining);
    if (hit) return hit;
    pxChecks += Math.min(cands.length, remaining);
  }

  // 4) Last resort before og-default.png: licensed archive photo of the cited neighborhood/city
  if (!pastDeadline() && placeQ.placeLabel) {
    const placeArchiveQueries = placeQ.pt.slice(0, 2);
    for (const q of placeArchiveQueries) {
      if (pastDeadline()) break;
      const hitWiki = await tryCandidates(await searchWikimediaCommonsPhotos(q, usedKeys, 5), 3, true);
      if (hitWiki) return hitWiki;
      const hitAb = await tryCandidates(await searchAgenciaBrasilPhotos(q, usedKeys, 3), 2, true);
      if (hitAb) return hitAb;
    }
  }

  // 5) Neutral Olá Carioca brand card (never blocks publishing)
  return {
    imageUrl: NEUTRAL_BRAND_IMAGE_URL,
    credit: {
      author: "Olá Carioca",
      source: "Olá Carioca",
      isArchive: false,
      creditLine: "Arte: Olá Carioca",
    },
    source: "Olá Carioca",
  };
}
