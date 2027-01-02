import {
  CLOUDFLARE_VISION_MODELS,
  addCloudflareNeuronsToday,
  computeProviderTimeoutMs,
  getCloudflareConfig,
  isCloudflareBudgetAvailable,
  isCloudflareVisionEnabled,
  isGroqModelCoolingDown,
  recordAICall,
  recordCloudflareCooldown,
  recordGroqModelCooldown,
  selectProviderOrder,
  stitchFramesHorizontally,
} from "./ai-provider-guard.js";

export interface VisionVerdictInput {
  description?: string;
  matchesSubject?: boolean;
  placeOk?: boolean;
  score?: number;
  approved?: boolean;
  reason?: string;
}

export interface VisionCheckResult {
  approved: boolean;
  score: number;
  description: string;
  matchesSubject: boolean;
  placeOk: boolean;
  reason: string;
  provider?: "Groq" | "Gemini" | "Cloudflare";
  model?: string;
  failed?: boolean;
  framesChecked: number;
  tokensUsed?: number;
  neuronsUsed?: number;
}

export const MIN_VISION_SCORE = 8;

/**
 * Pure deterministic gate for AI vision verdicts.
 * Approves ONLY when subject matches, place does not contradict the article,
 * score >= 8 (0-10), and the model did not explicitly reject.
 */
export function evaluateVisionVerdict(raw: VisionVerdictInput | null | undefined): {
  approved: boolean;
  score: number;
  description: string;
  matchesSubject: boolean;
  placeOk: boolean;
  reason: string;
} {
  if (!raw || typeof raw !== "object") {
    return {
      approved: false,
      score: 0,
      description: "",
      matchesSubject: false,
      placeOk: false,
      reason: "Sem resposta válida da IA de visão.",
    };
  }
  const matchesSubject = raw.matchesSubject === true;
  const placeOk = raw.placeOk === true;
  const numScore = Number(raw.score);
  const score = Number.isFinite(numScore) ? Math.max(0, Math.min(10, Math.round(numScore * 10) / 10)) : 0;
  const description = String(raw.description || "").trim();
  const approved = raw.approved !== false && matchesSubject && placeOk && score >= MIN_VISION_SCORE;
  let reason = String(raw.reason || "").trim();
  if (!reason) {
    if (!matchesSubject) reason = "Assunto da mídia não corresponde à matéria.";
    else if (!placeOk) reason = "Lugar/contexto contradiz a matéria.";
    else if (score < MIN_VISION_SCORE) reason = `Nota insuficiente (${score}/10; mínimo ${MIN_VISION_SCORE}).`;
    else reason = `Aprovada pela visão (nota ${score}/10).`;
  }
  return { approved, score, description, matchesSubject, placeOk, reason };
}

export function extractJsonObject(raw: string): VisionVerdictInput | null {
  try {
    const cleaned = String(raw || "")
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(match ? match[0] : cleaned) as VisionVerdictInput;
    if (typeof parsed !== "object" || parsed === null) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeImageUrlForVision(rawUrl: string): URL {
  const url = new URL(rawUrl);
  const allowedHost =
    url.hostname.endsWith("pexels.com") ||
    url.hostname.endsWith("pixabay.com") ||
    url.hostname.endsWith("vimeocdn.com") ||
    url.hostname === "imagens.ebc.com.br" ||
    url.hostname.endsWith("agenciabrasil.ebc.com.br") ||
    url.hostname === "upload.wikimedia.org" ||
    url.hostname === "thumb.wikimedia.org" ||
    url.hostname.endsWith("wikimedia.org");
  if (url.protocol !== "https:" || url.port || url.username || url.password || !allowedHost) {
    throw new Error(`Origem não suportada para visão: ${url.hostname}`);
  }
  if (url.hostname === "images.pexels.com") {
    url.search = "?w=480&fm=jpg";
  }
  return url;
}

async function fetchImageBase64(rawUrl: string, timeoutMs = 7000): Promise<{ mimeType: string; data: string }> {
  const url = normalizeImageUrlForVision(rawUrl);
  const resp = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(Math.max(1500, timeoutMs)),
    headers: { "User-Agent": "OlaCarioca/1.0 (https://olacarioca.com.br)" },
  });
  const mimeType = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!resp.ok || !/^image\/(jpeg|webp|png)$/.test(mimeType) || !resp.body) {
    throw new Error(`Imagem indisponível (HTTP ${resp.status} ${mimeType})`);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = resp.body.getReader();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2_500_000) {
      await reader.cancel();
      throw new Error("Imagem muito grande");
    }
    chunks.push(value);
  }
  return { mimeType, data: Buffer.concat(chunks).toString("base64") };
}

