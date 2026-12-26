import { z } from "zod";
import type { GuideEntry } from "../../shared/schema.js";

export const topics = ["o-que-fazer-no-rio", "baladas-rio", "carnaval", "eventos-culturais", "shows-rio", "reveillon"] as const;
export type Topic = typeof topics[number];
export const rioDay = (date: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(date);

export function topicOf(tags: string[] = []) {
  return topics.find(key => tags.some(t => t.replace(/-20\d\d$/, "") === key));
}

export function due(topic: Topic, today: string, checked?: string) {
  if (checked && checked >= today) return false;
  const month = Number(today.slice(5, 7));
  const weekday = new Date(today).getUTCDay();
  if (topic === "shows-rio" || topic === "eventos-culturais") return true;
  if (topic === "carnaval" && month <= 3) return true;
  if (topic === "reveillon" && (month === 12 || today.endsWith("-01-01"))) return true;
  return weekday === (topic === "baladas-rio" ? 4 : 1);
}

const slot = z.object({ startsAt: z.string(), endsAt: z.string() });
const eventSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/), title: z.string().trim().min(3).max(240),
  status: z.object({ code: z.string() }), category: z.object({ slug: z.string() }),
  seasons: z.array(z.object({ slug: z.string() })).nullish(),
  venue: z.object({ title: z.string().nullish() }).nullish(),
  neighborhood: z.object({ name: z.string().nullish() }).nullish(),
  occurrences: z.array(slot),
});
export type OfficialEvent = z.infer<typeof eventSchema>;

export async function calendar(year: number) {
  const response = await fetch("https://www.riotur.rio/api/v1/agenda/calendario?year=" + year + "&locale=pt-BR",
    { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Riotur HTTP " + response.status);
  const { data } = await response.json();
  if (!Array.isArray(data)) throw new Error("Calendário da Riotur inválido");
  const events: OfficialEvent[] = [];
  for (const record of data) {
    const row = eventSchema.safeParse(record);
    if (row.success) events.push(row.data);
  }
  if (events.length < data.length * 0.8) throw new Error("Formato da agenda da Riotur mudou");
  return events;
}

export function candidates(topic: Topic, events: OfficialEvent[], now: Date): GuideEntry[] {
  const list: GuideEntry[] = [];
  const horizon = now.getTime() + (topic === "reveillon" ? 370 : topic === "carnaval" ? 180 :
    topic === "baladas-rio" ? 14 : topic === "o-que-fazer-no-rio" ? 21 : 60) * 86400000;
  for (const e of events) {
    if (e.status.code !== "scheduled" || /cancelad[ao]|adiad[ao]/i.test(e.title)) continue;
    const venue = [e.venue?.title, e.neighborhood?.name].filter(Boolean).join(" · ");
    const season = e.seasons?.map(s => s.slug) || [];
    const cat = e.category.slug;
    for (const slot of e.occurrences) {
      const start = Date.parse(slot.startsAt), end = Date.parse(slot.endsAt);
      if (!(end > now.getTime() && start < end && start <= horizon)) continue;
      const hour = new Date(start - 3 * 3600000).getUTCHours();
      const matches = {
        carnaval: season.includes("carnaval"),
        reveillon: season.includes("reveillon"),
        "eventos-culturais": cat === "cultura",
        "shows-rio": cat === "musica" && !/ensaio|oficina|exposição/i.test(e.title),
        "baladas-rio": (cat === "festas" || cat === "musica") && (hour >= 18 || hour < 4)
          && !/infantil|crianças|natal/i.test(e.title) && !slot.startsAt.endsWith("T03:00:00.000Z"),
        "o-que-fazer-no-rio": ["cultura","gastronomia","turismo","passeios","esporte","lazer"].includes(cat),
      };
      if (matches[topic]) list.push({title:e.title, slug:e.slug, start:slot.startsAt, end:slot.endsAt, venue});
    }
  }
  list.sort((a,b) => Math.max(+now, Date.parse(a.start)) - Math.max(+now, Date.parse(b.start)) ||
    a.end.localeCompare(b.end) || a.slug.localeCompare(b.slug));
  const seen = new Set<string>();
  return list.filter(e => {
    if (seen.has(e.slug)) return false;
    seen.add(e.slug);
    return true;
  }).slice(0, 20);
}
