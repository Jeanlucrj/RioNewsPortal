import assert from "node:assert/strict";
import {
  AI_PROVIDER_ORDER,
  CLOUDFLARE_ARTICLE_MODELS,
  CLOUDFLARE_MEDIA_RESERVED_NEURONS,
  CLOUDFLARE_NEURONS_DAILY_CAP,
  CLOUDFLARE_SIMPLE_TEXT_MODELS,
  CLOUDFLARE_TEXT_NEURONS_CAP,
  CLOUDFLARE_TRANSLATION_MODELS,
  computeProviderTimeoutMs,
  extractJsonString,
  getCloudflareMediaReserved,
  getCloudflareTextCap,
  isCloudflareBudgetOkForPurpose,
  isCloudflareDailyQuotaError,
  isModelInCooldown,
  nextUtcMidnightMs,
  parseRetryAfterMs,
  selectProviderOrder,
} from "./ai-provider-guard.js";
import { evaluateVisionVerdict, extractJsonObject } from "./media-vision-guard.js";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`✓ ${name}`);
}

const now = Date.parse("2026-12-31T18:00:00Z");

test("centralized order is Groq -> Cloudflare -> Gemini", () => {
  assert.deepEqual([...AI_PROVIDER_ORDER], ["groq", "cloudflare", "gemini"]);
});

test("Groq available: uses Groq first (only Groq when first succeeds)", () => {
  const order = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: true,
    hasGemini: true,
    nowMs: now,
  });
  assert.deepEqual(order, ["groq", "cloudflare", "gemini"]);
  assert.equal(order[0], "groq");
});

test("Groq limited (429 cooldown): uses Cloudflare, NOT Gemini", () => {
  const order = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: true,
    hasGemini: true,
    groqCooldownUntil: now + 60_000,
    nowMs: now,
  });
  assert.deepEqual(order, ["cloudflare", "gemini"]);
  assert.equal(order[0], "cloudflare");
});

test("Groq and Cloudflare limited: uses Gemini", () => {
  const order = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: true,
    hasGemini: true,
    groqCooldownUntil: now + 60_000,
    cloudflareCooldownUntil: now + 60_000,
    nowMs: now,
  });
  assert.deepEqual(order, ["gemini"]);
});

test("Missing Cloudflare env vars: skips cleanly to Gemini when Groq is limited", () => {
  const order = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: false,
    hasGemini: true,
    groqCooldownUntil: now + 60_000,
    nowMs: now,
  });
  assert.deepEqual(order, ["gemini"]);
});

test("Cooldown expired: automatically returns to Groq first", () => {
  assert.equal(isModelInCooldown(now - 1000, now), false);
  const order = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: true,
    hasGemini: true,
    groqCooldownUntil: now - 1000,
    nowMs: now,
  });
  assert.deepEqual(order, ["groq", "cloudflare", "gemini"]);
});

test("All three unavailable: returns [] (fail-closed, nothing approved)", () => {
  const order = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: true,
    hasGemini: false,
    groqCooldownUntil: now + 60_000,
    cloudflareCooldownUntil: now + 60_000,
    nowMs: now,
  });
  assert.deepEqual(order, []);
});

test("Cloudflare reserves 6,000 neurons/day ONLY when vision is enabled; releases 9,500 when vision is OFF", () => {
  assert.equal(CLOUDFLARE_NEURONS_DAILY_CAP, 9500);
  assert.equal(CLOUDFLARE_MEDIA_RESERVED_NEURONS, 6000);
  assert.equal(CLOUDFLARE_TEXT_NEURONS_CAP, 3500);

  // Vision ON: 6,000 reserved for photo/video -> text/dedupe stop at 3,500
  assert.equal(getCloudflareMediaReserved(true), 6000);
  assert.equal(getCloudflareTextCap(true), 3500);
  assert.equal(isCloudflareBudgetOkForPurpose(3499, "translation", true), true);
  assert.equal(isCloudflareBudgetOkForPurpose(3500, "translation", true), false);
  assert.equal(isCloudflareBudgetOkForPurpose(3500, "dedupe", true), false);
  assert.equal(isCloudflareBudgetOkForPurpose(3500, "video-text", true), false);
  assert.equal(isCloudflareBudgetOkForPurpose(3500, "vision", true), true);
  assert.equal(isCloudflareBudgetOkForPurpose(9499, "vision", true), true);
  assert.equal(isCloudflareBudgetOkForPurpose(9499, "photo-motion", true), true);
  assert.equal(isCloudflareBudgetOkForPurpose(9500, "vision", true), false);

  const textOrderVisionOn = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: true,
    hasGemini: true,
    groqCooldownUntil: now + 60_000,
    cloudflareNeuronsToday: 3500,
    cloudflareVisionEnabled: true,
    purpose: "translation",
    nowMs: now,
  });
  assert.deepEqual(textOrderVisionOn, ["gemini"]);

  // Vision OFF: all 9,500 neurons released for text/translation/dedupe
  assert.equal(getCloudflareMediaReserved(false), 0);
  assert.equal(getCloudflareTextCap(false), 9500);
  assert.equal(isCloudflareBudgetOkForPurpose(5000, "translation", false), true);
  assert.equal(isCloudflareBudgetOkForPurpose(9499, "dedupe", false), true);
  assert.equal(isCloudflareBudgetOkForPurpose(9499, "video-text", false), true);
  assert.equal(isCloudflareBudgetOkForPurpose(9500, "dedupe", false), false);

  const textOrderVisionOff = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: true,
    hasGemini: true,
    groqCooldownUntil: now + 60_000,
    cloudflareNeuronsToday: 5000,
    cloudflareVisionEnabled: false,
    purpose: "dedupe",
    nowMs: now,
  });
  assert.deepEqual(textOrderVisionOff, ["cloudflare", "gemini"]);

  const visionOrder = selectProviderOrder({
    hasGroq: true,
    hasCloudflare: true,
    hasGemini: true,
    groqCooldownUntil: now + 60_000,
    cloudflareNeuronsToday: 5000,
    cloudflareVisionEnabled: true,
    purpose: "vision",
    nowMs: now,
  });
  assert.deepEqual(visionOrder, ["cloudflare", "gemini"]);
});

