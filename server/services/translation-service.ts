import axios from "axios";
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { articleTranslations, type NewsArticle } from "../../shared/schema.js";

export type SupportedLang = "pt" | "en" | "es";

export function parseLang(raw?: unknown): SupportedLang {
  const val = String(raw || "").toLowerCase().trim();
  if (val === "en" || val.startsWith("en-")) return "en";
  if (val === "es" || val.startsWith("es-")) return "es";
  return "pt";
}

const LANG_NAMES: Record<"en" | "es", string> = {
  en: "English (US journalistic style)",
  es: "Spanish (neutral Latin American journalistic style)",
};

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

async function callTranslateLLM(prompt: string, maxTokens = 2400): Promise<string> {
  if (process.env.GROQ_API_KEY) {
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
            {
              role: "system",
              content:
                "You are a precise Brazilian news translator. Preserve facts, names, places, numbers, and HTML tags exactly. Always reply with valid JSON only.",
            },
            { role: "user", content: prompt },
          ],
          temperature: 0.2,
          max_tokens: maxTokens,
          response_format: { type: "json_object" },
        };
        if (model.startsWith("openai/gpt-oss")) {
          body.reasoning_effort = "low";
        }

        const resp = await axios.post(
          "https://api.groq.com/openai/v1/chat/completions",
          body,
          {
            timeout: 25000,
            headers: {
              Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
              "Content-Type": "application/json",
            },
          }
        );
        const content = resp.data?.choices?.[0]?.message?.content || "";
        if (content.trim()) return content;
        lastErr = new Error(`Empty response from ${model}`);
      } catch (err: any) {
        lastErr = err;
        const status = err?.response?.status;
        console.warn(`[i18n] Groq model ${model} failed (${status || err?.message}), trying next...`);
      }
    }
    throw lastErr || new Error("All Groq translation models failed");
  }

  if (process.env.GEMINI_API_KEY) {
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    });
    const res = await model.generateContent(prompt);
    return res.response.text();
  }

  if (process.env.ANTHROPIC_API_KEY) {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const resp = await client.messages.create({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6",
      max_tokens: maxTokens,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: prompt }],
    });
    const block = resp.content.find((b) => b.type === "text");
    return block && "text" in block ? block.text : "";
  }

  throw new Error("No AI provider configured for translation");
}

export async function translateArticlesList(
  articles: NewsArticle[],
  lang: SupportedLang
): Promise<{ articles: NewsArticle[]; complete: boolean }> {
  if (lang === "pt" || articles.length === 0) {
    return { articles, complete: true };
  }

  const ids = articles.map((a) => a.id).filter(Boolean);
  if (ids.length === 0) {
    return { articles, complete: true };
  }

  const cacheMap = new Map<string, { title: string; description: string }>();
  try {
    const cachedRows = await db
      .select({
        articleId: articleTranslations.articleId,
        title: articleTranslations.title,
        description: articleTranslations.description,
      })
      .from(articleTranslations)
      .where(and(eq(articleTranslations.lang, lang), inArray(articleTranslations.articleId, ids)));

    for (const row of cachedRows) {
      cacheMap.set(row.articleId, { title: row.title, description: row.description });
    }
  } catch (err: any) {
    console.warn("[i18n] Cache lookup failed:", err?.message || err);
  }

  const missingAll = articles.filter((a) => !cacheMap.has(a.id)).slice(0, 16);
  // Process in compact chunks of 8 to stay safely inside Groq's per-minute token window
  for (let i = 0; i < missingAll.length; i += 8) {
    const chunk = missingAll.slice(i, i + 8);
    try {
      const payload = chunk.map((a, idx) => ({
        i: idx,
        t: a.title,
        d: (a.description || "").slice(0, 200),
      }));

      const prompt = `Translate each news headline ("t") and short summary ("d") from Portuguese to ${LANG_NAMES[lang]}.
Keep proper nouns (Rio de Janeiro, Copacabana, Flamengo, Fluminense, Vasco, Botafogo, Maracanã, Brazil, etc.) accurate.
Return ONLY valid JSON: {"items":[{"i":0,"t":"...","d":"..."}]}

Input:
${JSON.stringify(payload)}`;

      const raw = await callTranslateLLM(prompt, 2200);
      const parsed = parseJsonObject<{ items?: Array<{ i: number; t: string; d: string }> }>(raw);
      const items = Array.isArray(parsed?.items) ? parsed!.items : [];

      const rowsToInsert: Array<{
        articleId: string;
        lang: string;
        title: string;
        description: string;
        content: null;
      }> = [];

      for (const item of items) {
        const src = chunk[item?.i];
        if (!src || !item?.t) continue;
        const title = String(item.t).trim();
        const description = String(item.d ?? src.description).trim();
        cacheMap.set(src.id, { title, description });
        rowsToInsert.push({
          articleId: src.id,
          lang,
          title,
          description,
          content: null,
        });
      }

      if (rowsToInsert.length > 0) {
        await db
          .insert(articleTranslations)
          .values(rowsToInsert)
          .onConflictDoNothing({
            target: [articleTranslations.articleId, articleTranslations.lang],
          });
      }
    } catch (err: any) {
      console.warn(`[i18n] Batch translation (${lang}) failed:`, err?.message || err);
    }
  }

  const localized = articles.map((a) => {
    const tr = cacheMap.get(a.id);
    if (!tr) return a;
    return {
      ...a,
      title: tr.title || a.title,
      description: tr.description || a.description,
    };
  });

  const complete = articles.every((a) => cacheMap.has(a.id));
  return { articles: localized, complete };
}

