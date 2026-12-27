import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import type { NewsCategory } from "../../shared/schema.js";
import { DAILY_EDITORIAL_VIDEO_QUOTA } from "./stock-video-service.js";

export type DailyMediaMode = "auto" | "photo" | "video";

export interface EditorialSettings {
  enabledCategories: NewsCategory[];
  dailyMediaMode: DailyMediaMode;
  dailyVideoQuota: number;
  updatedAt: string | null;
}

export const SELECTABLE_AI_CATEGORIES: NewsCategory[] = [
  "cidade",
  "geral",
  "esportes",
  "shows",
  "gastronomia",
  "cultura",
  "vida-noturna",
  "internacional",
  "regiao-metropolitana",
];

const DEFAULT_ENABLED_CATEGORIES: NewsCategory[] = [
  "cidade",
  "geral",
  "esportes",
  "shows",
  "gastronomia",
  "cultura",
  "vida-noturna",
  "internacional",
];

const VALID_CATEGORY_SET = new Set<string>(SELECTABLE_AI_CATEGORIES);

const DEFAULT_SETTINGS: EditorialSettings = {
  enabledCategories: [...DEFAULT_ENABLED_CATEGORIES],
  dailyMediaMode: "auto",
  dailyVideoQuota: DAILY_EDITORIAL_VIDEO_QUOTA,
  updatedAt: null,
};

let cache: { data: EditorialSettings; expiresAt: number } | null = null;
const CACHE_TTL_MS = 15_000;

function normalizeMediaMode(value: unknown): DailyMediaMode {
  return value === "photo" || value === "video" || value === "auto" ? value : "auto";
}

function normalizeCategories(raw: unknown): NewsCategory[] {
  const arr = Array.isArray(raw) ? raw : [];
  const filtered = arr
    .filter((c): c is NewsCategory => typeof c === "string" && VALID_CATEGORY_SET.has(c));
  const unique = Array.from(new Set(filtered));
  return unique.length > 0 ? unique : [...DEFAULT_ENABLED_CATEGORIES];
}

export async function getEditorialSettings(forceFresh = false): Promise<EditorialSettings> {
  if (!forceFresh && cache && cache.expiresAt > Date.now()) {
    return cache.data;
  }

  try {
    const rows: any = await db.execute(sql`
      SELECT enabled_categories, daily_media_mode, daily_video_quota, updated_at
      FROM editorial_settings
      WHERE id = 'default'
      LIMIT 1
    `);
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row) {
      const data = { ...DEFAULT_SETTINGS };
      cache = { data, expiresAt: Date.now() + CACHE_TTL_MS };
      return data;
    }

    const parsedCats =
      typeof row.enabled_categories === "string"
        ? JSON.parse(row.enabled_categories)
        : row.enabled_categories;

    const data: EditorialSettings = {
      enabledCategories: normalizeCategories(parsedCats),
      dailyMediaMode: normalizeMediaMode(row.daily_media_mode),
      dailyVideoQuota: Math.max(0, Math.min(15, Number(row.daily_video_quota ?? DAILY_EDITORIAL_VIDEO_QUOTA))),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
    cache = { data, expiresAt: Date.now() + CACHE_TTL_MS };
    return data;
  } catch (err: any) {
    console.warn("[EditorialSettings] fallback para padrão:", err?.message || err);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveEditorialSettings(input: {
  enabledCategories?: string[];
  dailyMediaMode?: string;
  dailyVideoQuota?: number;
}): Promise<EditorialSettings> {
  const current = await getEditorialSettings(true);
  const categories =
    input.enabledCategories !== undefined
      ? Array.from(
          new Set(
            input.enabledCategories.filter(
              (c): c is NewsCategory => typeof c === "string" && VALID_CATEGORY_SET.has(c)
            )
          )
        )
      : current.enabledCategories;

  if (categories.length === 0) {
    throw new Error("Selecione pelo menos uma editoria para a IA.");
  }

  const dailyMediaMode =
    input.dailyMediaMode !== undefined
      ? normalizeMediaMode(input.dailyMediaMode)
      : current.dailyMediaMode;

  const dailyVideoQuota =
    input.dailyVideoQuota !== undefined && Number.isFinite(Number(input.dailyVideoQuota))
      ? Math.max(0, Math.min(15, Math.round(Number(input.dailyVideoQuota))))
      : current.dailyVideoQuota;

  const payload = JSON.stringify(categories);
  await db.execute(sql`
    INSERT INTO editorial_settings (id, enabled_categories, daily_media_mode, daily_video_quota, updated_at)
    VALUES ('default', ${payload}::jsonb, ${dailyMediaMode}, ${dailyVideoQuota}, NOW())
    ON CONFLICT (id)
    DO UPDATE SET
      enabled_categories = EXCLUDED.enabled_categories,
      daily_media_mode = EXCLUDED.daily_media_mode,
      daily_video_quota = EXCLUDED.daily_video_quota,
      updated_at = NOW()
  `);

  const updated: EditorialSettings = {
    enabledCategories: categories,
    dailyMediaMode,
    dailyVideoQuota,
    updatedAt: new Date().toISOString(),
  };
  cache = { data: updated, expiresAt: Date.now() + CACHE_TTL_MS };
  return updated;
}
