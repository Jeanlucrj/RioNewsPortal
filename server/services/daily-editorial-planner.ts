import { db } from "../../db/index.js";
import { newsArticles, type NewsCategory } from "../../shared/schema.js";

export const DAILY_AI_QUOTA = Math.max(1, Number(process.env.DAILY_AI_QUOTA) || 5);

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

export type DailySlotRole = "primeira-pagina" | "secao-mais-lida" | "alternancia";

export interface DailyPlanSlot {
  slotNumber: number;
  role: DailySlotRole;
  roleLabel: string;
  category: NewsCategory;
  focus?: string;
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

function getTodayStartBRT(): Date {
  const brtDateStr = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
  return new Date(`${brtDateStr}T00:00:00-03:00`);
}

export async function getDailyEditorialStatus(): Promise<DailyEditorialStatus> {
  const rows = await db.select().from(newsArticles);
  const todayStart = getTodayStartBRT();

  const viewsByCat = new Map<NewsCategory, number>();
  const originalsCountByCat = new Map<NewsCategory, number>();
  const lastOriginalMsByCat = new Map<NewsCategory, number>();
  const todayCategories = new Set<NewsCategory>();

  for (const cat of ALL_SECTIONS) {
    viewsByCat.set(cat, 0);
    originalsCountByCat.set(cat, 0);
    lastOriginalMsByCat.set(cat, 0);
  }

  const todayOriginals: DailyEditorialStatus["todayArticles"] = [];
  let hasFrontPageToday = false;

  for (const row of rows) {
    const cat = (ALL_SECTIONS.includes(row.category as NewsCategory)
      ? row.category
      : "geral") as NewsCategory;

    viewsByCat.set(cat, (viewsByCat.get(cat) || 0) + (row.views || 0));

    if (row.isManual && !row.isDraft) {
      originalsCountByCat.set(cat, (originalsCountByCat.get(cat) || 0) + 1);
      const pubDate = new Date(row.publishedAt);
      const pubMs = pubDate.getTime();
      if (pubMs > (lastOriginalMsByCat.get(cat) || 0)) {
        lastOriginalMsByCat.set(cat, pubMs);
      }
      if (pubDate >= todayStart) {
        const tags = Array.isArray(row.tags) ? row.tags : [];
        const isFrontPage = tags.includes("destaque-capa");
        if (isFrontPage) hasFrontPageToday = true;
        todayCategories.add(cat);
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

  if (todayOriginals.length >= 1) {
    hasFrontPageToday = true;
  }

  todayOriginals.sort(
    (a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime()
  );

  const mostReadRanking: CategoryReadStat[] = [...ALL_SECTIONS]
    .sort((a, b) => {
      const diff = (viewsByCat.get(b) || 0) - (viewsByCat.get(a) || 0);
      if (diff !== 0) return diff;
      return ALL_SECTIONS.indexOf(a) - ALL_SECTIONS.indexOf(b);
    })
    .map((cat) => {
      const lastMs = lastOriginalMsByCat.get(cat) || 0;
      return {
        category: cat,
        views: viewsByCat.get(cat) || 0,
        originalsCount: originalsCountByCat.get(cat) || 0,
        lastOriginalAt: lastMs > 0 ? new Date(lastMs).toISOString() : null,
        publishedToday: todayCategories.has(cat),
      };
    });

  const publishedToday = todayOriginals.length;
  const remaining = Math.max(0, DAILY_AI_QUOTA - publishedToday);
  let nextSlot: DailyPlanSlot | null = null;

  if (remaining > 0) {
    const slotNumber = publishedToday + 1;
    const uncoveredToday = ALL_SECTIONS.filter((c) => !todayCategories.has(c));
    const pool = uncoveredToday.length > 0 ? uncoveredToday : ALL_SECTIONS;

    if (!hasFrontPageToday || slotNumber === 1) {
      // Slot 1: Front-page lead alternating between cidade and geral
      const frontPick = [...FRONT_PAGE_CATEGORIES].sort(
        (a, b) => (lastOriginalMsByCat.get(a) || 0) - (lastOriginalMsByCat.get(b) || 0)
      )[0];
      nextSlot = {
        slotNumber,
        role: "primeira-pagina",
        roleLabel: "Primeira Página (Capa)",
        category: frontPick,
        focus: "Destaque de primeira página com alto impacto prático para o leitor do Rio de Janeiro",
      };
    } else if (slotNumber === 2 || slotNumber === 3) {
      // Slots 2–3: Prioritize most-read sections not yet published today
      const eighteenHoursAgo = Date.now() - 18 * 60 * 60 * 1000;
      const pick = [...pool].sort((a, b) => {
        const aRecent = (lastOriginalMsByCat.get(a) || 0) > eighteenHoursAgo ? 1 : 0;
        const bRecent = (lastOriginalMsByCat.get(b) || 0) > eighteenHoursAgo ? 1 : 0;
        const viewsDiff = (viewsByCat.get(b) || 0) - (viewsByCat.get(a) || 0);
        if (aRecent !== bRecent && viewsDiff === 0) return aRecent - bRecent;
        if (aRecent !== bRecent && (viewsByCat.get(a) || 0) > 0 && (viewsByCat.get(b) || 0) > 0) {
          return aRecent - bRecent;
        }
        if (viewsDiff !== 0) return viewsDiff;
        const lastDiff = (lastOriginalMsByCat.get(a) || 0) - (lastOriginalMsByCat.get(b) || 0);
        if (lastDiff !== 0) return lastDiff;
        return ALL_SECTIONS.indexOf(a) - ALL_SECTIONS.indexOf(b);
      })[0];

      nextSlot = {
        slotNumber,
        role: "secao-mais-lida",
        roleLabel: "Seção Mais Lida",
        category: pick,
      };
    } else {
      // Slots 4–5: Rotate across sections that have gone longest without an original article
      const pick = [...pool].sort((a, b) => {
        const lastDiff = (lastOriginalMsByCat.get(a) || 0) - (lastOriginalMsByCat.get(b) || 0);
        if (lastDiff !== 0) return lastDiff;
        const viewsDiff = (viewsByCat.get(b) || 0) - (viewsByCat.get(a) || 0);
        if (viewsDiff !== 0) return viewsDiff;
        return ALL_SECTIONS.indexOf(a) - ALL_SECTIONS.indexOf(b);
      })[0];

      nextSlot = {
        slotNumber,
        role: "alternancia",
        roleLabel: "Alternância de Seção",
        category: pick,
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
