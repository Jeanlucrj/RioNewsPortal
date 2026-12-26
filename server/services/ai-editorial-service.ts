import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenerativeAI } from "@google/generative-ai";
import axios from "axios";
import type { NewsArticle } from "../../shared/schema.js";
import { fetchStockImage, searchStockCandidates } from "./stock-image-service.js";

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
    defaultProvider: (anthropic ? "anthropic" : gemini ? "gemini" : groq ? "groq" : null) as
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
  systemPrompt?: string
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
    const model = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
    const messages: Array<{ role: "system" | "user"; content: string }> = [];
    if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
    messages.push({ role: "user", content: prompt });

    try {
      const resp = await axios.post(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          model,
          messages,
          temperature: 0.4,
          max_tokens: 4096,
        },
        {
          timeout: 45000,
          headers: {
            Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
            "Content-Type": "application/json",
          },
        }
      );
      return resp.data?.choices?.[0]?.message?.content || "";
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message;
      throw new Error(apiMsg ? `Groq (${model}): ${apiMsg}` : err.message);
    }
  }

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    systemInstruction: systemPrompt,
  });
  const result = await model.generateContent(prompt);
  return result.response.text();
}

async function callFastLLM(
  prompt: string,
  provider: "anthropic" | "gemini" | "groq",
  systemPrompt?: string
): Promise<string> {
  if (provider === "groq") {
    const model = process.env.GROQ_FAST_MODEL || "openai/gpt-oss-20b";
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
          timeout: 30000,
          headers: {
            Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
            "Content-Type": "application/json",
          },
        }
      );
      return resp.data?.choices?.[0]?.message?.content || "";
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message;
      throw new Error(apiMsg ? `Groq Fast (${model}): ${apiMsg}` : err.message);
    }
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

export async function extractArticleDetails(url: string): Promise<{ text: string; photoHint: string }> {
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
    if (!html) return { text: "", photoHint: "" };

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
    };
  } catch {
    return { text: "", photoHint: "" };
  }
}

