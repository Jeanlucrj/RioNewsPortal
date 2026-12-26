import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { refreshGuide } from "../../server/services/guide-refresh.js";

// One guide per invocation. The second pass retries only unfinished reviews.
export const POST = handleSchedule(async ({scheduledAt}) => {
  const hour = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit" }).format(scheduledAt));
  const index = (hour % 2) * 3 + Math.floor(scheduledAt.getUTCMinutes() / 20);
  const result = await refreshGuide(index);
  console.log("[Guias do Rio]", result);
});
