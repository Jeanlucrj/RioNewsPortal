import { db } from "../../db/index.js";
import { pickUrgent } from "./urgent-news.js";
import { newsArticles, type NewsCategory } from "../../shared/schema.js";
import { getEditorialSettings, SELECTABLE_AI_CATEGORIES } from "./editorial-settings-service.js";

export const DAILY_AI_QUOTA = Math.max(1, Number(process.env.DAILY_AI_QUOTA) || 15);

export const FRONT_PAGE_CATEGORIES: NewsCategory[] = ["cidade", "geral"];

export const ALL_SECTIONS: NewsCategory[] = [
  "cidade",
  "geral",
  "esportes",
  "shows",
  "gastronomia",
  "cultura",
  "vida-noturna",
  "internacional",
];

const SHIFT_LABELS = ["Manhã", "Tarde", "Noite"];

export type DailySlotRole = "primeira-pagina" | "secao-mais-lida" | "alternancia" | "urgente";

export interface DailyPlanSlot {
  slotNumber: number;
  role: DailySlotRole;
  roleLabel: string;
  category: NewsCategory;
  focus?: string;
  urgentSourceIds?: string[];
  urgentTitle?: string;
}

export interface CategoryReadStat {
  category: NewsCategory;
  views: number;
  originalsCount: number;
  lastOriginalAt: string | null;
  publishedToday: boolean;
}

export interface DailyEditorialStatus {
  quota: number;
  publishedToday: number;
  remaining: number;
  todayArticles: Array<{
    id: string;
    title: string;
    slug: string | null;
    category: NewsCategory;
    publishedAt: string;
    isFrontPage: boolean;
  }>;
  mostReadRanking: CategoryReadStat[];
  nextSlot: DailyPlanSlot | null;
}

export function getTodayStartBRT(): Date {
  const brtDateStr = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  return new Date(`${brtDateStr}T00:00:00-03:00`);
}

