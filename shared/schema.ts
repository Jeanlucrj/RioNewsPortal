import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, json, index, uniqueIndex, date, primaryKey, unique, check } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default('editor'),
  isActive: boolean("is_active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
});

export const registerUserSchema = insertUserSchema.pick({
  username: true,
  email: true,
  password: true,
  name: true,
}).extend({
  password: z.string().min(6, "Password must be at least 6 characters"),
  email: z.string().email("Invalid email address"),
  username: z.string().min(3, "Username must be at least 3 characters"),
});

export const loginUserSchema = z.object({
  username: z.string(),
  password: z.string(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Informe a senha atual"),
  newPassword: z.string().min(8, "A nova senha deve ter pelo menos 8 caracteres"),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type RegisterUser = z.infer<typeof registerUserSchema>;
export type LoginUser = z.infer<typeof loginUserSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export interface GuideEntry { title: string; slug: string; start: string; end: string; venue: string }
export interface GuideUpdate { checked: string; updatedAt?: string; entries: GuideEntry[]; mediaMonth?: string; videoUrl?: string; poster?: string; posterCredit?: PhotoCredit; edition?: number }

/**
 * Guarantees that the displayed photoCredit ALWAYS belongs to the displayed image.
 * If a guide has a poster with matching posterCredit, return both.
 * If a guide has a poster WITHOUT posterCredit, fall back to imageUrl + its photoCredit
 * so a wrong credit is never shown under another photographer's image.
 */
export function resolveDisplayedMedia(article: {
  imageUrl?: string | null;
  photoCredit?: PhotoCredit | null;
  guideUpdate?: GuideUpdate | null;
}): { imageUrl?: string; photoCredit?: PhotoCredit } {
  const poster = article.guideUpdate?.poster?.trim() || "";
  const posterCredit = article.guideUpdate?.posterCredit;
  if (poster && posterCredit?.author && posterCredit?.source) {
    return { imageUrl: poster, photoCredit: posterCredit };
  }
  return {
    imageUrl: article.imageUrl || undefined,
    photoCredit: article.photoCredit ?? undefined,
  };
}

export type PhotoMotion = {
  x: number;
  y: number;
  shot: "reveal" | "approach" | "pan-left" | "pan-right" | "portrait";
  provider: "Groq" | "Gemini";
};

export interface PhotoCredit {
  author: string;
  source: "Agência Brasil" | "Wikimedia Commons" | "Pexels" | "Pixabay" | "Olá Carioca";
  license?: string;
  licenseUrl?: string;
  sourceUrl?: string;
  isArchive?: boolean;
  creditLine: string;
}

export const newsArticles = pgTable("news_articles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  slug: text("slug").unique(),
  guideUpdate: json("guide_update").$type<GuideUpdate>(),
  photoMotion: json("photo_motion").$type<PhotoMotion & { image: string }>(),
  photoCredit: json("photo_credit").$type<PhotoCredit>(),
  description: text("description").notNull(),
  content: text("content"),
  imageUrl: text("image_url"),
  imageHash: text("image_hash"),
  duplicateOfId: varchar("duplicate_of_id"),
  dedupePendingSince: timestamp("dedupe_pending_since"),
  category: text("category").notNull(),
  source: text("source").notNull(),
  publishedAt: timestamp("published_at").notNull().defaultNow(),
  url: text("url").notNull().default(''),
  author: text("author"),
  isManual: boolean("is_manual").notNull().default(false),
  isDraft: boolean("is_draft").notNull().default(false),
  views: integer("views").notNull().default(0),
  tags: json("tags").$type<string[]>().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("newsroom_published_title_unique")
    .on(sql`lower(btrim(regexp_replace(${table.title}, '[[:space:]]+', ' ', 'g')))`)
    .where(sql`${table.isManual} AND NOT ${table.isDraft} AND ${table.source} = 'Olá Carioca'`),
  index("idx_news_pub_recent").on(table.isDraft, table.publishedAt),
  index("idx_news_cat_pub").on(table.isDraft, table.category, table.publishedAt),
]);

export const diningCatalog = pgTable("dining_catalog", {
  venueId: text("venue_id").primaryKey(),
  addedOn: date("added_on"),
});

export const diningPicks = pgTable("dining_picks", {
  day: date("day").notNull(),
  position: integer("position").notNull(),
  venueId: text("venue_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.day, table.position] }),
  unique().on(table.day, table.venueId),
  check("dining_picks_position_check", sql`${table.position} BETWEEN 1 AND 5`),
]);

export const articleViewWindows = pgTable("article_view_windows", {
  viewKey: text("view_key").primaryKey(),
  countedAt: timestamp("counted_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("idx_view_windows_time").on(table.countedAt)]);

// Aggregated reader city counts (Vercel geo headers, zero IP stored — LGPD-friendly)
export const readerCityStats = pgTable("reader_city_stats", {
  day: date("day").notNull(),
  city: text("city").notNull(),
  region: text("region").notNull().default(""),
  country: text("country").notNull().default("BR"),
  views: integer("views").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.day, table.city, table.region, table.country] }),
]);

export const articleTranslations = pgTable("article_translations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").notNull(),
  lang: varchar("lang", { length: 5 }).notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  content: text("content"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("idx_article_translations_article_lang").on(table.articleId, table.lang),
]);

export const editorialVideos = pgTable("editorial_videos", {
  articleId: varchar("article_id").primaryKey(),
  videoUrl: text("video_url"),
  posterUrl: text("poster_url"),
  provider: text("provider"),
  query: text("query"),
  description: text("description"),
  matchReason: text("match_reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertNewsArticleSchema = createInsertSchema(newsArticles).omit({
  id: true,
  createdAt: true,
});

export const createNewsArticleSchema = z.object({
  title: z.string().min(1, "Title is required"),
  slug: z.string().optional(),
  description: z.string().min(1, "Description is required"),
  content: z.string().optional(),
  imageUrl: z.string().url("Invalid image URL").optional().or(z.literal('')),
  category: z.enum(['cultura', 'esportes', 'shows', 'gastronomia', 'internacional', 'geral', 'vida-noturna', 'cidade', 'regiao-metropolitana']),
  source: z.string().optional(),
  author: z.string().optional(),
  url: z.string().optional(),
  publishedAt: z.string().optional(),
  isDraft: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
});

export const updateNewsArticleSchema = createNewsArticleSchema.partial();

export type InsertNewsArticle = z.infer<typeof insertNewsArticleSchema>;
export type NewsArticleDB = typeof newsArticles.$inferSelect;
export type CreateNewsArticle = z.infer<typeof createNewsArticleSchema>;
export type UpdateNewsArticle = z.infer<typeof updateNewsArticleSchema>;

export const events = pgTable("events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  description: text("description").notNull(),
  imageUrl: text("image_url"),
  category: text("category").notNull(),
  date: timestamp("date").notNull(),
  time: text("time"),
  venue: text("venue"),
  ticketUrl: text("ticket_url"),
  price: text("price"),
  source: text("source").notNull().default('manual'),
  isManual: boolean("is_manual").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertEventSchema = createInsertSchema(events).omit({
  id: true,
  createdAt: true,
});

export type InsertEvent = z.infer<typeof insertEventSchema>;
export type EventDB = typeof events.$inferSelect;

export const comments = pgTable("comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").notNull(),
  authorName: text("author_name").notNull(),
  authorEmail: text("author_email").notNull(),
  content: text("content").notNull(),
  isApproved: boolean("is_approved").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertCommentSchema = createInsertSchema(comments).omit({
  id: true,
  createdAt: true,
  isApproved: true,
});

export type InsertComment = z.infer<typeof insertCommentSchema>;
export type Comment = typeof comments.$inferSelect;

export const newsletterSubscribers = pgTable("newsletter_subscribers", {
  country: varchar("country", { length: 2 }),
  lang: varchar("lang", { length: 5 }).notNull().default("pt"),
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  subscribedAt: timestamp("subscribed_at").notNull().defaultNow(),
});

export const insertNewsletterSubscriberSchema = createInsertSchema(newsletterSubscribers).omit({
  id: true,
  subscribedAt: true,
});

export type InsertNewsletterSubscriber = z.infer<typeof insertNewsletterSubscriberSchema>;
export type NewsletterSubscriber = typeof newsletterSubscribers.$inferSelect;

export type NewsCategory = 'cultura' | 'esportes' | 'shows' | 'gastronomia' | 'internacional' | 'geral' | 'vida-noturna' | 'cidade' | 'regiao-metropolitana';

export interface NewsArticle {
  photoMotion?: PhotoMotion;
  photoCredit?: PhotoCredit;
  id: string;
  title: string;
  slug?: string;
  guideUpdate?: GuideUpdate;
  description: string;
  content?: string;
  imageUrl?: string;
  imageHash?: string;
  duplicateOfId?: string;
  dedupePendingSince?: string;
  category: NewsCategory;
  source: string;
  publishedAt: string;
  url: string;
  author?: string;
  views?: number;
  tags?: string[];
  isManual?: boolean;
  isDraft?: boolean;
}

export interface SportTeam {
  id: string;
  name: string;
  badge?: string;
  stadium?: string;
  description?: string;
}

export interface SportMatch {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeScore?: number;
  awayScore?: number;
  date: string;
  status: string;
  league?: string;
}

export interface Event {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  imageHash?: string;
  duplicateOfId?: string;
  dedupePendingSince?: string;
  category: NewsCategory;
  date: string;
  time?: string;
  venue?: string;
  ticketUrl?: string;
  price?: string;
}

export const newsArticleSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  content: z.string().optional(),
  imageUrl: z.string().optional(),
  category: z.enum(['cultura', 'esportes', 'shows', 'gastronomia', 'internacional', 'geral', 'vida-noturna', 'cidade', 'regiao-metropolitana']),
  source: z.string(),
  publishedAt: z.string(),
  url: z.string(),
  author: z.string().optional(),
});

export function slugifyTitle(title: string): string {
  const base = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
  return base || "noticia";
}

export const eventSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  imageUrl: z.string().optional(),
  category: z.enum(['cultura', 'esportes', 'shows', 'gastronomia', 'internacional', 'geral', 'vida-noturna', 'cidade', 'regiao-metropolitana']),
  date: z.string(),
  time: z.string().optional(),
  venue: z.string().optional(),
  ticketUrl: z.string().optional(),
  price: z.string().optional(),
});
