import { ALL_LANGS } from "../../shared/article-languages.js";
﻿import type { Request, Response } from "express";
import { waitUntil } from "@vercel/functions";
import { reverse, resolve4, resolve6 } from "node:dns/promises";
import { isIP } from "node:net";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { storage } from "../storage.js";
import { articleVersions, type Version } from "./article-versions.js";

export async function verifiedBot(ip: string) {
  const family = isIP(ip);
  if (!family) return false;
  for (const host of await reverse(ip)) {
    if (!/\.googlebot\.com\.?$/i.test(host)) continue;
    const addresses = family === 4 ? await resolve4(host) : await resolve6(host);
    if (addresses.includes(ip)) return true;
  }
  return false;
}

export function trackGoogleDelivery(req: Request, res: Response, editions: Version[]) {
  res.set("Cache-Control", "no-store");
  if (!process.env.VERCEL || req.method !== "GET" || !editions.length ||
      !/\bGooglebot\b/i.test(req.get("user-agent") || "")) return;
  const ip = req.get("x-vercel-forwarded-for") || req.get("x-forwarded-for") || "";
  const sitemap = req.path;
  const entries = editions.filter(v => v.article.isManual && !v.article.isDraft && v.article.source === "Olá Carioca")
    .map(v => ({ article_id: v.article.id, url: v.url }));
  const finished = new Promise<boolean>(resolve => {
    res.once("finish", () => resolve(res.statusCode === 200));
    res.once("close", () => resolve(false));
  });
  waitUntil(finished.then(async sent => {
    const time = new Date().toISOString();
    if (!sent || !entries.length || !(await verifiedBot(ip))) return;
    await db.execute(sql`
      INSERT INTO google_sitemap_deliveries (article_id, url, sitemap, first_sent, last_sent)
      SELECT DISTINCT article_id, url, ${sitemap}, ${time}::timestamptz, ${time}::timestamptz
      FROM jsonb_to_recordset(${JSON.stringify(entries)}::jsonb) AS e(article_id text, url text)
      ON CONFLICT (article_id, url, sitemap) DO UPDATE SET
        first_sent = least(google_sitemap_deliveries.first_sent, excluded.first_sent),
        last_sent = greatest(google_sitemap_deliveries.last_sent, excluded.last_sent)
    `);
  }).catch(() => console.warn("Falha ao verificar ou registrar leitura do sitemap pelo Googlebot")));
}

export async function googleDeliveries() {
  const articles = (await storage.getOriginalArticles(5000)).filter(a => a.source === "Olá Carioca");
  const groups = await articleVersions(articles, process.env.SITE_URL || "https://olacarioca.com.br");
  const rows = await db.execute(sql`
    SELECT article_id, url, sitemap, first_sent, last_sent
    FROM google_sitemap_deliveries ORDER BY last_sent DESC
  `);
  type Reading = { sitemap: string; first: string; last: string };
  const records = new Map<string, Reading[]>();
  const latest = new Map<string, string>();
  for (const row of rows) {
    const key = row.article_id + ":" + row.url;
    const sitemap = String(row.sitemap);
    const first = new Date(row.first_sent as string).toISOString();
    const last = new Date(row.last_sent as string).toISOString();
    if (!latest.has(sitemap)) latest.set(sitemap, last);
    const readings = records.get(key) ?? [];
    readings.push({ sitemap, first, last });
    records.set(key, readings);
  }
  return {
    checkedAt: new Date().toISOString(),
    latest: Object.fromEntries(latest),
    items: groups.map(group => ({
      id: group[0].article.id, title: group[0].article.title, published: group[0].article.publishedAt,
      versions: ALL_LANGS.map(lang => {
        const version = group.find(v => v.lang === lang);
        const readings = version ? records.get(version.article.id + ":" + version.url) : undefined;
        return { lang, url: version?.url ?? null, readings: readings ?? [] };
      }),
    })),
  };
}