export async function getDailyEditorialStatus(): Promise<DailyEditorialStatus> {
  const [rows, settings] = await Promise.all([
    db.select().from(newsArticles),
    getEditorialSettings(),
  ]);
  const todayStart = getTodayStartBRT();
  const activeSections: NewsCategory[] =
    settings.enabledCategories.length > 0 ? settings.enabledCategories : ALL_SECTIONS;

  const viewsByCat = new Map<NewsCategory, number>();
  const originalsCountByCat = new Map<NewsCategory, number>();
  const lastOriginalMsByCat = new Map<NewsCategory, number>();
  const todayCountByCat = new Map<NewsCategory, number>();

  for (const cat of SELECTABLE_AI_CATEGORIES) {
    viewsByCat.set(cat, 0);
    originalsCountByCat.set(cat, 0);
    lastOriginalMsByCat.set(cat, 0);
    todayCountByCat.set(cat, 0);
  }

  const todayOriginals: DailyEditorialStatus["todayArticles"] = [];

  for (const row of rows) {
    const cat = (SELECTABLE_AI_CATEGORIES.includes(row.category as NewsCategory)
      ? row.category
      : "geral") as NewsCategory;

    viewsByCat.set(cat, (viewsByCat.get(cat) || 0) + (row.views || 0));

    if (row.isManual && !row.isDraft) {
      const tags = Array.isArray(row.tags) ? row.tags : [];
      // Evergreen pillar guides ("guia-rio") never consume the daily 15-article newsroom quota
      if (tags.includes("guia-rio")) continue;

      originalsCountByCat.set(cat, (originalsCountByCat.get(cat) || 0) + 1);
      const pubDate = new Date(row.publishedAt);
      const pubMs = pubDate.getTime();
      if (pubMs > (lastOriginalMsByCat.get(cat) || 0)) {
        lastOriginalMsByCat.set(cat, pubMs);
      }
      if (pubDate >= todayStart) {
        const isFrontPage = tags.includes("destaque-capa");
        todayCountByCat.set(cat, (todayCountByCat.get(cat) || 0) + 1);
        todayOriginals.push({
          id: row.id,
          title: row.title,
          slug: row.slug || null,
          category: cat,
          publishedAt: pubDate.toISOString(),
          isFrontPage,
        });
      }
    }
  }

  todayOriginals.sort(
    (a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime()
  );

  const mostReadRanking: CategoryReadStat[] = [...activeSections]
    .sort((a, b) => {
      const diff = (viewsByCat.get(b) || 0) - (viewsByCat.get(a) || 0);
      if (diff !== 0) return diff;
      return SELECTABLE_AI_CATEGORIES.indexOf(a) - SELECTABLE_AI_CATEGORIES.indexOf(b);
    })
    .map((cat) => {
      const lastMs = lastOriginalMsByCat.get(cat) || 0;
      return {
        category: cat,
        views: viewsByCat.get(cat) || 0,
        originalsCount: originalsCountByCat.get(cat) || 0,
        lastOriginalAt: lastMs > 0 ? new Date(lastMs).toISOString() : null,
        publishedToday: (todayCountByCat.get(cat) || 0) > 0,
      };
    });

  const publishedToday = todayOriginals.length;
  const remaining = Math.max(0, DAILY_AI_QUOTA - publishedToday);
  let nextSlot: DailyPlanSlot | null = null;

  if (remaining > 0) {
    const slotNumber = publishedToday + 1;
    const shiftIndex = Math.min(2, Math.floor(publishedToday / 5));
    const shiftLabel = SHIFT_LABELS[shiftIndex] || "Turno";
    const slotInShift = (publishedToday % 5) + 1;

    // Pick categories from user-enabled sections with the lowest count published today
    const minTodayCount = Math.min(...activeSections.map((c) => todayCountByCat.get(c) || 0));
    const pool = activeSections.filter((c) => (todayCountByCat.get(c) || 0) === minTodayCount);
    const enabledFront = FRONT_PAGE_CATEGORIES.filter((c) => activeSections.includes(c));

    if (slotInShift === 1 && enabledFront.length > 0) {
      // Slot 1 of each shift (1, 6, 11): Front-page lead alternating enabled cidade / geral
      const frontPick = [...enabledFront].sort((a, b) => {
        const lastDiff = (lastOriginalMsByCat.get(a) || 0) - (lastOriginalMsByCat.get(b) || 0);
        if (lastDiff !== 0) return lastDiff;
        return (todayCountByCat.get(a) || 0) - (todayCountByCat.get(b) || 0);
      })[0];
      nextSlot = {
        slotNumber,
        role: "primeira-pagina",
        roleLabel: `Primeira Página · ${shiftLabel}`,
        category: frontPick,
        focus: `Destaque de primeira página (${shiftLabel}) com alto impacto prático para o leitor do Rio de Janeiro`,
      };
    } else if (slotInShift === 2 || slotInShift === 3) {
      // Slots 2–3 of each shift: Most-read sections inside the balanced enabled pool
      const pick = [...pool].sort((a, b) => {
        const viewsDiff = (viewsByCat.get(b) || 0) - (viewsByCat.get(a) || 0);
        if (viewsDiff !== 0) return viewsDiff;
        const lastDiff = (lastOriginalMsByCat.get(a) || 0) - (lastOriginalMsByCat.get(b) || 0);
        if (lastDiff !== 0) return lastDiff;
        return SELECTABLE_AI_CATEGORIES.indexOf(a) - SELECTABLE_AI_CATEGORIES.indexOf(b);
      })[0];

      nextSlot = {
        slotNumber,
        role: "secao-mais-lida",
        roleLabel: `Seção Mais Lida · ${shiftLabel}`,
        category: pick,
      };
    } else {
      // Slots 4–5 of each shift: Rotate across enabled sections longest without an original article
      const pick = [...pool].sort((a, b) => {
        const lastDiff = (lastOriginalMsByCat.get(a) || 0) - (lastOriginalMsByCat.get(b) || 0);
        if (lastDiff !== 0) return lastDiff;
        const viewsDiff = (viewsByCat.get(b) || 0) - (viewsByCat.get(a) || 0);
        if (viewsDiff !== 0) return viewsDiff;
        return SELECTABLE_AI_CATEGORIES.indexOf(a) - SELECTABLE_AI_CATEGORIES.indexOf(b);
      })[0];

      nextSlot = {
        slotNumber,
        role: "alternancia",
        roleLabel: `Alternância · ${shiftLabel}`,
        category: pick,
      };
    }
  }

  if (nextSlot) {
    const urgent = pickUrgent(rows, activeSections);
    if (urgent) {
      nextSlot = {
        slotNumber: nextSlot.slotNumber,
        role: "urgente",
        roleLabel: "Urgente",
        category: urgent[0].category as NewsCategory,
        urgentSourceIds: urgent.map(a => a.id),
        urgentTitle: urgent[0].title,
        focus: "Priorize o acontecimento principal, com local e data. Cruze os relatos, atribua declarações e não apresente hipóteses, números incertos ou alegações como fatos.",
      };
    }
  }

  return {
    quota: DAILY_AI_QUOTA,
    publishedToday,
    remaining,
    todayArticles: todayOriginals,
    mostReadRanking,
    nextSlot,
  };
}
