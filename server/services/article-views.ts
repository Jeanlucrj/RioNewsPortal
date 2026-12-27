import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { storage } from "../storage.js";

const automated = /bot\b|crawler|spider|slurp|headless|lighthouse|facebookexternalhit|facebookcatalog|meta-external|whatsapp|preview|prerender|curl\/|wget\/|python-requests|python-httpx|axios\/|go-http-client|^node$/i;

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
    res.cookie("oc_reader", reader, {
      httpOnly: true, secure: req.secure || process.env.NODE_ENV === "production",
      sameSite: "lax", path: "/api/news", maxAge: 86_400_000,
    });
    return res.json({ ok: true, counted });
  } catch {
    return res.status(503).json({ ok: false });
  }
}
