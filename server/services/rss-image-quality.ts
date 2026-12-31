import sharp from "sharp";
import { isGenericShareImage } from "./ge-image.js";

export const MIN_GOOD_PHOTO_WIDTH = 600;
export const MIN_FALLBACK_PHOTO_WIDTH = 500;
const BLOGGER_MAX_BYTES = 1_000_000;

const BAD_ASSET_RE =
  /s\.w\.org\/images\/core\/emoji|twemoji|\/emoji\/|\/emojis\/|favicon|apple-touch-icon|\/sprite|pixel|1x1|blank\.gif|spacer\.gif|avatar|author[-_]?photo|assets-ebc|ebc\.png|placeholder|(?<!\/sites)\/default[-_./]|default[-_](?:image|img|thumb|photo|share|og)|\blogo[-_./]|\.svg(\?|$)/i;

/**
 * Rejects emojis (e.g. CNN Brasil s.w.org/images/core/emoji), icons, logos,
 * avatars, 1x1 pixels, SVGs, and known share placeholders.
 */
export function isDisallowedPhotoUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || !rawUrl.trim()) return true;
  if (isGenericShareImage(rawUrl)) return true;
  return BAD_ASSET_RE.test(rawUrl);
}

/**
 * Rewrites known small thumbnail URL patterns to their full-size equivalents:
 * - Blogger/Blogspot (Agenda Cultural): /s72-w300-h400-c/ -> /s1600/ (or custom size)
 * - BBC (ichef.bbci.co.uk): /ace/ws/240/ -> /ace/ws/1024/ (or /ace/standard/240/ -> /1024/)
 */