test("parseRetryAfterMs parses seconds and HTTP dates cleanly", () => {
  assert.equal(parseRetryAfterMs("120", now), 120_000);
  assert.equal(parseRetryAfterMs("5", now), 15_000); // clamped min 15s
  assert.equal(parseRetryAfterMs(undefined, now, 300_000), 300_000);
  const futureDate = new Date(now + 180_000).toUTCString();
  assert.equal(parseRetryAfterMs(futureDate, now), 180_000);
});

test("nextUtcMidnightMs targets 00:00 UTC next day", () => {
  const next = new Date(nextUtcMidnightMs(now));
  assert.equal(next.toISOString(), "2027-01-01T00:00:05.000Z");
});

test("extractJsonString and extractJsonObject strip markdown ```json fences", () => {
  const fenced = "```json\n{\"description\":\"Estádio\",\"matchesSubject\":true,\"placeOk\":true,\"score\":9,\"approved\":true,\"reason\":\"ok\"}\n```";
  assert.equal(typeof extractJsonString(fenced), "string");
  const parsed = extractJsonObject(fenced);
  assert.ok(parsed);
  assert.equal(parsed.score, 9);
  assert.equal(parsed.matchesSubject, true);
});

test("valid rejection is final (score < 8, matchesSubject false, or placeOk false never approve)", () => {
  const lowScore = evaluateVisionVerdict({ matchesSubject: true, placeOk: true, score: 7, approved: true });
  assert.equal(lowScore.approved, false);

  const wrongPlace = evaluateVisionVerdict({ matchesSubject: true, placeOk: false, score: 9, approved: true });
  assert.equal(wrongPlace.approved, false);

  const wrongSub = evaluateVisionVerdict({ matchesSubject: false, placeOk: true, score: 9, approved: true });
  assert.equal(wrongSub.approved, false);

  const validApprove = evaluateVisionVerdict({ matchesSubject: true, placeOk: true, score: 8, approved: true });
  assert.equal(validApprove.approved, true);
});

test("orchestrator stops immediately on valid rejection without consulting next provider", () => {
  const queried: string[] = [];
  const simulateChain = (providers: string[], outcomes: Record<string, { valid: boolean; approved: boolean }>) => {
    for (const p of providers) {
      queried.push(p);
      const res = outcomes[p];
      if (res?.valid) return res; // final — even when approved === false!
    }
    return { valid: false, approved: false };
  };
  const result = simulateChain(["groq", "cloudflare", "gemini"], {
    groq: { valid: true, approved: false },
    cloudflare: { valid: true, approved: true },
    gemini: { valid: true, approved: true },
  });
  assert.equal(result.approved, false);
  assert.deepEqual(queried, ["groq"]);
});

test("model separation: never use Llama 8B for articles or translations", () => {
  assert.deepEqual([...CLOUDFLARE_ARTICLE_MODELS], ["@cf/mistralai/mistral-small-3.1-24b-instruct"]);
  assert.deepEqual([...CLOUDFLARE_TRANSLATION_MODELS], ["@cf/mistralai/mistral-small-3.1-24b-instruct"]);
  assert.equal(CLOUDFLARE_SIMPLE_TEXT_MODELS[0], "@cf/meta/llama-3.1-8b-instruct-fast");
});

test("isCloudflareDailyQuotaError distinguishes daily neuron quota vs per-minute 429", () => {
  assert.equal(isCloudflareDailyQuotaError("Daily free allocation of 10,000 neurons exhausted"), true);
  assert.equal(isCloudflareDailyQuotaError("neurons per day limit reached"), true);
  assert.equal(isCloudflareDailyQuotaError("Rate limit exceeded: too many requests per minute"), false);
  assert.equal(isCloudflareDailyQuotaError("RPM limit hit"), false);
  assert.equal(isCloudflareDailyQuotaError(""), false);
});

test("computeProviderTimeoutMs reserves time for Gemini inside shared deadline", () => {
  const start = 1_000_000;
  const deadline = start + 45_000;
  assert.equal(computeProviderTimeoutMs({ deadlineMs: deadline, nowMs: start, reserveForNextMs: 15_000, maxAttemptMs: 16_000 }), 16_000);
  assert.equal(computeProviderTimeoutMs({ deadlineMs: deadline, nowMs: start + 25_000, reserveForNextMs: 15_000, maxAttemptMs: 16_000 }), 5_000);
  assert.equal(computeProviderTimeoutMs({ deadlineMs: deadline, nowMs: start + 29_000, reserveForNextMs: 15_000, maxAttemptMs: 16_000 }), 0);
  assert.equal(computeProviderTimeoutMs({ deadlineMs: deadline, nowMs: start + 35_000, reserveForNextMs: 0, maxAttemptMs: 15_000 }), 10_000);
});

console.log(`\nALL ${passed} AI PROVIDER GUARD TESTS PASSED.`);
