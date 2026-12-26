import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import { refreshGuide } from "../../server/services/guide-refresh.js";

// One guide per invocation. The second pass retries only unfinished reviews.
export const POST = handleSchedule(async ({scheduledAt}) => {
  const result = await refreshGuide(Math.floor(scheduledAt.getUTCMinutes() / 10));
  console.log("[Guias do Rio]", result);
});
