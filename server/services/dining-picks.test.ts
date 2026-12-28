import test from "node:test";
import assert from "node:assert/strict";
import { pickFive } from "./dining-picks.js";
import { diningDay, rioDay, type DiningVenue } from "../../shared/dining.js";

const places: DiningVenue[] = Array.from({ length: 563 }, (_, i) => ({
  id: String(i), slug: "bar-" + i, title: "Bar " + i, kind: "bar",
  neighborhood: "Bairro " + (i % 20), cuisines: [],
  image: `https://media.riotur.rio/sample-${i}.webp`,
}));

test("o rodízio percorre todos os 563 locais antes de repetir", () => {
  const last = new Map<string, string>();
  for (let i = 1; i <= 113; i++) {
    const picks = pickFive(places, last, new Map());
    assert.equal(new Set(picks.map(p => p.id)).size, 5);
    for (const p of picks) {
      if (last.size < places.length) assert.ok(!last.has(p.id));
      last.set(p.id, String(i).padStart(3, "0"));
    }
  }
  assert.equal(last.size, 563);
});

test("sete novidades ocupam cinco vagas e as duas seguintes, sem repetir", () => {
  const arrivals = new Map(places.slice(0, 7).map(p => [p.id, "2026-12-27"]));
  const first = pickFive(places, new Map(), arrivals);
  assert.ok(first.every(v => arrivals.has(v.id)));
  const last = new Map(first.map(p => [p.id, "2026-12-27"]));
  arrivals.set("8", "2026-12-28");
  const second = pickFive(places, last, arrivals);
  assert.deepEqual(second.slice(0, 3).map(v => arrivals.get(v.id)), ["2026-12-27", "2026-12-27", "2026-12-28"]);
  assert.ok(second.every(v => !last.has(v.id)));
});

test("virada do dia no Rio", () => {
  assert.equal(rioDay(new Date("2026-12-27T02:59:59Z")), "2026-12-26");
  assert.equal(rioDay(new Date("2026-12-27T03:00:00Z")), "2026-12-27");
  // Dining picks flip at 07:00 America/Sao_Paulo (10:00 UTC)
  assert.equal(diningDay(new Date("2026-12-28T09:59:59Z")), "2026-12-27");
  assert.equal(diningDay(new Date("2026-12-28T10:00:00Z")), "2026-12-28");
});

test("ignora locais sem foto ao sortear as cinco dicas", () => {
  const mixed = [
    ...Array.from({ length: 10 }, (_, i) => ({ ...places[i], id: "noimg-" + i, image: undefined })),
    ...places.slice(10, 20),
  ];
  const picks = pickFive(mixed, new Map(), new Map());
  assert.equal(picks.length, 5);
  assert.ok(picks.every(p => Boolean(p.image)));
});
