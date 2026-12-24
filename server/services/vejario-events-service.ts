import axios from "axios";
import Parser from "rss-parser";
import crypto from "crypto";
import type { Event, NewsCategory } from "../../shared/schema.js";
import { detectCategory } from "../../shared/categorization.js";

const VEJARIO_EVENTS_URL = "https://vejario.abril.com.br/programe-se/feed/";

export class VejaRioEventsService {
  private parser: Parser;

  constructor() {
    this.parser = new Parser({
      timeout: 12000,
      customFields: {
        item: [
          ["media:content", "media:content"],
          ["media:thumbnail", "media:thumbnail"],
          ["enclosure", "enclosure"],
        ],
      },
    });
  }

  private stripHtml(html: string): string {
    return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  }

  async fetchEvents(): Promise<Event[]> {
    try {
      const fetchXml = () =>
        axios.get(VEJARIO_EVENTS_URL, {
          timeout: 12000,
          responseType: "text",
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            Accept: "application/rss+xml, application/xml, text/xml, */*",
          },
        });

      let response;
      try {
        response = await fetchXml();
      } catch (firstErr: any) {
        if (/ECONNRESET|TLS|socket disconnected/i.test(firstErr?.message || firstErr?.code || "")) {
          response = await fetchXml();
        } else {
          throw firstErr;
        }
      }

      const rawXml = typeof response.data === "string" ? response.data : String(response.data ?? "");
      const start = rawXml.indexOf("<");
      if (start < 0) return [];
      const feed = await this.parser.parseString(rawXml.slice(start));

      const events: Event[] = (feed.items || [])
        .filter((item: any) => item.title && item.link)
        .slice(0, 15)
        .map((item: any) => {
          const html = item["content:encoded"] || item.content || item.summary || "";
          const description = this.stripHtml(item.contentSnippet || html).slice(0, 400);

          let imageUrl: string | undefined;
          if (item.enclosure?.url && /image|\.(jpg|jpeg|png|webp)/i.test(item.enclosure.type || item.enclosure.url)) {
            imageUrl = item.enclosure.url;
          } else if (item["media:content"]?.$?.url) {
            imageUrl = item["media:content"].$.url;
          } else if (item["media:thumbnail"]?.$?.url) {
            imageUrl = item["media:thumbnail"].$.url;
          } else {
            const imgMatch = /<img[^>]+src=(?:'|")([^'">]+)(?:'|")/i.exec(html);
            if (imgMatch?.[1]) imageUrl = imgMatch[1];
          }

          const detected = detectCategory(item.title, description, "Veja Rio Programe-se");
          const category: NewsCategory = detected === "geral" ? "shows" : detected;
          const hash = crypto.createHash("md5").update(item.link).digest("hex").slice(0, 12);

          return {
            id: `vejario-${hash}`,
            title: item.title.trim(),
            description,
            imageUrl,
            category,
            date: new Date(item.isoDate || item.pubDate || Date.now()).toISOString(),
            venue: "Rio de Janeiro",
            ticketUrl: item.link,
          };
        });

      return events;
    } catch (error: any) {
      console.error("Error fetching events from Veja Rio Programe-se:", error.message);
      return [];
    }
  }
}