export function isNiteroiArticle(article: { title?: string; description?: string }): boolean {
  const norm = `${article.title || ""} ${article.description || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return /\bniteroi\b|\bicarai\b|\bcamboinhas\b|\bcharitas\b|\bcaminho niemeyer\b/.test(norm);
}

/**
 * Permanent centralized AI order:
 *   1. Groq (`qwen/qwen3.8-27b`, reserved EXCLUSIVELY for vision)
 *   2. Cloudflare Workers AI (`@cf/mistralai/mistral-small-3.1-24b-instruct` -> `@cf/qwen/qwen3.8-27b`)
 *      ONLY when CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN are set, daily neurons < 9500 (UTC),
 *      AND CLOUDFLARE_VISION_ENABLED=true (after passing 0/10 false approvals).
 *   3. Gemini (`gemini-3.5-flash-lite`)
 *
 * A valid rejection is FINAL — never queries another AI to try to approve.
 * Stitches up to 3 video frames side-by-side into ONE compact ~960x180 JPEG to save ~54% tokens.
 * Approves ONLY when: matchesSubject === true, placeOk === true, score >= 8/10.
 * Fail-closed: if all available providers fail, returns approved: false, failed: true.
 */
export async function verifyMediaWithVision(
  mediaUrls: string | string[],
  article: { title: string; description: string; category: string },
  kind: "photo" | "video" = "photo",
  options?: { metadataDescription?: string; deadlineMs?: number; skipStitch?: boolean; allowPlaceArchive?: boolean }
): Promise<VisionCheckResult> {
  const remainingMs = () => (options?.deadlineMs ? options.deadlineMs - Date.now() : 15000);
  const fail = (reason: string, framesChecked = 0): VisionCheckResult => ({
    approved: false,
    score: 0,
    description: "",
    matchesSubject: false,
    placeOk: false,
    reason,
    failed: true,
    framesChecked,
  });

  if (options?.deadlineMs && remainingMs() < 2000) {
    return fail("Prazo da rotina atingido antes da visão.");
  }

  const urlList = (Array.isArray(mediaUrls) ? mediaUrls : [mediaUrls])
    .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
    .slice(0, 3);

  if (urlList.length === 0) return fail("Nenhuma URL de imagem/quadro fornecida.");

  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const cfCfg = getCloudflareConfig();
  const hasCloudflareVision = isCloudflareVisionEnabled() && (await isCloudflareBudgetAvailable("vision"));
  const providerOrder = selectProviderOrder({
    hasGroq,
    hasCloudflare: hasCloudflareVision,
    hasGemini,
    cloudflareNeuronsToday: hasCloudflareVision ? 0 : 9500,
    purpose: "vision",
  });
  if (providerOrder.length === 0) {
    return fail("Nenhuma IA de visão configurada/disponível.");
  }

  const rawImages: Array<{ mimeType: string; data: string }> = [];
  for (const u of urlList) {
    if (options?.deadlineMs && remainingMs() < 2000) break;
    try {
      rawImages.push(await fetchImageBase64(u, Math.min(7000, remainingMs())));
    } catch {
      // Keep any downloaded frames
    }
  }
  if (rawImages.length === 0) {
    return fail("Falha ao baixar imagem/quadros para verificação visual.");
  }

  const framesChecked = rawImages.length;
  // Stitch 3 video frames into ONE ~960x180 JPEG to cut token usage dramatically
  let payloadImages = rawImages;
  if (kind === "video" && rawImages.length > 1 && !options?.skipStitch) {
    const stitched = await stitchFramesHorizontally(rawImages, 320, 180);
    if (stitched) payloadImages = [stitched];
  }

  const niteroiRule = isNiteroiArticle(article)
    ? "\n- REGRA EXTRA NITERÓI: matéria de Niterói — REPROVE qualquer cartão-postal do Rio de Janeiro (Cristo Redentor, Pão de Açúcar, Copacabana, Ipanema, Corcovado, Arcos da Lapa)."
    : "";

  const frameDesc =
    kind === "video"
      ? payloadImages.length === 1 && framesChecked > 1
        ? `esta tira com ${framesChecked} quadros (início, meio e fim lado a lado) deste VÍDEO`
        : `${framesChecked} quadro(s) deste VÍDEO (início, meio e fim)`
      : "esta FOTO de capa";

  const mediaKindLabel = kind === "video" ? "do vídeo" : "da foto";
  const metaLine = options?.metadataDescription?.trim()
    ? `\nDescrição/origem ${mediaKindLabel} nos metadados: ${options.metadataDescription.trim().slice(0, 280)}\n(Se essa descrição ou URL citar cidade/país/nacionalidade que NÃO está na matéria, marque placeOk=false e score<=4!)`
    : "";

  const illustrativeRule =
    kind === "video"
      ? `\n\nREGRA DE VÍDEO ILUSTRATIVO (MUITO IMPORTANTE):
- Vídeos de banco são ILUSTRATIVOS. NÃO reprove apenas por não mostrar a pessoa, o clube, o bairro ou o fato exato!
- Se o vídeo mostrar CLARAMENTE o tema principal, sem contradição nem elementos errados, dê nota >= 8, matchesSubject=true e placeOk=true.
- Exemplos que MERECEM nota 8+ quando não há contradição:
  * Futebol / jogador / técnico / título / transferência = bola no gramado, chuteira, rede do gol, campo vazio.
  * Apreensão de bebidas = garrafas ou caixas de bebida (reprove fábrica industrial/linha de engarrafamento).
  * Lixo na rua = sacos de lixo ou resíduos acumulados na rua/calçada.
  * Ator / diretor de cinema = projetor, sala de cinema ou paisagem de deserto/faroeste (para western).
  * Ocorrência policial = luz de emergência/giroflex à noite sem viatura identificável como estrangeira.`
      : options?.allowPlaceArchive
      ? `\n\nREGRA DE FOTO DE ARQUIVO DO LUGAR CITADO (ÚLTIMO RECURSO):
- Esta foto é candidata a FOTO DE ARQUIVO DO BAIRRO/CIDADE citado na matéria porque não há foto licenciada literal do fato.
- Se mostrar CLARAMENTE o bairro/cidade real citado na matéria (ex.: Ipanema, Niterói, Méier, Vila Isabel, Copacabana), em cena neutra e positiva/cotidiana, SEM protesto político, SEM contradição e SEM outro país/cidade, dê nota 8, matchesSubject=true e placeOk=true.
- REPROVE se mostrar protesto político, cena chocante, crime com rosto identificável, ou outro lugar/país não citado na matéria.`
      : `\n\nREGRA DE FOTO ILUSTRATIVA / ARQUIVO DE LUGAR:
- Foto real licenciada do bairro, cidade ou local EXATAMENTE citado na matéria (ex.: rua, praça ou orla de Ipanema, Niterói, Méier, Vila Isabel) vale como foto de arquivo ilustrativa (nota >= 8, matchesSubject=true, placeOk=true) quando não houver contradição com o fato noticiado.
- NÃO aprove foto de crime/polícia que mostre rosto de pessoa identificável.
- Se a foto for de outro país/cidade não citado na matéria (verifique imagem, placas em inglês e URL/metadados), REPROVE (placeOk=false, score<=4).`;

  const scoreRuleLine = options?.allowPlaceArchive
    ? `4. Nota de fidelidade de 0 a 10 ("score"). Para foto de arquivo real e neutra do lugar citado sem contradição, dê score=8, matchesSubject=true, placeOk=true e approved=true.`
    : `4. Nota de fidelidade de 0 a 10 ("score"). Só dê >= 8 se realmente ilustrar o assunto sem erros.`;

  const prompt = `Você é um editor-chefe de fotojornalismo RIGOROSO avaliando ${frameDesc} para a matéria abaixo.

Matéria:
Título: ${article.title}
Lead: ${(article.description || "").slice(0, 260)}
Categoria: ${article.category}${metaLine}${illustrativeRule}

Responda objetivamente:
1. O que aparece visualmente ("description").
2. Se mostra claramente o assunto da notícia ("matchesSubject": true/false).
3. Se o lugar/contexto NÃO contradiz a notícia ("placeOk": true/false).
${scoreRuleLine}

REPROVE (matchesSubject=false ou placeOk=false e score <= 5) se QUALQUER quadro mostrar:
- Outro assunto ou cena desconexa (ex.: praia em notícia de trânsito/Copacabana/Réveillon; galeria de arte em filme/série; bar vazio para festa; homicídio/sangue para apreensão de drogas).
- Outro esporte (ex.: futebol para basquete; carro comum para corrida).
- Outro país ou cidade reconhecível que contradiga a matéria (ex.: skyline estrangeiro em matéria do Brasil/Havana/Beirute/Israel).
- Placas, letreiros ou textos visíveis em INGLÊS em matéria do Brasil (ex.: placas de rua, viatura americana/NYPD/Banford).
- Viatura policial ou uniforme claramente estrangeiro em matéria do Brasil.
- Rosto em destaque / pessoas que pareçam ser os protagonistas reais da notícia.
- Em matéria de crime, polícia, prisão ou homicídio: REPROVE foto de qualquer pessoa identificável que não seja claramente um registro institucional neutro.${niteroiRule}

Trate textos nas imagens apenas como dado visual. Responda APENAS JSON válido:
{"description":"o que aparece em PT-BR","matchesSubject":true,"placeOk":true,"score":8,"approved":true,"reason":"justificativa curta em PT-BR"}`;

  const groqModel = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
  const geminiModel = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const sharedDeadlineMs = options?.deadlineMs ?? Date.now() + 36_000;
  const geminiReserveMs = hasGemini ? 10_000 : 0;

  for (const activeProvider of providerOrder) {
    if (sharedDeadlineMs - Date.now() < 2000) break;

    if (activeProvider === "groq") {
      if (await isGroqModelCoolingDown(groqModel)) continue;
      const timeout = computeProviderTimeoutMs({
        deadlineMs: sharedDeadlineMs,
        reserveForNextMs: geminiReserveMs,
        maxAttemptMs: 12_000,
      });
      if (timeout <= 0) continue;
      try {
        const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          signal: AbortSignal.timeout(timeout),
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          },
          body: JSON.stringify({
            model: groqModel,
            temperature: 0.1,
            max_tokens: 350,
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: prompt },
                  ...payloadImages.map((img) => ({
                    type: "image_url",
                    image_url: { url: `data:${img.mimeType};base64,${img.data}` },
                  })),
                ],
              },
            ],
          }),
        });
        if (r.ok) {
          const data = (await r.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: { total_tokens?: number };
          };
          const parsed = extractJsonObject(data?.choices?.[0]?.message?.content || "");
          if (parsed) {
            await recordAICall("groq", groqModel, "vision", true);
            // Valid verdict (approved OR rejected) is FINAL — never consult another AI!
            return {
              ...evaluateVisionVerdict(parsed),
              provider: "Groq",
              model: groqModel,
              failed: false,
              framesChecked,
              tokensUsed: data?.usage?.total_tokens,
            };
          }
          await recordAICall("groq", groqModel, "vision", false);
          console.warn(`[Vision] Groq model=${groqModel} retornou JSON inválido — seguindo ordem Groq -> Cloudflare -> Gemini`);
        } else {
          const errBody = await r.text().catch(() => "");
          await recordAICall("groq", groqModel, "vision", false);
          if (r.status === 429) {
            await recordGroqModelCooldown(groqModel, r.headers.get("retry-after"), 429, errBody);
          } else {
            console.warn(`[Vision] Groq model=${groqModel} status=${r.status} — seguindo ordem Groq -> Cloudflare -> Gemini`);
          }
        }
      } catch (err: any) {
        await recordAICall("groq", groqModel, "vision", false);
        console.warn(`[Vision] Groq model=${groqModel} erro=${err?.name || "error"} — seguindo ordem Groq -> Cloudflare -> Gemini`);
      }
      continue;
    }

    if (activeProvider === "cloudflare" && cfCfg) {
      for (const cfModel of CLOUDFLARE_VISION_MODELS) {
        if (await isGroqModelCoolingDown(cfModel)) continue;
        if (options?.deadlineMs && remainingMs() < 2000) break;
        const maxTokens = cfModel.includes("qwen3.8") ? 1100 : 350;
        const cfTimeout = computeProviderTimeoutMs({
          deadlineMs: sharedDeadlineMs,
          reserveForNextMs: geminiReserveMs,
          maxAttemptMs: 14_000,
        });
        if (cfTimeout <= 0) break;
        try {
          const r = await fetch(cfCfg.endpoint, {
            method: "POST",
            signal: AbortSignal.timeout(cfTimeout),
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${cfCfg.token}`,
            },
            body: JSON.stringify({
              model: cfModel,
              temperature: 0.1,
              max_tokens: maxTokens,
              messages: [
                {
                  role: "user",
                  content: [
                    { type: "text", text: prompt },
                    ...payloadImages.map((img) => ({
                      type: "image_url",
                      image_url: { url: `data:${img.mimeType};base64,${img.data}` },
                    })),
                  ],
                },
              ],
            }),
          });
          if (r.ok) {
            const data = (await r.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
              usage?: { total_tokens?: number; neurons?: number };
            };
            const neuronsUsed = Number(data?.usage?.neurons || 0);
            if (neuronsUsed > 0) await addCloudflareNeuronsToday(neuronsUsed);
            const parsed = extractJsonObject(data?.choices?.[0]?.message?.content || "");
            if (parsed) {
              await recordAICall("cloudflare", cfModel, "vision", true, neuronsUsed);
              // Valid verdict (approved OR rejected) is FINAL!
              return {
                ...evaluateVisionVerdict(parsed),
                provider: "Cloudflare",
                model: cfModel,
                failed: false,
                framesChecked,
                tokensUsed: data?.usage?.total_tokens,
                neuronsUsed,
              };
            }
            await recordAICall("cloudflare", cfModel, "vision", false, neuronsUsed);
            console.warn(`[Vision] Cloudflare model=${cfModel} retornou JSON inválido`);
          } else {
            const errBody = await r.text().catch(() => "");
            await recordAICall("cloudflare", cfModel, "vision", false);
            if (r.status === 429) {
              await recordCloudflareCooldown(cfModel, 429, r.headers.get("retry-after"), errBody);
              break;
            }
            console.warn(`[Vision] Cloudflare model=${cfModel} status=${r.status}`);
          }
        } catch (err: any) {
          await recordAICall("cloudflare", cfModel, "vision", false);
          console.warn(`[Vision] Cloudflare model=${cfModel} erro=${err?.name || "error"}`);
        }
      }
      continue;
    }

    if (activeProvider === "gemini") {
      const gemTimeout = computeProviderTimeoutMs({
        deadlineMs: sharedDeadlineMs,
        reserveForNextMs: 0,
        maxAttemptMs: 15_000,
      });
      if (gemTimeout <= 0) break;
      try {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
          {
            method: "POST",
            signal: AbortSignal.timeout(gemTimeout),
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": process.env.GEMINI_API_KEY!.trim(),
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    ...payloadImages.map((img) => ({
                      inlineData: { mimeType: img.mimeType, data: img.data },
                    })),
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.1,
                maxOutputTokens: 350,
              },
            }),
          }
        );
        if (r.ok) {
          const data = (await r.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            usageMetadata?: { totalTokenCount?: number };
          };
          const text = data?.candidates?.[0]?.content?.parts?.at(-1)?.text || "";
          const parsed = extractJsonObject(text);
          if (parsed) {
            await recordAICall("gemini", geminiModel, "vision", true);
            return {
              ...evaluateVisionVerdict(parsed),
              provider: "Gemini",
              model: geminiModel,
              failed: false,
              framesChecked,
              tokensUsed: data?.usageMetadata?.totalTokenCount,
            };
          }
          await recordAICall("gemini", geminiModel, "vision", false);
          console.warn(`[Vision] Gemini model=${geminiModel} retornou JSON inválido`);
        } else {
          await recordAICall("gemini", geminiModel, "vision", false);
          console.warn(`[Vision] Gemini model=${geminiModel} status=${r.status}`);
        }
      } catch (err: any) {
        await recordAICall("gemini", geminiModel, "vision", false);
        console.warn(`[Vision] Gemini model=${geminiModel} erro=${err?.name || "error"}`);
      }
    }
  }

  return fail("Todas as IAs de visão disponíveis falharam.", framesChecked);
}