export async function selectContextualImageWithAI(input: {
  title: string;
  description: string;
  category: string;
  tags?: string[];
  originalPhotoHint?: string;
  imageSearchQueries?: string[];
  visualSubject?: string;
  usedImageUrls?: string[];
  provider?: AIProvider;
}): Promise<{ imageUrl: string | null; provider?: string; matchedDescription?: string; queriesUsed: string[] }> {
  const usedSet = new Set(input.usedImageUrls || []);
  const tags = input.tags || [];
  let aiProvider: "anthropic" | "gemini" | "groq" | null = null;
  try {
    aiProvider = resolveProvider(input.provider || "auto");
  } catch {
    aiProvider = null;
  }

  let visualSubject = (input.visualSubject || "").trim();
  let queries = (input.imageSearchQueries || []).map((q) => q.trim()).filter((q) => q.length >= 2).slice(0, 3);

  // Step A: Generate 3 concrete visual English queries when not provided
  if (queries.length === 0 && aiProvider) {
    try {
      const queryPrompt = `Você é o **Editor de Fotografia** de um jornal brasileiro (Diário do Carioca).
Defina o que a foto de capa deve mostrar (diferente da foto original, mas 100% no mesmo contexto visual) e crie 3 buscas em INGLÊS curtas e concretas para bancos de imagem (Pexels / Pixabay).

## Matéria:
Categoria: ${input.category}
Título: ${input.title}
Lead: ${input.description}
${input.originalPhotoHint ? `Pista visual da foto original: ${input.originalPhotoHint}` : ""}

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
  "visualSubject": "Descrição curta em PT-BR do que a foto deve mostrar",
  "imageSearchQueries": ["query 1", "query 2", "query 3"]
}`;
      const raw = await callFastLLM(
        queryPrompt,
        aiProvider,
        "Você é um editor de fotojornalismo objetivo. Sempre responde apenas JSON válido."
      );
      const parsed = parseJsonFromLLM<{ visualSubject?: string; imageSearchQueries?: string[] }>(raw);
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
  const candidates = queries.length > 0 ? await searchStockCandidates(queries, usedSet, 24) : [];

  // Step C: Let the AI Photo Editor pick the single best-matching candidate
  if (candidates.length > 0) {
    const described = candidates.filter((c) => c.description.trim().length >= 3);
    const pool = described.length >= 4 ? described : candidates;

    let rankedIndices: number[] = [];
    if (aiProvider) {
      try {
        const listText = pool
          .map((c, idx) => `${idx + 1}. [${c.provider}] ${c.description || "(sem descrição)"} (busca: "${c.query}")`)
          .join("\n");

        const pickPrompt = `Escolha a MELHOR foto de capa para a notícia abaixo. Rejeite fotos genéricas, retratos desconexos ou esportes/lugares errados.

## Notícia:
Título: ${input.title}
Lead: ${input.description}
${visualSubject ? `Cena ideal: ${visualSubject}` : ""}
${input.originalPhotoHint ? `Pista da foto original: ${input.originalPhotoHint}` : ""}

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
        if (Number.isInteger(bIdx) && bIdx >= 1 && bIdx <= pool.length && !rankedIndices.includes(bIdx - 1)) {
          rankedIndices.push(bIdx - 1);
        }
        if (picked.reason) {
          console.log(`🎬 [PhotoDirector] Escolha #${sIdx}: ${picked.reason}`);
        }
      } catch (err: any) {
        console.warn(`⚠️  [PhotoDirector] Falha ao escolher candidata:`, err?.message || err);
      }
    }

    // Add remaining candidates as fallback order
    for (let i = 0; i < pool.length; i++) {
      if (!rankedIndices.includes(i)) rankedIndices.push(i);
    }

    for (const idx of rankedIndices.slice(0, 5)) {
      const candidate = pool[idx];
      try {
        const head = await axios.head(candidate.url, {
          timeout: 5000,
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
        });
        const ct = String(head.headers?.["content-type"] || "").toLowerCase();
        if (head.status === 200 && ct.startsWith("image/") && !ct.includes("svg")) {
          return {
            imageUrl: candidate.url,
            provider: candidate.provider,
            matchedDescription: candidate.description,
            queriesUsed: queries,
          };
        }
      } catch {
        // Try next candidate
      }
    }
  }

  // Step D: Clean fallback to standard stock search
  const fallback = await fetchStockImage(input.category, tags, input.title, usedSet, undefined, {
    allowFreeSearch: true,
  });
  return {
    imageUrl: fallback,
    provider: fallback?.includes("pexels.com")
      ? "pexels"
      : fallback?.includes("pixabay.com")
        ? "pixabay"
        : "fallback",
    matchedDescription: "",
    queriesUsed: queries,
  };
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

const SYSTEM_JOURNALIST =
  "Você é um jornalista brasileiro experiente, direto e rigoroso com fatos, no padrão editorial de G1 e O Globo. Nunca inventa números, nomes, datas ou declarações. Sempre responde apenas JSON válido.";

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

  const provider = resolveProvider(requestedProvider);
  const focusedSources = selectFocusedSources(sourceArticles, primaryArticleId, focus);

  // Enrich sources with real article body text + visual clues about the original photo
  const enrichedDetails = await Promise.all(
    focusedSources.map((a) =>
      a.url?.startsWith("http")
        ? extractArticleDetails(a.url)
        : Promise.resolve({ text: "", photoHint: "" })
    )
  );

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
      return [
        `[Fonte ${i + 1}] ${a.source}`,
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
  const writerPrompt = `Você é o **Redator** do Diário do Carioca (odiariocarioca.com.br).

## Categoria: ${category.toUpperCase()} (${categoryContext})
Tom: ${toneDesc}.${focusInstruction}

## Fontes da pauta única (use SOMENTE estes fatos):
${sourceSummary}

## Regras inegociáveis:
1. Foque em UMA história central — não misture assuntos desconexos.
2. ZERO invenção: não crie datas, horários, ruas, números ou declarações ausentes nas fontes.
3. Escreva 100% com suas palavras, sem copiar frases das fontes.
4. Tamanho proporcional aos fatos: entre 380 e 680 palavras densas (nunca encha linguiça).
5. Estrutura mobile: parágrafos curtos (2 a 3 linhas cada), 3 subtítulos <h2> escaneáveis e fechamento prático <h2>O que muda para o carioca</h2> (ou <h2>Serviço</h2>) se houver dados práticos. Quando fizer sentido e for 100% sustentado pelas fontes, inclua ao final <h2>Perguntas frequentes</h2> com 2 pares curtos de <h3>Pergunta direta?</h3><p>Resposta objetiva em 1 a 2 frases.</p> (sem inventar fatos).
6. Cite naturalmente o veículo ou órgão oficial de origem no texto.
7. Formatação editorial limpa: NÃO repita o texto de "description" (lead) no primeiro parágrafo (ele já aparece como linha fina acima da foto). Destaque 1 a 2 dados, datas ou locais-chave por seção com <strong> (nunca frases inteiras). Use <ul><li> ao enumerar 3 ou mais itens concretos (horários, serviço, cardápio, roteiro). Use <blockquote><p>...</p></blockquote> apenas para falas diretas reais presentes nas fontes (nunca invente citações).
8. PROIBIDO usar clichês de IA: ${ANTI_CLICHE_LIST}.

## Responda APENAS com JSON válido:
{
  "title": "Título factual entre 60 e 80 caracteres",
  "description": "Lead direto em até 160 caracteres",
  "content": "HTML semântico (<p>, <h2>, <h3>, <strong>, <ul><li>, <blockquote>). Sem <h1>.",
  "tags": ["tag1", "tag2", "tag3", "tag4"],
  "sources": ["Nome da fonte 1"]
}`;

  const draftRaw = await callLLM(writerPrompt, provider, SYSTEM_JOURNALIST);
  const draft = parseJsonFromLLM<{
    title: string;
    description: string;
    content: string;
    tags?: string[];
    sources?: string[];
  }>(draftRaw);

  if (!draft.title || !draft.description || !draft.content) {
    throw new Error("Rascunho inicial da IA incompleto.");
  }

  // ── ETAPA 2: EDITOR CHEFE (revisão factual, corte de clichês, 3 títulos, nota) ─
  const editorPrompt = `Você é o **Editor Chefe** do Diário do Carioca. Revise rigorosamente o rascunho abaixo confrontando-o com os fatos das fontes.

## Fontes originais:
${sourceSummary}

## Rascunho do Redator:
Título: ${draft.title}
Lead: ${draft.description}
${primaryPhotoHint ? `Foto original da fonte (pista visual): ${primaryPhotoHint}` : ""}
Corpo HTML:
${draft.content}

## Checklist do Editor Chefe:
1. Remova QUALQUER frase vazia, repetição ou clichê de IA (${ANTI_CLICHE_LIST}).
2. Remova ou corrija qualquer dado não sustentado pelas fontes.
3. Quebre parágrafos longos em blocos curtos (2–3 linhas) adequados para celular e anúncios in-article. Garanta que o 1º <p> NÃO repita o lead ("description"), mantenha <strong> pontual em números/datas/locais, <ul><li> em listas de 3+ itens e <blockquote><p>...</p></blockquote> somente para citações reais das fontes.
4. Gere exatamente 3 opções de título fortes para Google Discover (60–80 caracteres, factuais, que gerem curiosidade real sem clickbait enganoso e sem CAIXA ALTA). Escolha a melhor em "title".
5. Dê uma nota honesta "qualityScore" de 0 a 10 (use < 7.5 se faltarem fatos concretos ou o texto estiver raso).
6. Liste de 2 a 4 observações curtas em "reviewNotes".
7. Sugira "visualSubject" (o que a foto de capa deve mostrar em PT-BR) e exatamente 3 buscas concretas em INGLÊS ("imageSearchQueries", 2–4 palavras cada, cenas reais fotografáveis para Pexels/Pixabay — sem nomes de pessoas famosas ou marcas protegidas).

## Responda APENAS com JSON válido:
{
  "title": "Melhor título escolhido",
  "titleOptions": ["Opção 1", "Opção 2", "Opção 3"],
  "description": "Lead final direto (máx 160 caracteres)",
  "content": "HTML final revisado (<p>, <h2>, <h3>, <strong>, <ul><li>, <blockquote>)",
  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5"],
  "qualityScore": 8.4,
  "reviewNotes": ["Observação 1", "Observação 2"],
  "visualSubject": "Cena visual ideal para a capa",
  "imageSearchQueries": ["query 1", "query 2", "query 3"]
}`;

  let finalData: {
    title: string;
    titleOptions: string[];
    description: string;
    content: string;
    tags: string[];
    qualityScore: number;
    reviewNotes: string[];
    visualSubject?: string;
    imageSearchQueries?: string[];
  };

  try {
    const editedRaw = await callLLM(editorPrompt, provider, SYSTEM_JOURNALIST);
    const edited = parseJsonFromLLM<typeof finalData>(editedRaw);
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
      visualSubject: edited.visualSubject,
      imageSearchQueries: Array.isArray(edited.imageSearchQueries)
        ? edited.imageSearchQueries.map((q) => String(q || "").trim()).filter(Boolean).slice(0, 3)
        : undefined,
    };
  } catch {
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

  // Always fetch a DISTINCT, context-verified image >= 1200px — never reuse source article photos
  const usedSet = new Set(usedImageUrls);
  for (const s of focusedSources) {
    if (s.imageUrl) usedSet.add(s.imageUrl);
  }
  const photoPick = await selectContextualImageWithAI({
    title: finalData.title,
    description: finalData.description,
    category,
    tags: finalData.tags,
    originalPhotoHint: primaryPhotoHint,
    imageSearchQueries: finalData.imageSearchQueries,
    visualSubject: finalData.visualSubject,
    usedImageUrls: Array.from(usedSet),
    provider,
  });
  const imageUrl = photoPick.imageUrl;

  return {
    title: finalData.title,
    titleOptions: finalData.titleOptions,
    description: finalData.description,
    content: finalData.content,
    category,
    tags: finalData.tags,
    sources: focusedSources.map((a) => a.source).filter((v, i, arr) => arr.indexOf(v) === i),
    sourceUrls: focusedSources.map((a) => a.url).filter((u): u is string => Boolean(u)),
    imageUrl: imageUrl || undefined,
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
  const provider = resolveProvider(input.provider || "auto");

  const prompt = `Você é o **Editor Chefe** do Diário do Carioca (${input.category.toUpperCase()}). Revise a matéria abaixo mantendo todos os fatos originais.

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

  const raw = await callLLM(prompt, provider, SYSTEM_JOURNALIST);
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
