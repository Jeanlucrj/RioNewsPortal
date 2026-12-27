import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { storage } from "../storage.js";

const automated = /bot\b|crawler|spider|slurp|headless|lighthouse|facebookexternalhit|facebookcatalog|meta-external|whatsapp|preview|prerender|curl\/|wget\/|python-requests|python-httpx|axios\/|go-http-client|^node$/i;

function safeDecodeHeader(value?: string | null): string {
  if (!value) return "";
  try {
    return decodeURIComponent(value).trim();
  } catch {
    return value.trim();
  }
}

function getRioDayStr(): string {
  return new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
}

async function recordCityStat(req: Request): Promise<void> {
  const city = safeDecodeHeader(req.get("x-vercel-ip-city")).slice(0, 80);
  if (!city) return;
  const region = safeDecodeHeader(req.get("x-vercel-ip-country-region")).slice(0, 16);
  const country = safeDecodeHeader(req.get("x-vercel-ip-country") || "BR").toUpperCase().slice(0, 4);
  const day = getRioDayStr();

  await db.execute(sql`
    INSERT INTO reader_city_stats (day, city, region, country, views)
    VALUES (${day}, ${city}, ${region}, ${country}, 1)
    ON CONFLICT (day, city, region, country)
    DO UPDATE SET views = reader_city_stats.views + 1
  `);
}

export async function recordArticleView(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  const id = req.params.id ?? req.body?.id;
  if (typeof id !== "string" || !id.trim() || id.length > 4096) {
    return res.status(400).json({ ok: false });
  }
  const agent = req.get("user-agent");
  if (!agent || automated.test(agent) || req.get("sec-fetch-site") === "cross-site" ||
      /prefetch|prerender/i.test(req.get("sec-purpose") || req.get("purpose") || "")) {
    return res.json({ ok: true, counted: false });
  }
  const reader = req.get("cookie")?.match(/(?:^|;\s*)oc_reader=([a-f0-9-]{36})(?:;|$)/)?.[1] ?? randomUUID();
  try {
    const counted = await storage.incrementViews(id, reader);
    if (counted) {
      await recordCityStat(req).catch((err) => {
        console.warn("[CityStats] Falha ao registrar cidade:", err?.message || err);
      });
    }
    res.cookie("oc_reader", reader, {
      httpOnly: true, secure: req.secure || process.env.NODE_ENV === "production",
      sameSite: "lax", path: "/api/news", maxAge: 86_400_000,
    });
    return res.json({ ok: true, counted });
  } catch {
    return res.status(503).json({ ok: false });
  }
}
