import "dotenv/config";
import { handleSchedule } from "@vercel/schedules";
import {
  repairPendingEditorialMedia,
  runDailyEditorialSlot,
} from "../../server/services/daily-editorial-runner.js";

export const POST = handleSchedule(async (metadata) => {
  console.log(`⏰ [Schedule:${metadata.name}] exec=${metadata.executionId} at=${metadata.scheduledAt.toISOString()}`);
  const result = await runDailyEditorialSlot("scheduled");
  console.log(`✅ [Schedule:daily-editorial] result=${JSON.stringify({
    skipped: result.skipped,
    reason: "reason" in result ? result.reason : undefined,
    title: "article" in result ? result.article?.title : undefined,
    category: "slot" in result ? result.slot?.category : undefined,
  })}`);
  // Automatically retry neutral/missing/expiring photos without holding any publication
  try {
    const repair = await repairPendingEditorialMedia(2);
    if (repair.checked > 0) {
      console.log(`🔄 [Schedule:daily-editorial] mediaRepair=${JSON.stringify(repair)}`);
    }
  } catch (err: any) {
    console.warn(`⚠️  [Schedule:daily-editorial] mediaRepair error:`, err?.message || err);
  }
});
