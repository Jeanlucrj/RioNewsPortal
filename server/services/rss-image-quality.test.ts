import assert from "node:assert/strict";
import {
  isDisallowedPhotoUrl,
  resolveBestHighResPhoto,
  upgradeThumbnailUrl,
  type MeasuredImageResult,
} from "./rss-image-quality.js";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

async function main() {
  await test("Blogger thumbnail upgrades to /s1600/", () => {
    const small = "https://blogger.googleusercontent.com/img/b/R29vZ2xl/AVvXsEiTest/s72-w300-h400-c/cartaz.jpg";
    assert.equal(
      upgradeThumbnailUrl(small),
      "https://blogger.googleusercontent.com/img/b/R29vZ2xl/AVvXsEiTest/s1600/cartaz.jpg"
    );
  });

  await test("BBC thumbnail upgrades /ace/ws/240/ to /ace/ws/1024/", () => {
    const small = "https://ichef.bbci.co.uk/ace/ws/240/cpsprodpb/1234/live/photo.jpg";
    assert.equal(
      upgradeThumbnailUrl(small),
      "https://ichef.bbci.co.uk/ace/ws/1024/cpsprodpb/1234/live/photo.jpg"
    );
  });

  await test("Emoji (CNN Brasil s.w.org/images/core/emoji) and logos/pixels are rejected", () => {
    assert.equal(isDisallowedPhotoUrl("https://s.w.org/images/core/emoji/16.0.1/72x72/1f6a8.png"), true);
    assert.equal(isDisallowedPhotoUrl("https://cdn.example.com/twemoji/1f525.png"), true);
    assert.equal(isDisallowedPhotoUrl("https://example.com/images/logo-site.png"), true);
    assert.equal(isDisallowedPhotoUrl("https://example.com/tracking-pixel.gif"), true);
    assert.equal(isDisallowedPhotoUrl("https://ichef.bbci.co.uk/ace/ws/1024/cpsprodpb/abc/live/foto.jpg"), false);
    assert.equal(isDisallowedPhotoUrl("https://imagens.ebc.com.br/abc=/1170x700/https://agenciabrasil.ebc.com.br/sites/default/files/thumbnails/image/foto.jpg"), false);
  });

  await test("72px image is rejected and og:image fallback >= 600px is chosen", async () => {
    const res = await resolveBestHighResPhoto(
      ["https://example.com/thumb-72.jpg"],
      {
        fetchOgFallback: async () => "https://example.com/full-1200.jpg",
        measureFn: async (url): Promise<MeasuredImageResult> => {
          if (url.includes("thumb-72")) return { url, width: 72, height: 72, bytes: 2000, ok: true };
          return { url, width: 1200, height: 675, bytes: 120000, ok: true };
        },
      }
    );
    assert.equal(res.url, "https://example.com/full-1200.jpg");
    assert.equal(res.width, 1200);
  });

  await test("500-599px accepted only when no larger version exists", async () => {
    const res = await resolveBestHighResPhoto(
      ["https://example.com/med-550.jpg"],
      {
        measureFn: async (url) => ({ url, width: 550, height: 350, bytes: 40000, ok: true }),
      }
    );
    assert.equal(res.url, "https://example.com/med-550.jpg");
    assert.equal(res.width, 550);
  });

  await test("Blogger s1600 > 1MB falls back to s1024 when >= 1000px wide", async () => {
    const small = "https://blogger.googleusercontent.com/img/b/R29vZ2xl/XYZ/s72-c/show.jpg";
    const res = await resolveBestHighResPhoto([small], {
      measureFn: async (url) => {
        if (url.includes("/s1600/")) return { url, width: 1600, height: 2133, bytes: 1_500_000, ok: true };
        if (url.includes("/s1024/")) return { url, width: 1024, height: 1365, bytes: 420_000, ok: true };
        return { url, width: 72, height: 72, bytes: 2000, ok: true };
      },
    });
    assert.ok(res.url?.includes("/s1024/"));
    assert.equal(res.width, 1024);
  });

  await test("Network error does NOT erase an existing good saved photo", async () => {
    const goodExisting = "https://example.com/good-saved-1200.jpg";
    const res = await resolveBestHighResPhoto(
      ["https://example.com/temp-down.jpg"],
      {
        existingGoodUrl: goodExisting,
        measureFn: async (url) => ({ url, width: 0, height: 0, bytes: 0, ok: false, networkError: true, reason: "TimeoutError" }),
      }
    );
    assert.equal(res.url, goodExisting);
    assert.equal(res.keptExistingOnNetworkError, true);
  });

  console.log(`\nALL ${passed} RSS IMAGE QUALITY TESTS PASSED.`);
}

main();
