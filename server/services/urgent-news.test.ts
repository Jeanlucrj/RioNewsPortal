import { test } from "node:test";
import assert from "node:assert/strict";
import { pickUrgent } from "./urgent-news.js";

const now = Date.parse("2026-12-28T14:00:00Z");
const report = (title: string, source: string) => ({
  id: source, source, title, category: "internacional", isManual: false, publishedAt: new Date(now - 60000),
});
const a = report("Trump diz que EUA atacaram alvos militares em Cuba", "Agência Brasil - Últimas");
const b = report("Trump anuncia ataque dos EUA contra instalações militares em Cuba", "Metrópoles");
const choose = (rows: typeof a[]) => pickUrgent(rows, ["internacional"], now);

test("two outlets reporting the same event take priority over tourism and reactions", () => {
  const pool = [report("Washington tem mercados de Natal", "A"), a, b,
    report("Governos condenam ataque dos EUA a Cuba", "B")];
  assert.deepEqual(choose(pool)?.map(r => r.id), [a.id, b.id]);
  assert.equal(pickUrgent(pool, ["cidade"], now), undefined);
});

test("ignores speculation, duplicate feeds, other locations and expired reports", () => {
  for (const other of [
    report("Trump avalia possível ataque militar a Cuba", "Outro"),
    report(b.title, "Agência Brasil - Internacional"),
    report(b.title.replace("Cuba", "Portugal"), "Outro"),
    { ...b, publishedAt: new Date(now - 13 * 3600000) },
    { ...b, publishedAt: new Date(now + 3600000) },
  ]) assert.equal(choose([a, other]), undefined);
});

test("recent newsroom coverage prevents a second priority slot", () => {
  assert.equal(choose([a, b, { ...report("EUA bombardeiam Cuba", "Olá Carioca"), isManual: true }]), undefined);
});

test("recognizes other emergencies", () => {
  assert.equal(choose([report("Terremoto atinge o Chile", "A"), report("Terremoto no Chile deixa feridos", "B")])?.length, 2);
});