export async function translateSingleArticle(
  article: NewsArticle,
  lang: SupportedLang
): Promise<{ article: NewsArticle; complete: boolean }> {
  if (lang === "pt") {
    return { article, complete: true };
  }

  const needsContent = Boolean(article.content && article.content.trim().length > 0);
  try {
    const [cached] = await db
      .select()
      .from(articleTranslations)
      .where(and(eq(articleTranslations.articleId, article.id), eq(articleTranslations.lang, lang)))
      .limit(1);

    if (cached && (!needsContent || (cached.content && cached.content.trim().length > 0))) {
      return {
        article: {
          ...article,
          title: cached.title,
          description: cached.description,
          content: cached.content ?? article.content,
        },
        complete: true,
      };
    }
  } catch (err: any) {
    console.warn("[i18n] Single cache lookup failed:", err?.message || err);
  }

  try {
    const prompt = `Translate this Brazilian news article from Portuguese to ${LANG_NAMES[lang]}.
Rules:
1. Keep all proper nouns, numbers, dates, and URLs accurate.
2. Preserve all HTML tags (<p>, <h2>, <h3>, <strong>, <ul>, <li>, <a>) inside "content" verbatim (translate only the readable text inside them).
3. Reply ONLY with valid JSON: {"title":"...","description":"...","content":"..."}

Input:
${JSON.stringify({
  title: article.title,
  description: article.description || "",
  content: article.content || "",
})}`;

    const raw = await callTranslateLLM(prompt, needsContent ? 4096 : 1200);
    const parsed = parseJsonObject<{ title?: string; description?: string; content?: string }>(raw);
    if (!parsed?.title) return { article, complete: false };

    const translatedTitle = String(parsed.title).trim();
    const translatedDesc = String(parsed.description ?? article.description).trim();
    const translatedContent = needsContent
      ? String(parsed.content ?? article.content).trim()
      : null;

    await db
      .insert(articleTranslations)
      .values({
        articleId: article.id,
        lang,
        title: translatedTitle,
        description: translatedDesc,
        content: translatedContent,
      })
      .onConflictDoUpdate({
        target: [articleTranslations.articleId, articleTranslations.lang],
        set: {
          title: translatedTitle,
          description: translatedDesc,
          content: sql`coalesce(excluded.content, ${articleTranslations.content})`,
        },
      });

    return {
      article: {
        ...article,
        title: translatedTitle,
        description: translatedDesc,
        content: translatedContent ?? article.content,
      },
      complete: true,
    };
  } catch (err: any) {
    console.warn(`[i18n] Single translation (${lang}) failed:`, err?.message || err);
    return { article, complete: false };
  }
}
