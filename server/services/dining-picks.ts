import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { diningCatalog, diningPicks } from "../../shared/schema.js";
import { diningDay, type DiningVenue } from "../../shared/dining.js";
import { getDining } from "./riotur-dining.js";

// Only venues with a real photo are eligible. New arrivals in order of discovery, then unseen originals, then least recently featured.
export function pickFive(venues: DiningVenue[], last: Map<string, string>, arrivals: Map<string, string>) {
  const pool = venues.filter(v => Boolean(v.image));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const age = (v: DiningVenue) => last.has(v.id) ? "2" + last.get(v.id)
    : arrivals.has(v.id) ? "0" + arrivals.get(v.id) : "1";
  pool.sort((a, b) => age(a).localeCompare(age(b)));
  const picks: DiningVenue[] = [];
  while (pool.length && picks.length < 5) {
    const index = pool.findIndex(v => age(v) === age(pool[0]) &&
      !picks.some(p => p.neighborhood === v.neighborhood));
    picks.push(pool.splice(Math.max(0, index), 1)[0]);
  }
  return picks;
}

export async function dailyIds(venues: DiningVenue[], day: string) {
  const eligible = venues.filter(v => Boolean(v.image));
  return db.transaction(async tx => {
    // Multiple languages, requests and schedule retries must share one selection.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(194208713)`);
    const eligibleIds = new Set(eligible.map(v => v.id));
    const today = await tx.execute(sql`SELECT venue_id, position FROM dining_picks WHERE day = ${day} ORDER BY position`);
    if (today.length) {
      const missingPhoto = today.filter(r => !eligibleIds.has(String(r.venue_id)));
      if (!missingPhoto.length) return today.map(r => String(r.venue_id));

      // Replace any saved pick that has no photo with an eligible photo-bearing venue
      const keptIds = new Set(today.map(r => String(r.venue_id)).filter(id => eligibleIds.has(id)));
      const history = await tx.execute(sql`SELECT venue_id, max(day)::text AS last FROM dining_picks GROUP BY venue_id`);
      const catalog = await tx.select().from(diningCatalog);
      const arrivals = new Map<string, string>();
      for (const row of catalog) if (row.addedOn) arrivals.set(row.venueId, row.addedOn);
      const candidates = pickFive(
        eligible.filter(v => !keptIds.has(v.id)),
        new Map(history.map(r => [String(r.venue_id), String(r.last)])),
        arrivals
      );
      const replacements = [...candidates];
      const result: string[] = [];
      for (const row of today) {
        const id = String(row.venue_id);
        if (eligibleIds.has(id)) {
          result.push(id);
        } else {
          const next = replacements.shift();
          if (next) {
            await tx.execute(sql`UPDATE dining_picks SET venue_id = ${next.id} WHERE day = ${day} AND position = ${Number(row.position)}`);
            result.push(next.id);
          }
        }
      }
      return result;
    }
    const catalog = await tx.select().from(diningCatalog);
    const known = new Set(catalog.map(row => row.venueId));
    const arrivals = new Map<string, string>();
    for (const row of catalog) if (row.addedOn) arrivals.set(row.venueId, row.addedOn);
    const added = eligible.filter(v => !known.has(v.id));
    if (added.length) {
      const addedOn = known.size ? day : null;
      await tx.insert(diningCatalog).values(added.map(v => ({ venueId: v.id, addedOn })));
      if (addedOn) for (const v of added) arrivals.set(v.id, day);
    }
    const history = await tx.execute(sql`SELECT venue_id, max(day)::text AS last FROM dining_picks GROUP BY venue_id`);
    const picks = pickFive(eligible, new Map(history.map(r => [String(r.venue_id), String(r.last)])), arrivals);
    if (picks.length < 5) throw new Error("Catálogo insuficiente para os destaques");
    await tx.insert(diningPicks).values(picks.map((v, i) => ({ venueId: v.id, position: i + 1, day })));
    return picks.map(v => v.id);
  });
}

export async function ensureDiningPicks() {
  const day = diningDay();
  const ready = await db.execute(sql`SELECT 1 FROM dining_picks WHERE day = ${day} LIMIT 1`);
  if (!ready.length) await dailyIds(await getDining("pt"), day);
}
