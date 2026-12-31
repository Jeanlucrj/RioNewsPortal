import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  articleCacheTags,
  editorialVideoCachePolicy,
  invalidateArticleCache,
} from "./editorial-cache.js";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

async function main() {
  await test("without video (null or { videoUrl: null }): appears within 6 min (s-maxage<=300, swr<=60)", () => {
    const pNull = editorialVideoCachePolicy(null);
    const pObj = editorialVideoCachePolicy({ videoUrl: null });
    const pEmpty = editorialVideoCachePolicy({ videoUrl: "   " });
    for (const p of [pNull, pObj, pEmpty]) {
      assert.equal(p.mode, "public");
      assert.ok(p.sMaxAge <= 300, `Expected sMaxAge<=300, got ${p.sMaxAge}`);
      assert.ok(p.swr <= 60, `Expected swr<=60, got ${p.swr}`);
      assert.ok(p.sMaxAge + p.swr <= 360, "Total cache window must be <= 6 minutes");
    }
  });

  await test("with video: max 1h cache + 5 min SWR so swapped videos refresh promptly", () => {
    const p = editorialVideoCachePolicy({ videoUrl: "https://videos.pexels.com/video-files/123/123.mp4" });
    assert.equal(p.mode, "public");
    assert.equal(p.sMaxAge, 3600);
    assert.equal(p.swr, 300);
  });

  await test("error / temporary failure: no-store (zero cache)", () => {
    const p = editorialVideoCachePolicy(null, { error: true });
    assert.equal(p.mode, "no-store");
    assert.equal(p.sMaxAge, 0);
    assert.equal(p.swr, 0);
  });

  await test("swapped video invalidates ONLY that article's tags (never whole site)", async () => {
    let captured: string[] = [];
    const res = await invalidateArticleCache("art-123", {
      slug: "rio-estilo-carioca",
      reason: "video-swap",
      invalidator: async (tags) => { captured = tags; },
    });
    assert.equal(res.ok, true);
    assert.deepEqual(captured, [
      "editorial-video:art-123",
      "editorial-media:art-123",
      "article:art-123",
      "article-slug:rio-estilo-carioca",
    ]);
    assert.ok(!captured.includes("all") && !captured.includes("news-list"));
  });

  await test("failed Vercel tag purge logs warning without throwing", async () => {
    const res = await invalidateArticleCache("art-999", {
      invalidator: async () => { throw new Error("purge unavailable"); },
    });
    assert.equal(res.ok, false);
    assert.deepEqual(articleCacheTags("art-999"), [
      "editorial-video:art-999",
      "editorial-media:art-999",
      "article:art-999",
    ]);
  });

  await test("cinematic-ui.tsx bumped editorial-video request & queryKey to v=6", () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), "client/src/components/cinematic-ui.tsx"), "utf8");
    assert.ok(src.includes('["/api/media/editorial-video", "v6", article.id]'));
    assert.ok(src.includes("&v=6"));
    assert.ok(!src.includes("&v=5"));
  });

  console.log(`\nALL ${passed} EDITORIAL CACHE TESTS PASSED.`);
}

main();