export function upgradeThumbnailUrl(rawUrl: string, bloggerSize = "s1600"): string {
  if (!rawUrl) return rawUrl;
  let out = rawUrl.trim();

  // Blogger / Blogspot size segment (e.g. /s72-c/, /s72-w300-h400-c/, /w320-h240-p-k-no-nu/)
  if (/googleusercontent\.com|bp\.blogspot\.com|blogger\.com/i.test(out)) {
    const replaced = out
      .replace(/\/s\d+(?:-[a-z0-9]+)*\//i, `/${bloggerSize}/`)
      .replace(/\/w\d+-h\d+(?:-[a-z0-9]+)*\//i, `/${bloggerSize}/`)
      .replace(/=s\d+(?:-[a-z0-9]+)*$/i, `=${bloggerSize}`)
      .replace(/=w\d+-h\d+(?:-[a-z0-9]+)*$/i, `=${bloggerSize}`);
    out = replaced;
  }

  // BBC iChef thumbnail sizing
  if (/ichef\.bbci\.co\.uk/i.test(out)) {
    out = out
      .replace(/\/ace\/ws\/\d+\//i, "/ace/ws/1024/")
      .replace(/\/ace\/standard\/\d+\//i, "/ace/standard/1024/")
      .replace(/\/news\/\d+\//i, "/news/1024/");
  }

  return out;
}

export interface MeasuredImageResult {
  url: string;
  width: number;
  height: number;
  bytes: number;
  ok: boolean;
  networkError?: boolean;
  reason?: string;
}

/**
 * Downloads image bytes and measures real pixel width & height using sharp.
 * Distinguishes true low-res/invalid images from transient network failures so
 * callers NEVER erase a previously saved good photo on a network hiccup.
 */
export async function measureImageDimensions(
  rawUrl: string,
  timeoutMs = 7000
): Promise<MeasuredImageResult> {
  if (isDisallowedPhotoUrl(rawUrl)) {
    return { url: rawUrl, width: 0, height: 0, bytes: 0, ok: false, reason: "emoji/logo/placeholder" };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { url: rawUrl, width: 0, height: 0, bytes: 0, ok: false, reason: "invalid_protocol" };
    }
  } catch {
    return { url: rawUrl, width: 0, height: 0, bytes: 0, ok: false, reason: "invalid_url" };
  }

  try {
    const resp = await fetch(parsed, {
      redirect: "follow",
      signal: AbortSignal.timeout(Math.max(1500, timeoutMs)),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; OlaCarioca/1.0; +https://olacarioca.com.br)",
        Accept: "image/*,*/*;q=0.8",
      },
    });
    if (!resp.ok) {
      // Treat 5xx / 429 as transient network issue; 404/410 as broken asset
      const transient = resp.status >= 500 || resp.status === 429;
      return {
        url: rawUrl,
        width: 0,
        height: 0,
        bytes: 0,
        ok: false,
        networkError: transient,
        reason: `HTTP ${resp.status}`,
      };
    }
    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    if (ct && !ct.startsWith("image/") && !ct.includes("octet-stream")) {
      return { url: rawUrl, width: 0, height: 0, bytes: 0, ok: false, reason: `not_image:${ct}` };
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 500) {
      return { url: rawUrl, width: 0, height: 0, bytes: buf.length, ok: false, reason: "too_tiny_bytes" };
    }
    const meta = await sharp(buf).metadata();
    const width = Number(meta.width || 0);
    const height = Number(meta.height || 0);
    if (!width || !height) {
      return { url: rawUrl, width: 0, height: 0, bytes: buf.length, ok: false, reason: "unreadable_dimensions" };
    }
    return { url: rawUrl, width, height, bytes: buf.length, ok: true };
  } catch (err: any) {
    return {
      url: rawUrl,
      width: 0,
      height: 0,
      bytes: 0,
      ok: false,
      networkError: true,
      reason: err?.name || "network_error",
    };
  }
}

/**
 * Selects the best valid high-resolution photo URL among candidates:
 * 1. Upgrades Blogger (/s1600/, falling back to /s1024/ if > 1MB and >= 1000px wide) and BBC (/ace/ws/1024/).
 * 2. Measures real dimensions via sharp.
 * 3. >= 600px wide -> accept immediately.
 * 4. 500-599px wide -> hold as fallback if nothing >= 600px is found.
 * 5. < 500px wide -> ALWAYS reject.
 */
export async function resolveBestHighResPhoto(
  candidateUrls: Array<string | undefined | null>,
  opts?: {
    existingGoodUrl?: string | null;
    fetchOgFallback?: () => Promise<string | undefined>;
    measureFn?: (url: string) => Promise<MeasuredImageResult>;
  }
): Promise<{
  url?: string;
  width?: number;
  height?: number;
  bytes?: number;
  keptExistingOnNetworkError?: boolean;
  rejectedReasons: string[];
}> {
  const measure = opts?.measureFn ?? measureImageDimensions;
  const rejectedReasons: string[] = [];
  const seen = new Set<string>();
  let fallback500: MeasuredImageResult | null = null;
  let sawNetworkError = false;

  const tryCandidate = async (raw: string): Promise<MeasuredImageResult | null> => {
    const trimmed = raw.trim();
    if (!trimmed || isDisallowedPhotoUrl(trimmed)) {
      if (trimmed) rejectedReasons.push(`disallowed:${trimmed.slice(0, 60)}`);
      return null;
    }

    const upgraded = upgradeThumbnailUrl(trimmed, "s1600");
    const variants: string[] = [upgraded];
    if (/googleusercontent\.com|bp\.blogspot\.com|blogger\.com/i.test(upgraded)) {
      variants.push(upgradeThumbnailUrl(trimmed, "s1024"));
    }
    if (upgraded !== trimmed) {
      variants.push(trimmed);
    }

    for (const v of variants) {
      if (seen.has(v)) continue;
      seen.add(v);
      const m = await measure(v);
      if (!m.ok) {
        if (m.networkError) sawNetworkError = true;
        rejectedReasons.push(`${v.slice(0, 50)}=${m.reason || "fail"}`);
        continue;
      }
      // For Blogger s1600 > 1MB, try the s1024 variant next if it exists and is >= 1000px wide
      if (v.includes("/s1600/") && m.bytes > BLOGGER_MAX_BYTES) {
        const smallerUrl = upgradeThumbnailUrl(trimmed, "s1024");
        if (!seen.has(smallerUrl)) {
          seen.add(smallerUrl);
          const sm = await measure(smallerUrl);
          if (sm.ok && sm.width >= 1000) return sm;
        }
        return m;
      }
      if (m.width >= MIN_GOOD_PHOTO_WIDTH) {
        return m;
      }
      if (m.width >= MIN_FALLBACK_PHOTO_WIDTH) {
        if (!fallback500 || m.width > fallback500.width) fallback500 = m;
        continue;
      }
      rejectedReasons.push(`lowres:${m.width}x${m.height}`);
    }
    return null;
  };

  for (const raw of candidateUrls) {
    if (!raw) continue;
    const good = await tryCandidate(raw);
    if (good) return { url: good.url, width: good.width, height: good.height, bytes: good.bytes, rejectedReasons };
  }

  // Try original page og:image fallback if feed images were too small or invalid
  if (opts?.fetchOgFallback) {
    const ogUrl = await opts.fetchOgFallback().catch(() => undefined);
    if (ogUrl) {
      const good = await tryCandidate(ogUrl);
      if (good) return { url: good.url, width: good.width, height: good.height, bytes: good.bytes, rejectedReasons };
    }
  }

  if (fallback500) {
    const f = fallback500 as MeasuredImageResult;
    return { url: f.url, width: f.width, height: f.height, bytes: f.bytes, rejectedReasons };
  }

  // On network error, preserve any previously saved good photo!
  if (sawNetworkError && opts?.existingGoodUrl && !isDisallowedPhotoUrl(opts.existingGoodUrl)) {
    return { url: opts.existingGoodUrl, keptExistingOnNetworkError: true, rejectedReasons };
  }

  return { rejectedReasons };
}
