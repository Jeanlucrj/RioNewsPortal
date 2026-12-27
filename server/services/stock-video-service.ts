import { geminiJson } from "./gemini.js";
import { localVideoScene, mediaBrief, mediaSelection, mediaPlan } from "./editorial-media.js";
import { createHash } from "node:crypto";
import { eq, isNotNull } from "drizzle-orm";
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

const TRANSIENT_REASON_PREFIXES = [
  "GROQ_API_KEY ausente",
  "PEXELS_API_KEY e PIXABAY_API_KEY ausentes",
  "Falha ao consultar diretor de vídeo IA",
  "Resposta inválida do diretor de vídeo IA",
  "Falha temporária na busca de vídeos",
  "Falha na validação de relevância do vídeo",
  "Resposta inválida na validação de relevância do vídeo",
  "Vídeo selecionado indisponível",
];

function isTransientFailureReason(reason?: string | null): boolean {
  if (!reason) return false;
  return TRANSIENT_REASON_PREFIXES.some((prefix) => reason.startsWith(prefix));
}

const transientCooldownMap = new Map<string, number>();
const TRANSIENT_RETRY_COOLDOWN_MS = 60_000;

interface VideoCandidate {
  videoUrl: string;
  posterUrl: string | null;
  provider: "pexels" | "pixabay";
  query: string;
  description: string;
  width: number;
  height: number;
  duration: number;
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
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return geminiJson(prompt, system);
  }

  const models = Array.from(
    new Set([
      process.env.GROQ_FAST_MODEL || "openai/gpt-oss-20b",
      "qwen/qwen3.8-27b",
      "openai/gpt-oss-120b",
    ])
  );

  let lastErr: any;
  for (const model of models) {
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
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(process.env.GEMINI_API_KEY ? 9000 : 15000),
      });

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} from ${model}`);
      }

      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data?.choices?.[0]?.message?.content || "";
      if (content.trim() && parseJsonObject(content)) return content;
      lastErr = new Error(`Empty response from ${model}`);
    } catch (err: any) {
      lastErr = err;
      if (process.env.GEMINI_API_KEY) break;
      console.warn(`[VideoDirector] Groq model ${model} failed (${err?.message || err}), trying next...`);
    }
  }

  if (process.env.GEMINI_API_KEY) return geminiJson(prompt, system);
  throw lastErr || new Error("All Groq video director models failed");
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
  limit = 8
): Promise<StockSearchOutcome> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return { candidates: [], failed: false };

  try {
    const url =
      `https://api.pexels.com/videos/search` +
      `?query=${encodeURIComponent(query)}&orientation=landscape&per_page=10`;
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
      if (!best.link || usedUrls.has(best.link)) continue;

      results.push({
        videoUrl: best.link,
        posterUrl: v.image || null,
        provider: "pexels",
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
  limit = 8
): Promise<StockSearchOutcome> {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) return { candidates: [], failed: false };

  try {
    const url =
      `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}` +
      `&q=${encodeURIComponent(query)}&per_page=10&safesearch=true`;
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const data = (await resp.json()) as {
      hits?: Array<{
        tags?: string;
        duration?: number;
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
      if (usedUrls.has(best.url)) continue;

      results.push({
        videoUrl: best.url,
        posterUrl: best.thumbnail || null,
        provider: "pixabay",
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
  usedUrls: Set<string>
): Promise<EditorialVideoResult> {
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
  const briefPrompt = `Você é um diretor de vídeo de telejornal rigoroso. Analise a reportagem abaixo e decida se um vídeo genérico de banco gratuito (Pexels/Pixabay) pode ilustrá-la com FIDELIDADE real.

## Reportagem:
Título: ${article.title}
Lead: ${article.description}
Categoria: ${article.category}
Tags: ${tagsList || "(nenhuma)"}

${mediaBrief}
Quando houver protagonistas, tente identificá-los inclusive se canUseStockVideo for false. Permita cenas temáticas sem pessoas quando o assunto for ilustrável por si só.
## Regras OBRIGATÓRIAS:
1. Defina "canUseStockVideo": false para:
   - Franquias ficcionais, filmes, séries, jogos, personagens protegidos ou trailers específicos (ex.: Harry Potter, Zelda, Marvel, anime, novela específica).
   - Casos policiais/judiciais hiper-específicos ou histórias pessoais onde vídeo de banco pareceria falso ou desconexo (ex.: "homem é preso em Samambaia por ciúmes").
   - Assuntos em que só imagens reais daquele evento/pessoa fariam sentido.
2. Quando "canUseStockVideo": true, escreva 2 a 3 buscas em INGLÊS extremamente concretas e literais (2 a 5 palavras cada) para o OBJETO/CENA PRINCIPAL do título:
   - Suco de melancia com gengibre -> "watermelon juice glass", "cutting fresh watermelon"
   - Ação social de ceias/sopão -> "volunteers serving food charity", "soup kitchen community meal"
   - Inauguração de centro de hemodiálise/hospital -> "hospital medical clinic corridor", "doctor nurse medical equipment"
   - Kart / corrida -> "go kart racing track", "karting race circuit"
   - Ônibus urbanos / cobradores -> "city bus public transport", "passengers boarding city bus"
   - Cometas / Estrela de Belém / astronomia -> "night sky stars timelapse", "comet shooting star night sky"
   - Espetáculo infantil musical -> "kids theater stage performance", "children music concert stage"
3. NUNCA escreva "Rio de Janeiro" a menos que a matéria seja literalmente sobre praias, paisagem, Cristo Redentor, trânsito ou pontos turísticos do Rio.

## Responda APENAS com JSON válido:
{
  "people": [],
  "canUseStockVideo": true,
  "visualSubject": "Descrição curta em PT-BR da cena real exata que ilustra a reportagem",
  "videoSearchQueries": ["query 1", "query 2", "query 3"],
  "rejectReason": ""
}`;

  let brief: AIBrief | null = null;
  try {
    const rawBrief = await callVideoDirectorLLM(
      briefPrompt,
      "Você é um diretor de fotografia e vídeo de jornalismo. Nunca sugira imagens genéricas ou desconexas. Responda apenas JSON válido."
    );
    brief = parseJsonObject<AIBrief>(rawBrief);
  } catch (err: any) {
    return empty(`Falha ao consultar diretor de vídeo IA: ${err?.message || "erro"}`, null, true);
  }

  if (!brief) {
    return empty("Resposta inválida do diretor de vídeo IA.", null, true);
  }

  const exactOnly = brief.canUseStockVideo !== true;
  if (exactOnly && !brief.people?.length) {
    return empty(brief.rejectReason?.trim() || "Tema específico/ficcional — vídeo genérico evitado.", null, false);
  }

  const topics = Array.isArray(brief.videoSearchQueries)
    ? brief.videoSearchQueries.map((q) => String(q || "").trim()).filter((q) => q.length >= 3).slice(0, 3)
    : [];

  const plan = mediaPlan(article, brief.people, topics);
  const queries = exactOnly ? plan.names : plan.queries.slice(0, 5);
  if (queries.length === 0) {
    return empty("Sem consultas visuais específicas para esta reportagem.", null, false);
  }

  // Step B: Gather candidates from Pexels + Pixabay across AI queries
  const seen = new Set<string>();
  const candidates: VideoCandidate[] = [];
  let anySearchFailed = false;

  for (const q of queries) {
    const [pexelsRes, pixabayRes] = await Promise.all([
      searchPexelsVideoCandidates(q, usedUrls, 6),
      searchPixabayVideoCandidates(q, usedUrls, 4),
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
      seen.add(c.videoUrl);
      candidates.push(c);
      if (candidates.length - start >= 5) break;
    }
    if (candidates.length >= 25) break;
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
Cena ideal: ${brief.visualSubject || "(baseada no título)"}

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

  if (indices.length === 0) {
    return empty(reason, queries[0], false);
  }

  indices.sort((a, b) => plan.rank(candidates[b].description) - plan.rank(candidates[a].description));
  for (const idx of indices) {
    const chosen = candidates[idx];
    const ok = await verifyVideoPlayable(chosen.videoUrl);
    if (ok) {
      console.log(`🎬 [VideoDirector] "${article.title.slice(0, 45)}" -> [${chosen.provider}] "${chosen.description}"`);
      return {
        videoUrl: chosen.videoUrl,
        posterUrl: chosen.posterUrl,
        provider: chosen.provider,
        query: chosen.query,
        description: chosen.description,
        matchReason: reason,
        transientFailure: false,
      };
    }
  }

  return empty(`Vídeo selecionado indisponível: ${reason}`, queries[0], true);
}

// Only replace temporary AI failures. A deliberate editorial rejection stands.
export async function selectEditorialVideo(
  article: Pick<NewsArticle, "id" | "title" | "description" | "category" | "tags">,
  usedUrls: Set<string>
): Promise<EditorialVideoResult> {
  const decision = await runAIVideoDirector(article, usedUrls);
  if (!decision.transientFailure || (!process.env.PEXELS_API_KEY && !process.env.PIXABAY_API_KEY)) return decision;
  const scene = localVideoScene(article);
  if (!scene) return decision;
  const [pexels, pixabay] = await Promise.all([
    searchPexelsVideoCandidates(scene.query, usedUrls),
    searchPixabayVideoCandidates(scene.query, usedUrls),
  ]);
  const matches = [...pexels.candidates, ...pixabay.candidates].filter(c => scene.accepts(c.description));
  for (const candidate of matches.slice(0, 2)) {
    if (await verifyVideoPlayable(candidate.videoUrl)) {
      const { videoUrl, posterUrl, provider, query, description } = candidate;
      return { videoUrl, posterUrl, provider, query, description, matchReason: "Cena temática por descrição: " + description };
    }
  }
  return decision;
}

async function getCachedEditorialVideo(articleId: string, version: string): Promise<EditorialVideoResult | undefined> {
  const rows = await db
    .select()
    .from(editorialVideos)
    .where(eq(editorialVideos.articleId, articleId))
    .limit(1);

  if (rows.length === 0) return undefined;
  const row = rows[0];
  if (!row.matchReason?.startsWith(version)) return undefined;
  const reason = row.matchReason.slice(version.length);
  if (!row.videoUrl && isTransientFailureReason(reason)) {
    return undefined;
  }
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

const SAFE_THEMATIC_RULES: Array<{ match: RegExp; queries: string[]; mustMatch: RegExp }> = [
  {
    match: /\b(calor|40\s*°?c|41\s*°?c|onda de calor|sol forte|verao|praia|copacabana|ipanema|leblon|reveillon|ano novo)\b/i,
    queries: ["Rio de Janeiro beach aerial", "tropical beach sunny ocean aerial"],
    mustMatch: /\b(beach|ocean|sea|coast|rio|sunset|sun|wave|tropical|shore|bay)\b/i,
  },
  {
    match: /\b(mostra de arte|exposicao|arte contemporanea|galeria|museu|bienal|escultura|pintura)\b/i,
    queries: ["art gallery interior", "museum exhibition room"],
    mustMatch: /\b(gallery|museum|exhibition|art|painting|sculpture|modern)\b/i,
  },
  {
    match: /\b(vida noturna|balada|bar |bares|boate|neon|festa|drinque|coquetel|lapa)\b/i,
    queries: ["neon bar lights night", "city nightlife neon street"],
    mustMatch: /\b(neon|bar|night|club|lights?|cocktail|street|city)\b/i,
  },
  {
    match: /\b(restaurante|gastronomia|culinaria|macarronada|ceia|pizza|cafe|padaria|sobremesa|suco|bebida|prato|comida)\b/i,
    queries: ["restaurant table food", "fresh food dish table"],
    mustMatch: /\b(food|dish|pasta|restaurant|meal|drink|juice|coffee|table|kitchen|fruit)\b/i,
  },
  {
    match: /\b(show|festival|palco|musica|concerto|teatro|cinema|espetaculo|orquestra)\b/i,
    queries: ["concert stage lights empty", "theater stage spotlight"],
    mustMatch: /\b(stage|concert|spotlight|theater|music|lights?|cinema|screen)\b/i,
  },
  {
    match: /\b(futebol|brasileirao|campeonato|estadio|maracana|flamengo|fluminense|vasco|botafogo|libertadores)\b/i,
    queries: ["empty soccer stadium aerial", "soccer ball grass field"],
    mustMatch: /\b(soccer|football|stadium|pitch|grass|ball|field|goalpost)\b/i,
  },
  {
    match: /\b(saude|hospital|clinica|hemodialise|vacina|sus|medico|unidade de saude)\b/i,
    queries: ["modern hospital corridor empty", "medical equipment laboratory"],
    mustMatch: /\b(hospital|clinic|medical|lab|laboratory|equipment|corridor|health)\b/i,
  },
];

const SAFE_CATEGORY_VIDEO_QUERIES: Record<string, { queries: string[]; mustMatch: RegExp }> = {
  cidade: { queries: ["Rio de Janeiro beach aerial", "coastal city skyline sunset"], mustMatch: /\b(rio|beach|city|skyline|ocean|coast|aerial|bay)\b/i },
  geral: { queries: ["Rio de Janeiro aerial", "sunny ocean beach aerial"], mustMatch: /\b(rio|beach|city|skyline|ocean|coast|aerial|sunset)\b/i },
  cultura: { queries: ["art gallery interior", "museum exhibition room"], mustMatch: /\b(gallery|museum|art|exhibition|architecture)\b/i },
  "vida-noturna": { queries: ["neon lights night street", "bar neon sign night"], mustMatch: /\b(neon|bar|night|lights?|street|city)\b/i },
  shows: { queries: ["concert stage lights empty", "theater stage spotlight"], mustMatch: /\b(stage|concert|lights?|theater|spotlight)\b/i },
  gastronomia: { queries: ["restaurant food table", "fresh ingredients kitchen"], mustMatch: /\b(food|restaurant|dish|table|kitchen|meal)\b/i },
  esportes: { queries: ["empty soccer stadium", "soccer ball grass"], mustMatch: /\b(soccer|football|stadium|ball|grass|pitch)\b/i },
  internacional: { queries: ["earth from space", "city skyline dusk aerial"], mustMatch: /\b(earth|globe|world|city|skyline|aerial)\b/i },
};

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
  article: Pick<NewsArticle, "id" | "title" | "description" | "category" | "tags">,
  usedUrls: Set<string>
): Promise<EditorialVideoResult | null> {
  if (!process.env.PEXELS_API_KEY && !process.env.PIXABAY_API_KEY) return null;
  if (!isEligibleForSafeThematicVideo(article)) return null;

  const headline = normForSafeVideo(article.title);
  const fullText = normForSafeVideo(`${article.title} ${article.description}`);

  const rule =
    SAFE_THEMATIC_RULES.find((r) => r.match.test(headline)) ||
    SAFE_THEMATIC_RULES.find((r) => r.match.test(fullText)) ||
    SAFE_CATEGORY_VIDEO_QUERIES[article.category] ||
    SAFE_CATEGORY_VIDEO_QUERIES.geral;

  for (const q of rule.queries) {
    const [pexels, pixabay] = await Promise.all([
      searchPexelsVideoCandidates(q, usedUrls, 8),
      searchPixabayVideoCandidates(q, usedUrls, 6),
    ]);
    const pool = [...pexels.candidates, ...pixabay.candidates].filter((c) => {
      const desc = normForSafeVideo(c.description);
      if (!desc || desc.length < 4) return false;
      if (HUMAN_VIDEO_TOKEN_RE.test(desc)) return false;
      if (FOREIGN_CITY_VIDEO_RE.test(desc)) return false;
      return rule.mustMatch.test(desc);
    });
    for (const chosen of pool.slice(0, 4)) {
      if (await verifyVideoPlayable(chosen.videoUrl)) {
        console.log(`🎬 [VideoDirector:SafeTheme] "${article.title.slice(0, 45)}" -> [${chosen.provider}] "${chosen.description}"`);
        return {
          videoUrl: chosen.videoUrl,
          posterUrl: chosen.posterUrl,
          provider: chosen.provider,
          query: chosen.query,
          description: chosen.description,
          matchReason: `Cena temática segura (sem pessoas): ${chosen.description}`,
          transientFailure: false,
        };
      }
    }
  }
  return null;
}

export async function cachePhotoOnlyDecision(
  article: Pick<NewsArticle, "id" | "title" | "description" | "category">,
  reason = "Cota diária de 2 vídeos atingida — foto em movimento (Ken Burns)."
): Promise<EditorialVideoResult> {
  const version = "media-v4:" + createHash("sha256").update(JSON.stringify([article.title, article.description, article.category])).digest("hex").slice(0, 16) + " ";
  await db
    .insert(editorialVideos)
    .values({
      articleId: article.id,
      videoUrl: null,
      posterUrl: null,
      provider: null,
      query: null,
      description: null,
      matchReason: version + reason,
    })
    .onConflictDoUpdate({
      target: editorialVideos.articleId,
      set: {
        videoUrl: null,
        posterUrl: null,
        provider: null,
        query: null,
        description: null,
        matchReason: version + reason,
        createdAt: new Date(),
      },
    });
  return {
    videoUrl: null,
    posterUrl: null,
    provider: null,
    query: null,
    description: null,
    matchReason: reason,
    transientFailure: false,
  };
}

export async function resolveAndCacheEditorialVideo(
  article: Pick<NewsArticle, "id" | "title" | "description" | "category" | "tags">,
  options?: { forceRefresh?: boolean; allowSafeThematicFallback?: boolean; dailyCapReached?: boolean }
): Promise<EditorialVideoResult> {
  const version = "media-v4:" + createHash("sha256").update(JSON.stringify([article.title, article.description, article.category])).digest("hex").slice(0, 16) + " ";
  const allowFallback = Boolean(options?.allowSafeThematicFallback);

  const cachedDecision = !options?.forceRefresh
    ? await getCachedEditorialVideo(article.id, version)
    : undefined;

  if (cachedDecision !== undefined && (cachedDecision.videoUrl || !allowFallback)) {
    return cachedDecision;
  }

  // Enforce daily 2-video cap: never generate a 3rd video for regular daily Redação articles
  if (options?.dailyCapReached && !options?.forceRefresh) {
    return cachePhotoOnlyDecision(article);
  }

  if (!options?.forceRefresh && !allowFallback) {
    const failedAt = transientCooldownMap.get(article.id);
    if (failedAt && Date.now() - failedAt < TRANSIENT_RETRY_COOLDOWN_MS) {
      return {
        videoUrl: null,
        posterUrl: null,
        provider: null,
        query: null,
        description: null,
        matchReason: "Falha temporária recente — nova tentativa automática em instantes.",
        transientFailure: true,
      };
    }
  }

  // Collect all already-used video URLs (excluding this article) to avoid duplicate clips across articles
  const existing = await db
    .select({ articleId: editorialVideos.articleId, videoUrl: editorialVideos.videoUrl })
    .from(editorialVideos)
    .where(isNotNull(editorialVideos.videoUrl));

  const usedUrls = new Set<string>();
  for (const row of existing) {
    if (row.articleId !== article.id && row.videoUrl) {
      usedUrls.add(row.videoUrl);
    }
  }

  let result: EditorialVideoResult;
  if (cachedDecision !== undefined && !cachedDecision.videoUrl && allowFallback) {
    const thematic = await findSafeThematicVideo(article, usedUrls);
    if (!thematic) return cachedDecision;
    result = thematic;
  } else {
    result = await selectEditorialVideo(article, usedUrls);
    if (!result.videoUrl && allowFallback) {
      const thematic = await findSafeThematicVideo(article, usedUrls);
      if (thematic) {
        result = thematic;
      }
    }
  }

  if (result.transientFailure) {
    transientCooldownMap.set(article.id, Date.now());
    console.warn(
      `⚠️  [VideoDirector] Falha transitória em "${article.title.slice(0, 45)}" — não salvo no cache (tentará novamente): ${result.matchReason}`
    );
    return result;
  }

  transientCooldownMap.delete(article.id);

  await db
    .insert(editorialVideos)
    .values({
      articleId: article.id,
      videoUrl: result.videoUrl,
      posterUrl: result.posterUrl,
      provider: result.provider,
      query: result.query,
      description: result.description,
      matchReason: version + (result.matchReason || ""),
    })
    .onConflictDoUpdate({
      target: editorialVideos.articleId,
      set: {
        videoUrl: result.videoUrl,
        posterUrl: result.posterUrl,
        provider: result.provider,
        query: result.query,
        description: result.description,
        matchReason: version + (result.matchReason || ""),
        createdAt: new Date(),
      },
    });

  return result;
}
