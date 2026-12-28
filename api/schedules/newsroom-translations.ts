import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { storage } from "../../server/storage.js";
import { fillMissingTranslations } from "../../server/services/article-versions.js";

export const POST = handleSchedule(async ({ scheduledAt }) => {
  const articles = await storage.getOriginalArticles(5000);
  const result = await fillMissingTranslations(
    articles.filter(article => article.source === "Olá Carioca"),
    scheduledAt.getTime()
  );
  console.log("[newsroom-translations]", JSON.stringify(result));
});
