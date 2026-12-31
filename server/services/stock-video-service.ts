import { geminiJson } from "./gemini.js";
import { compatibleClip, hasForeignPlace, localVideoScene, mediaBrief, mediaSelection, mediaPlan } from "./editorial-media.js";
import { verifyMediaWithVision } from "./media-vision-guard.js";
import {
  callCloudflareText,
  computeProviderTimeoutMs,
  extractJsonString,
  getCloudflareConfig,
  isCloudflareBudgetAvailable,
  isGroqModelCoolingDown,
  isVideoRejectedForArticle,
  recordAICall,
  recordGroqModelCooldown,
  recordVideoRejectionForArticle,
  selectProviderOrder,
} from "./ai-provider-guard.js";
import { eq, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { editorialVideos, type NewsArticle } from "../../shared/schema.js";

/**
 * Strict AI Video Director for Redação ("Olá Carioca") publications.
 * - Uses Groq (3-model failover) to design literal English search queries from the reportage.
 * - Searches Pexels Video API (slug descriptions) + Pixabay Video API (tags).
 * - Requires the AI Video Director to confirm genuine visual relevance; otherwise returns videoUrl: null
 *   so the article cleanly keeps its curated cover photo + Ken Burns motion (never an off-topic video).
 * - Persists editorial decisions (approved videos and genuine editorial rejections) in Neon Postgres
 *   (`editorial_videos`). Transient failures (LLM/API/network/HEAD) are NOT persisted so they retry.
 */

export interface EditorialVideoResult {
  videoUrl: string | null;
  posterUrl: string | null;
  provider: "pexels" | "pixabay" | null;
  query: string | null;
  description: string | null;
  matchReason: string | null;
  transientFailure?: boolean;
}

interface StockSearchOutcome {
  candidates: VideoCandidate[];
  failed: boolean;
}

export function clipKey(url: string): string {
  const pexels = url.match(/^https?:\/\/videos\.pexels\.com\/video-files\/(\d+)\//i);
  const pixabay = url.match(/^https?:\/\/cdn\.pixabay\.com\/(?:video|vimeo)\/.*\/(\d+)[_./-]/i);
  return pexels ? "pexels:" + pexels[1] : pixabay ? "pixabay:" + pixabay[1] : url.split(/[?#]/)[0];
}

interface VideoCandidate {
  videoUrl: string;
  posterUrl: string | null;
  frameUrls: string[];
  provider: "pexels" | "pixabay";
  author?: string;
  sourceUrl?: string;
  query: string;
  description: string;
  width: number;
  height: number;
  duration: number;
}

function pickThreeFrames(pictures?: Array<{ picture?: string; nr?: number }>): string[] {
  const urls = (pictures || [])
    .map((p) => (p?.picture || "").trim())
    .filter((u) => /^https:\/\//i.test(u));
  if (urls.length <= 3) return urls;
  return [urls[0], urls[Math.floor(urls.length / 2)], urls[urls.length - 1]];
}

const OTHER_SPORT_RE =
  /\b(volei|volleyball|tenis|tennis|judo|natacao|swimming|basquete|basketball|nbb|nba|handebol|futsal|atletismo|ginastica|mma|boxe|surfe|surf|skate|ciclismo|formula 1|f1|automobilismo|kart|rugby|beisebol|golfe|golf)\b/;

// General club list (never headline/person names) — counts as football ONLY when category === "esportes"
const FOOTBALL_CLUB_RE =
  /\b(flamengo|fluminense|vasco|botafogo|corinthians|palmeiras|sao paulo|santos|gremio|internacional|cruzeiro|atletico|bahia|fortaleza|ceara|bangu|madureira|volta redonda|nova iguacu|portuguesa|bragantino|vitoria|sport|mirassol)\b/;

/**
 * Pure THEMATIC EN + PT fallback queries (specific -> broader) by editorial theme ONLY.
 * NO article titles, NO people names, NO ambiguous standalone triggers (emprestimo,
 * transferencia, tecnico, campeonato, jogador, estadio, diretor, serie, avenida, agua, bar).
 * Returns [] when no clear theme matches, so the AI generates 6 specific EN + PT queries.
 */
export function buildSubjectVideoQueries(article: { title: string; description?: string; category?: string }): string[] {
  const t = `${article.title || ""} ${article.description || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const cat = (article.category || "").toLowerCase();

  // 1. Basquete (antes de futebol; placares típicos >= 10 pontos por lado como "77 a 68")
  if (/\b(basquete|basketball|nbb|nba|\d{2,3}\s*(?:a|x)\s*\d{2,3})\b/.test(t)) {
    return ["basketball ball hoop", "indoor basketball court", "basketball game net", "basquete cesta bola", "quadra de basquete", "basketball dribble"];
  }
  // 2. Outros esportes explicitamente citados NUNCA caem em futebol
  const hasOtherSport = OTHER_SPORT_RE.test(t);
  // 3. Futebol exige contexto claro (ou clube em matéria de esportes), sem outro esporte
  const hasClearFootball =
    /\b(futebol|brasileirao|copinha|libertadores|champions league|copa do brasil|cariocao|serie\s+[abcd]\b|gols?|zagueiro|atacante|goleiro|artilheiro|chuteira|penalti)\b/.test(t) ||
    (cat === "esportes" && FOOTBALL_CLUB_RE.test(t));
  if (!hasOtherSport && hasClearFootball) {
    return ["soccer ball green grass", "soccer goal net close up", "empty soccer pitch grass", "bola futebol gramado", "rede gol futebol", "campo futebol vazio"];
  }
  // 4. Limpeza urbana / lixo
  if (/\b(lixo|coleta de lixo|gari|entulho|residuos?|saneamento)\b/.test(t)) {
    return ["garbage bags street", "garbage truck collection", "urban waste bins", "sacos de lixo rua", "caminhao de lixo", "coleta de lixo"];
  }
  // 5. Trânsito / transporte ("avenida" sozinha não vale)
  if (/\b(transito|rodovia|bloqueio|interdic|faixas? reversive|onibus|metro|brt|trem|transporte|corrida de rua|engarrafamento|congestionamento)\b/.test(t)) {
    return ["city avenue traffic cars", "urban bus street", "highway traffic moving", "transito avenida carros", "onibus urbano rua", "trafego urbano"];
  }
  // 6. Polícia / segurança
  if (/\b(policia|preso|prisao|detido|apreend|apreensao|droga|cocaina|fuzil|crime|homicidio|assalto|roubo|seguranca publica)\b/.test(t)) {
    return ["emergency flashing lights night", "police beacon light dark", "handcuffs metal close up", "luz emergencia noite", "giroflex policia noite", "algemas metal"];
  }
  // 7. Saúde / hospital
  if (/\b(saude|hospital|clinica|hemodialise|vacina|vacinacao|medico|atendimento medico|sus|upa)\b/.test(t)) {
    return ["modern hospital corridor", "medical equipment clinic", "hospital room clean", "corredor hospital", "equipamento medico", "clinica saude"];
  }
  // 8. Energia / clima ("agua" sozinha não vale)
  if (/\b(sem luz|apagao|energia eletrica|rede eletrica|subestacao)\b/.test(t)) {
    return ["electrical power lines poles", "power grid substation", "power cables sky", "rede eletrica postes", "fios eletricos poste", "energia eletrica"];
  }
  if (/\b(calor|hidratacao|agua gratis|copo de agua|bebedouro|temperatura|chuva|temporal|alagamento|clima|falta de agua|abastecimento de agua)\b/.test(t)) {
    return ["pouring cold water glass", "heavy rain city street", "drinking water fountain", "copo de agua gelada", "chuva forte cidade", "bebedouro agua"];
  }
  // 9. Solidariedade / ação social
  if (/\b(solidariedade|doacao|doacoes|acao social|ceias?|marmitas?|voluntari|alimentos)\b/.test(t)) {
    return ["large pot cooking soup", "meal containers food", "serving soup ladle", "panela grande comida", "marmitas comida", "doacao alimentos"];
  }
  // 10. Gastronomia / culinária / bebida ("bar" no singular sozinho não vale)
  if (/\b(gastronomia|culinaria|restaurante|buffet|banquete|receita|suco|bebida|bares|cafe|chef|pratos?|boteco|bistro)\b/.test(t)) {
    return ["buffet table catering", "fresh fruit juice glass", "chef plating dish", "mesa de buffet", "preparo de suco", "prato gastronomia"];
  }
  // 11. Arte / museu / exposição
  if (/\b(exposicao|mostra de arte|arte contemporanea|museu|galeria|escultura|pintura)\b/.test(t)) {
    return ["contemporary art gallery", "art exhibition room", "museum paintings hall", "galeria de arte", "exposicao arte", "mostra arte"];
  }
  // 12. Cinema / filme ("diretor" e "serie" sozinhos NÃO valem!)
  if (/\b(filme|filmes|cinema|cineasta|estreia nos cinemas|thriller|western|faroeste|streaming|netflix|hbo|oscar)\b/.test(t)) {
    return ["vintage film projector dark", "movie theater red seats", "film reel cinema", "sala de cinema", "projetor cinema", "dark cinema screen"];
  }
  // 13. Shows / música / palco
  if (/\b(show|shows|musica|concerto|festival|palco|espetaculo|teatro)\b/.test(t)) {
    return ["outdoor concert stage lights", "live music stage night", "concert crowd lights", "palco show luzes", "show ao ar livre", "festival musica"];
  }
  // 14. Carnaval / Réveillon
  if (/\b(carnaval|samba|desfile|bloco de rua)\b/.test(t)) {
    return ["brazil carnival parade", "samba drums carnival", "colorful carnival dancers", "carnaval samba", "desfile carnaval", "bateria samba"];
  }
  if (/\b(reveillon|ano[- ]novo|fogos de artificio)\b/.test(t)) {
    return ["fireworks night sky", "new year fireworks celebration", "colorful fireworks dark", "fogos de artificio", "ano novo fogos", "fireworks burst"];
  }
  // No clear theme -> return [] so the AI creates 6 specific EN + PT queries
  return [];
}

interface AIBrief {
  people?: string[];
  canUseStockVideo?: boolean;
  visualSubject?: string;
  videoSearchQueries?: string[];
  rejectReason?: string;
}

interface AIPick {
  selectedIndex?: number | null;
  backupIndex?: number | null;
  reason?: string;
}

function parseJsonObject<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const match = raw.match(/```json\s*([\s\S]*?)\s*```/i) || raw.match(/(\{[\s\S]*\})/);
    if (!match) return null;
    try {
      return JSON.parse((match[1] || match[0]).trim()) as T;
    } catch {
      return null;
    }
  }
}

async function callVideoDirectorLLM(prompt: string, system: string): Promise<string> {
  const deadlineMs = Date.now() + 26_000;
  const geminiReserveMs = process.env.GEMINI_API_KEY ? 9_000 : 0;
  const cfBudgetOk = Boolean(getCloudflareConfig()) && (await isCloudflareBudgetAvailable("video-text"));
  const order = selectProviderOrder({
    hasGroq: Boolean(process.env.GROQ_API_KEY),
    hasCloudflare: Boolean(getCloudflareConfig()),
    hasGemini: Boolean(process.env.GEMINI_API_KEY),
    cloudflareNeuronsToday: cfBudgetOk ? 0 : 9500,
    purpose: "video-text",
  });

  let lastErr: any;
  for (const provider of order) {
    if (provider === "groq") {
      // qwen/qwen3.8-27b is reserved exclusively for vision checks; video text uses gpt-oss-20b & gpt-oss-120b
      const models = Array.from(
        new Set([
          process.env.GROQ_FAST_MODEL || "openai/gpt-oss-20b",
          "openai/gpt-oss-120b",
        ])
      );

      for (const model of models) {
        if (await isGroqModelCoolingDown(model)) continue;
        const timeout = computeProviderTimeoutMs({
          deadlineMs,
          reserveForNextMs: geminiReserveMs,
          maxAttemptMs: 8_000,
        });
        if (timeout <= 0) break;
        try {
          const body: Record<string, any> = {
            model,
            messages: [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ],
            temperature: 0.15,
            max_tokens: 1500,
            response_format: { type: "json_object" },
          };
          if (model.startsWith("openai/gpt-oss")) {
            body.reasoning_effort = "low";
          }

          const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeout),
          });

          if (!resp.ok) {
            const errBody = await resp.text().catch(() => "");
            await recordAICall("groq", model, "video-text", false);
            if (resp.status === 429) {
              await recordGroqModelCooldown(model, resp.headers.get("retry-after"), 429, errBody);
            } else {
              console.warn(`[VideoDirector] Groq model=${model} status=${resp.status} — tentando próximo modelo`);
            }
            throw new Error(`HTTP ${resp.status} from ${model}`);
          }

          const data = (await resp.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = data?.choices?.[0]?.message?.content || "";
          if (content.trim() && parseJsonObject(content)) {
            await recordAICall("groq", model, "video-text", true);
            return content;
          }
          await recordAICall("groq", model, "video-text", false);
          lastErr = new Error(`Empty response from ${model}`);
        } catch (err: any) {
          lastErr = err;
          // Try ALL Groq gpt-oss models before moving to Cloudflare -> Gemini!
          console.warn(`[VideoDirector] Groq model=${model} falhou (${err?.message || err}), tentando próximo...`);
        }
      }
      continue;
    }

    if (provider === "cloudflare") {
      const cfOut = await callCloudflareText({
        purpose: "video-text",
        temperature: 0.15,
        maxTokens: 1200,
        timeoutMs: 9_000,
        deadlineMs,
        reserveForGeminiMs: geminiReserveMs,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
      });
      const jsonStr = cfOut ? extractJsonString(cfOut.content) : null;
      if (jsonStr && parseJsonObject(jsonStr)) {
        return jsonStr;
      }
      if (cfOut) {
        console.warn(`[VideoDirector] Cloudflare model=${cfOut.model} retornou JSON inválido — caindo para Gemini`);
      }
      continue;
    }

    if (provider === "gemini") {
      console.warn(`[VideoDirector] Caindo para Gemini (3ª opção)`);
      const out = await geminiJson(prompt, system);
      await recordAICall("gemini", process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "video-text", Boolean(out));
      return out;
    }
  }
  throw lastErr || new Error("Groq, Cloudflare e Gemini indisponíveis para busca de vídeo.");
}

function pexelsSlugToDescription(pageUrl?: string): string {
  if (!pageUrl) return "";
  try {
    const parsed = new URL(pageUrl);
    const match = parsed.pathname.match(/\/video\/([^/]+?)(?:-\d+)?\/?$/i);
    if (!match?.[1]) return "";
    return match[1].replace(/-+/g, " ").replace(/\s+/g, " ").trim();
  } catch {
    return "";
  }
}

export async function searchPexelsVideoCandidates(
  query: string,
  usedUrls: Set<string>,
  limit = 8,
  page = 1
): Promise<StockSearchOutcome> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return { candidates: [], failed: false };

  try {
    const url =
      `https://api.pexels.com/videos/search` +
      `?query=${encodeURIComponent(query)}&orientation=landscape&per_page=15&page=${page}`;
    const resp = await fetch(url, {
      headers: { Authorization: key },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const data = (await resp.json()) as {
      videos?: Array<{
        url?: string;
        duration?: number;
        image?: string;
        user?: { name?: string };
        video_pictures?: Array<{ picture?: string; nr?: number }>;
        video_files?: Array<{
          link?: string;
          file_type?: string;
          width?: number;
          height?: number;
        }>;
      }>;
    };

    const results: VideoCandidate[] = [];
    for (const v of data.videos || []) {
      const description = pexelsSlugToDescription(v.url);
      if (description.length < 4) continue;

      const files = (v.video_files || []).filter(
        (f) =>
          Boolean(f.link) &&
          f.file_type === "video/mp4" &&
          (f.width ?? 0) > (f.height ?? 0) &&
          (f.width ?? 0) >= 640
      );
      if (files.length === 0) continue;

      const ranked = [...files].sort((a, b) => {
        const aw = a.width ?? 0;
        const bw = b.width ?? 0;
        const aInRange = aw >= 960 && aw <= 1920 ? 0 : 1;
        const bInRange = bw >= 960 && bw <= 1920 ? 0 : 1;
        if (aInRange !== bInRange) return aInRange - bInRange;
        return Math.abs(aw - 1280) - Math.abs(bw - 1280);
      });
      const best = ranked[0];
      if (!best.link || usedUrls.has(best.link) || usedUrls.has(clipKey(best.link))) continue;

      const frames = pickThreeFrames(v.video_pictures);
      results.push({
        videoUrl: best.link,
        posterUrl: v.image || frames[0] || null,
        frameUrls: frames.length > 0 ? frames : (v.image ? [v.image] : []),
        provider: "pexels",
        author: v.user?.name?.trim() || undefined,
        sourceUrl: v.url,
        query,
        description,
        width: best.width ?? 1280,
        height: best.height ?? 720,
        duration: v.duration ?? 0,
      });
      if (results.length >= limit) break;
    }

    return { candidates: results, failed: false };
  } catch (e: any) {
    console.warn(`⚠️  [Pexels Video] "${query}":`, e?.message || "request failed");
    return { candidates: [], failed: true };
  }
}

export async function searchPixabayVideoCandidates(
  query: string,
  usedUrls: Set<string>,
  limit = 8,
  page = 1
): Promise<StockSearchOutcome> {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) return { candidates: [], failed: false };

  try {
    const url =
      `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}` +
      `&q=${encodeURIComponent(query)}&per_page=15&page=${page}&safesearch=true`;
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const data = (await resp.json()) as {
      hits?: Array<{
        tags?: string;
        duration?: number;
        user?: string;
        pageURL?: string;
        videos?: Record<string, { url?: string; width?: number; height?: number; thumbnail?: string } | undefined>;
      }>;
    };

    const results: VideoCandidate[] = [];
    for (const hit of data.hits || []) {
      const description = (hit.tags || "").trim();
      if (description.length < 4) continue;

      const variants = [hit.videos?.medium, hit.videos?.small, hit.videos?.large].filter(
        (v): v is { url: string; width?: number; height?: number; thumbnail?: string } =>
          Boolean(v?.url) && (v?.width ?? 1280) >= (v?.height ?? 720)
      );
      if (variants.length === 0) continue;
      const best = variants[0];
      if (usedUrls.has(best.url) || usedUrls.has(clipKey(best.url))) continue;

      results.push({
        videoUrl: best.url,
        posterUrl: best.thumbnail || null,
        frameUrls: best.thumbnail ? [best.thumbnail] : [],
        provider: "pixabay",
        author: hit.user?.trim() || undefined,
        sourceUrl: hit.pageURL,
        query,
        description,
        width: best.width ?? 1280,
        height: best.height ?? 720,
        duration: hit.duration ?? 0,
      });
      if (results.length >= limit) break;
    }

    return { candidates: results, failed: false };
  } catch (e: any) {
    console.warn(`⚠️  [Pixabay Video] "${query}":`, e?.message || "request failed");
    return { candidates: [], failed: true };
  }
}

export async function verifyVideoPlayable(url: string): Promise<boolean> {
  try {
    const resp = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(5000),
    });
    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    return (resp.status === 200 || resp.status === 206) && ct.includes("video/mp4");
  } catch {
    return false;
  }
}

async function runAIVideoDirector(
  article: Pick<NewsArticle, "id" | "title" | "description" | "category" | "tags">,
  usedUrls: Set<string>,
  deadlineMs?: number
): Promise<EditorialVideoResult> {
  const pastDeadline = () => Boolean(deadlineMs && Date.now() >= deadlineMs);
  const empty = (
    reason: string,
    query: string | null = null,
    transientFailure = false
  ): EditorialVideoResult => ({
    videoUrl: null,
    posterUrl: null,
    provider: null,
    query,
    description: null,
    matchReason: reason,
    transientFailure,
  });

  if (!process.env.PEXELS_API_KEY && !process.env.PIXABAY_API_KEY) {
    return empty("PEXELS_API_KEY e PIXABAY_API_KEY ausentes.", null, true);
  }

  // Step A: AI Visual Brief & Literal Search Queries
  const tagsList = Array.isArray(article.tags) ? article.tags.join(", ") : "";
  const briefPrompt = `Você é um diretor de vídeo de telejornal rigoroso. Crie 6 buscas concretas (4 em INGLÊS e 2 em PORTUGUÊS), da mais específica para a mais ampla, SEMPRE dentro do assunto principal do título.

## Reportagem:
Título: ${article.title}
Lead: ${article.description}
Categoria: ${article.category}
Tags: ${tagsList || "(nenhuma)"}

${mediaBrief}
## Regras OBRIGATÓRIAS:
1. Defina "canUseStockVideo": true sempre que existir cena temática real filmável (inclusive cinema/projetor/TV para filmes/séries, castelo/TV para Harry Potter, Beirute/Líbano para Hezbollah, garrafas/caixas para apreensão de bebidas, ônibus urbano/rua para segurança, rede elétrica/rua escura para apagão).
2. NUNCA busque "Rio de Janeiro", "Copacabana beach" ou "praia" quando o fato principal do título for trânsito, ônibus, segurança, apreensão ou corrida.
3. Forneça EXATAMENTE 6 buscas em "videoSearchQueries": 4 em inglês + 2 em português, da mais específica para a mais ampla dentro do mesmo assunto.

## Responda APENAS com JSON válido:
{
  "people": [],
  "canUseStockVideo": true,
  "visualSubject": "Descrição curta em PT-BR da cena real exata que ilustra a reportagem",
  "videoSearchQueries": ["en specific 1", "en specific 2", "en medium 3", "en broad 4", "pt especifica 1", "pt ampla 2"],
  "rejectReason": ""
}`;

  let brief: AIBrief | null = null;
  try {
    const rawBrief = await callVideoDirectorLLM(
      briefPrompt,
      "Você é um diretor de fotografia e vídeo de jornalismo. Sempre gera 6 buscas concretas (4 EN + 2 PT) dentro do assunto da reportagem. Responda apenas JSON válido."
    );
    brief = parseJsonObject<AIBrief>(rawBrief);
  } catch {
    brief = null;
  }

  const aiTopics = Array.isArray(brief?.videoSearchQueries)
    ? brief!.videoSearchQueries.map((q) => String(q || "").trim()).filter((q) => q.length >= 3)
    : [];
  const fallbackTopics = buildSubjectVideoQueries(article);
  if (aiTopics.length === 0 && fallbackTopics.length === 0) {
    return empty("IA não gerou buscas específicas e não há regra local — tentar novamente na próxima rodada.", null, true);
  }
  const plan = mediaPlan(article, brief?.people, aiTopics);
  // Guarantee specific EN + PT queries without generic fallbacks
  const queries = Array.from(new Set([...plan.queries, ...fallbackTopics])).slice(0, 8);
  const exactOnly = false;
  if (queries.length === 0) {
    return empty("Sem consultas visuais específicas para esta reportagem.", null, true);
  }

  // Step B: Gather candidates from Pexels + Pixabay across AI queries
  const topicText = `${article.title} ${article.description || ""}`;
  const seen = new Set<string>();
  const candidates: VideoCandidate[] = [];
  let anySearchFailed = false;

  // Paginate pages 1, 2, 3 so foreign/rejected videos never exhaust the candidate pool
  for (const page of [1, 2, 3]) {
    if (candidates.length >= 12 || pastDeadline()) break;
    for (const q of queries) {
      if (pastDeadline()) break;
      const [pexelsRes, pixabayRes] = await Promise.all([
        searchPexelsVideoCandidates(q, usedUrls, 8, page),
        searchPixabayVideoCandidates(q, usedUrls, 6, page),
      ]);
      if (pexelsRes.failed || pixabayRes.failed) {
        anySearchFailed = true;
      }
      const batch = [...pexelsRes.candidates, ...pixabayRes.candidates]
        .sort((a, b) => plan.rank(b.description) - plan.rank(a.description));
      const start = candidates.length;
      for (const c of batch) {
        if (seen.has(c.videoUrl)) continue;
        if (plan.rank(c.description) < (exactOnly ? 2 : 1)) continue;
        if (hasForeignPlace(topicText, c.description, c.sourceUrl || "")) continue;
        if (!compatibleClip(topicText, c.description, c.sourceUrl || "")) continue;
        seen.add(c.videoUrl);
        candidates.push(c);
        if (candidates.length - start >= 5) break;
      }
      if (candidates.length >= 25) break;
    }
  }

  if (candidates.length === 0) {
    if (anySearchFailed) {
      return empty("Falha temporária na busca de vídeos (Pexels/Pixabay indisponíveis).", queries[0], true);
    }
    return empty("Nenhum vídeo candidato encontrado com descrição válida.", queries[0], false);
  }

  candidates.sort((a, b) => plan.rank(b.description) - plan.rank(a.description));
  // Step C: Strict AI Relevance Gate
  const listText = candidates
    .map((c, idx) => `${idx + 1}. [${c.provider}] "${c.description}"`)
    .join("\n");

  const pickPrompt = `Você é um editor-chefe RIGOROSO aprovando vídeos de capa para uma reportagem de jornal.

## Reportagem:
Título: ${article.title}
Lead: ${article.description}
Cena ideal: ${brief?.visualSubject || "(baseada no título)"}

## Candidatos de vídeo (descrição literal do que aparece no vídeo):
${listText}

${mediaSelection}
## Regras RIGOROSAS:
- Escolha "selectedIndex" (1 a ${candidates.length}) SOMENTE se a descrição do vídeo corresponder CLARAMENTE ao assunto exato da reportagem.
- REJEITE qualquer aproximação vaga ou objeto errado! Exemplos do que REJEITAR:
  * Vídeo de abacate/salada/smoothie verde para suco de melancia.
  * Fogos de artifício ou festa para entrega de refeições/sopão.
  * Escritório ou pessoa aleatória falando para inauguração de hospital/hemodiálise.
  * Futebol ou carro comum de rua para kart/corrida em circuito.
  * Show adulto de rock/eletrônica para espetáculo infantil.
  * Cidade genérica/trânsito para assuntos que não sejam sobre trânsito/cidade.
  * Vídeos que citem OUTRA cidade ou país diferente do da reportagem (ex.: Kolkata/Índia, Seul, Bangkok, Moscou, Londres, Tóquio, Nova York para uma matéria sobre São Paulo, Rio de Janeiro ou Brasil).
- Se NENHUM vídeo da lista realmente representar a reportagem com fidelidade, você DEVE retornar "selectedIndex": null.
- "backupIndex" é opcional e também precisa ser fiel ao assunto (ou null).

## Responda APENAS com JSON válido:
{
  "selectedIndex": 1,
  "backupIndex": null,
  "reason": "Justificativa curta em PT-BR explicando o que o vídeo mostra e por que combina (ou por que nenhum combinou)"
}`;

  let pick: AIPick | null = null;
  try {
    const rawPick = await callVideoDirectorLLM(
      pickPrompt,
      "Você é um editor de vídeo rigoroso. Prefere sempre null (manter foto de capa) a exibir um vídeo que não combine exatamente com a reportagem. Responda apenas JSON válido."
    );
    pick = parseJsonObject<AIPick>(rawPick);
  } catch (err: any) {
    return empty(`Falha na validação de relevância do vídeo: ${err?.message || "erro"}`, queries[0], true);
  }

  if (!pick) {
    return empty("Resposta inválida na validação de relevância do vídeo.", queries[0], true);
  }

  const reason = (pick?.reason || "").trim() || "Nenhum vídeo fiel ao contexto da reportagem.";
  const indices: number[] = [];

  if (pick?.selectedIndex !== null && pick?.selectedIndex !== undefined) {
    const sIdx = Number(pick.selectedIndex);
    if (Number.isInteger(sIdx) && sIdx >= 1 && sIdx <= candidates.length) {
      indices.push(sIdx - 1);
    }
  }
  if (indices.length && pick?.backupIndex !== null && pick?.backupIndex !== undefined) {
    const bIdx = Number(pick.backupIndex);
    if (Number.isInteger(bIdx) && bIdx >= 1 && bIdx <= candidates.length && !indices.includes(bIdx - 1)) {
      indices.push(bIdx - 1);
    }
  }

  // If text picker returned null (no ideal match), do NOT blindly reuse rejection text:
  // run a fresh second round of fallback subject queries (if not yet used) and require
  // 3 frames + score >= 8 + clean matchReason from vision!
  let poolToCheck = candidates;
  let checkedIndices = indices;
  if (indices.length === 0) {
    const extraQueries = fallbackTopics.filter((q) => !queries.includes(q)).slice(0, 4);
    if (extraQueries.length > 0) {
      const extraCandidates: VideoCandidate[] = [];
      for (const q of extraQueries) {
        const [px, pb] = await Promise.all([
          searchPexelsVideoCandidates(q, usedUrls, 6),
          searchPixabayVideoCandidates(q, usedUrls, 4),
        ]);
        for (const c of [...px.candidates, ...pb.candidates]) {
          if (seen.has(c.videoUrl)) continue;
          if (hasForeignPlace(topicText, c.description, c.sourceUrl || "")) continue;
          if (!compatibleClip(topicText, c.description, c.sourceUrl || "")) continue;
          seen.add(c.videoUrl);
          extraCandidates.push(c);
        }
      }
      if (extraCandidates.length > 0) {
        poolToCheck = extraCandidates.sort((a, b) => (b.frameUrls?.length || 0) - (a.frameUrls?.length || 0));
      }
    }
    checkedIndices = poolToCheck
      .map((_, i) => i)
      .filter((i) => (poolToCheck[i].frameUrls?.length || 0) >= 3)
      .slice(0, 4);
  } else {
    checkedIndices = [...indices].sort((a, b) => plan.rank(poolToCheck[b].description) - plan.rank(poolToCheck[a].description));
  }

  for (const idx of checkedIndices.slice(0, 6)) {
    if (pastDeadline()) break;
    const chosen = poolToCheck[idx];
    const key = clipKey(chosen.videoUrl);
    // Never spend vision tokens re-checking a video already rejected for this article!
    if (await isVideoRejectedForArticle(article.id, key)) continue;
    const frames = chosen.frameUrls.length > 0 ? chosen.frameUrls : (chosen.posterUrl ? [chosen.posterUrl] : []);
    if (frames.length === 0) continue;
    const ok = await verifyVideoPlayable(chosen.videoUrl);
    if (!ok || pastDeadline()) continue;
    // Mandatory 3-frame vision check (stitched into 1 compact image) with metadataDescription & score >= 8; fail-closed.
    const vision = await verifyMediaWithVision(frames, article, "video", {
      metadataDescription: `${chosen.description} ${chosen.sourceUrl || ""}`.trim(),
      deadlineMs,
    });
    if (!vision.approved) {
      if (!vision.failed) {
        await recordVideoRejectionForArticle(article.id, key, vision.score, vision.reason);
      }
      console.log(`🚫 [VideoVision] Reprovado "${article.title.slice(0, 40)}" (nota ${vision.score}/10, ${vision.framesChecked}q: ${vision.reason})`);
      continue;
    }
    const approvedReason = `[visão ${vision.provider} nota ${vision.score}/10, ${vision.framesChecked}q: ${vision.reason}]`;
    console.log(`🎬 [VideoDirector] "${article.title.slice(0, 45)}" -> [${chosen.provider}] "${chosen.description}" (nota ${vision.score}/10, ${vision.framesChecked} quadros)`);
    return {
      videoUrl: chosen.videoUrl,
      posterUrl: chosen.posterUrl || frames[0],
      provider: chosen.provider,
      query: chosen.query,
      description: chosen.description,
      matchReason: approvedReason,
      transientFailure: false,
    };
  }

  return empty(`Nenhum vídeo aprovado pela revisão visual (nota mínima 8/10 após ${queries.length} buscas): ${reason}`, queries[0], false);
}

// Only replace temporary AI failures. A deliberate editorial rejection stands.
export async function selectEditorialVideo(
  article: Pick<NewsArticle, "id" | "title" | "description" | "category" | "tags">,
  usedUrls: Set<string>,
  options?: { deadlineMs?: number }
): Promise<EditorialVideoResult> {
  const deadlineMs = options?.deadlineMs;
  const decision = await runAIVideoDirector(article, usedUrls, deadlineMs);
  if (deadlineMs && Date.now() >= deadlineMs) return decision;
  if (!decision.transientFailure || (!process.env.PEXELS_API_KEY && !process.env.PIXABAY_API_KEY)) return decision;
  const scene = localVideoScene(article);
  if (!scene) return decision;
  const [pexels, pixabay] = await Promise.all([
    searchPexelsVideoCandidates(scene.query, usedUrls),
    searchPixabayVideoCandidates(scene.query, usedUrls),
  ]);
  const matches = [...pexels.candidates, ...pixabay.candidates].filter(c => scene.accepts(c.description));
  for (const candidate of matches.slice(0, 2)) {
    const frames = candidate.frameUrls.length > 0 ? candidate.frameUrls : (candidate.posterUrl ? [candidate.posterUrl] : []);
    if (frames.length === 0) continue;
    if (!(await verifyVideoPlayable(candidate.videoUrl))) continue;
    const vision = await verifyMediaWithVision(frames, article, "video");
    if (!vision.approved) continue;
    const { videoUrl, posterUrl, provider, query, description } = candidate;
    return { videoUrl, posterUrl: posterUrl || frames[0], provider, query, description, matchReason: `Cena temática [visão ${vision.provider} nota ${vision.score}/10, ${vision.framesChecked}q: ${vision.reason}]` };
  }
  return decision;
}

export async function getCachedEditorialVideo(articleId: string): Promise<EditorialVideoResult | undefined> {
  const rows = await db
    .select()
    .from(editorialVideos)
    .where(eq(editorialVideos.articleId, articleId))
    .limit(1);

  if (rows.length === 0) return undefined;
  const row = rows[0];
  const reason = row.matchReason?.replace(/^media-v\d+:[a-f0-9]+ /, "") ?? null;
  return {
    videoUrl: row.videoUrl ?? null,
    posterUrl: row.posterUrl ?? null,
    provider: (row.provider as "pexels" | "pixabay" | null) ?? null,
    query: row.query ?? null,
    description: row.description ?? null,
    matchReason: reason,
  };
}

export const DAILY_EDITORIAL_VIDEO_QUOTA = Math.max(
  1,
  Number(process.env.DAILY_EDITORIAL_VIDEO_QUOTA) || 2
);

const SENSITIVE_VIDEO_TOPIC_RE =
  /\b(morte|morre|mortos?|assassinat|homicidi|crime|crimin|vitima|preso|prisao|cocaina|droga|policia|pf|prf|acidente|guerra|ataque|missil|bomba|denuncia|abuso|estupro|tragedia|incendio|luto|terremoto|tiroteio|assalto|roubo|fraude|golpe|ameaca|fuzil|arma|morto|execucao)\b/i;

const HUMAN_VIDEO_TOKEN_RE =
  /\b(man|men|woman|women|person|people|boy|girl|children|child|kids?|youth|teenagers?|portrait|faces?|crowd|players?|footballers?|athletes?|fans?|supporters?|singers?|artists?|speakers?|speaking|talking|performers?|politicians?|president|actors?|models?|presenters?|interview|microphones?|podium|pessoa|homem|mulher|jogador|retrato|orador|look alike|lookalike|impersonator|cosplay|statue|wax|cartoon|animation|animated|cgi|3d|ai generated)\b/i;

const FOREIGN_CITY_VIDEO_RE =
  /\b(kolkata|india|mumbai|delhi|tokyo|japan|seoul|korea|bangkok|thailand|moscow|russia|london|uk|paris|france|new york|nyc|chicago|los angeles|miami|dubai|shanghai|beijing|hong kong|singapore|istanbul|cairo|rome|madrid|barcelona|lisbon|berlin|amsterdam|sydney|toronto|mexico city|buenos aires|cartagena)\b/i;

// Thematic fallback videos disabled: quota is only a maximum cap.
// When no faithful video passes vision verification, use animated cover photo instead.
const SAFE_THEMATIC_RULES: Array<{ match: RegExp; queries: string[]; mustMatch: RegExp }> = [];

function normForSafeVideo(s: string): string {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function isEligibleForSafeThematicVideo(
  article: Pick<NewsArticle, "title" | "description">
): boolean {
  const combined = normForSafeVideo(`${article.title || ""} ${article.description || ""}`);
  return !SENSITIVE_VIDEO_TOPIC_RE.test(combined);
}

/**
 * Finds a safe, NO-HUMAN scenic thematic video for Redação articles so the portal
 * reliably hits at least 2 videos per day without ever showing a wrong person or
 * putting a generic clip on crime/death/tragedy stories.
 */
async function findSafeThematicVideo(
  _article: Pick<NewsArticle, "id" | "title" | "description" | "category" | "tags">,
  _usedUrls: Set<string>
): Promise<EditorialVideoResult | null> {
  // Disabled: never substitute a generic fallback video.
  return null;
}

export async function cachePhotoOnlyDecision(
  article: Pick<NewsArticle, "id" | "title" | "description" | "category">,
  reason = "Cota diária de vídeos atingida — foto em movimento (Ken Burns)."
): Promise<EditorialVideoResult> {
  await db.insert(editorialVideos).values({ articleId: article.id, matchReason: reason })
    .onConflictDoNothing();
  return (await getCachedEditorialVideo(article.id))!;
}

export async function resolveAndCacheEditorialVideo(
  article: Pick<NewsArticle, "id" | "title" | "description" | "category" | "tags">,
  options?: { allowSafeThematicFallback?: boolean; dailyCapReached?: boolean }
): Promise<EditorialVideoResult> {
  const saved = await getCachedEditorialVideo(article.id);
  if (saved) return saved;
  if (options?.dailyCapReached) return cachePhotoOnlyDecision(article);

  const claims = await db.execute<{ clip_key: string }>(sql`
    SELECT clip_key FROM editorial_clip_claims
    UNION SELECT editorial_clip_key(guide_update->>'videoUrl') FROM news_articles
    WHERE guide_update->>'videoUrl' IS NOT NULL
  `);
  const used = new Set(claims.map(row => row.clip_key));
  const topic = article.title + " " + article.description;
  const accepts = (clip: EditorialVideoResult) => clip.videoUrl && !used.has(clipKey(clip.videoUrl))
    && compatibleClip(topic, clip.description ?? "");

  const first = await selectEditorialVideo(article, used);
  let result: EditorialVideoResult | null = accepts(first) ? first : null;
  if (result?.videoUrl) {
    const { videoUrl, posterUrl, provider, query, description, matchReason } = result;
    try {
      await db.insert(editorialVideos).values({
        articleId: article.id, videoUrl, posterUrl, provider, query, description, matchReason,
      }).onConflictDoNothing();
      return (await getCachedEditorialVideo(article.id))!;
    } catch (error: any) {
      const cause = error.cause ?? error;
      if (cause.code !== "23505" || (cause.constraint_name ?? cause.constraint) !== "editorial_clip_claims_pkey") throw error;
      used.add(clipKey(videoUrl));
    }
  }
  if (first.transientFailure) return first;
  return cachePhotoOnlyDecision(article, `[foto-temporaria] Sem vídeo aprovado (nota >=8) após buscas EN/PT.`);
}
