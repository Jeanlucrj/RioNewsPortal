function escAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const ALLOWED_TAGS = new Set([
  "p", "h2", "h3", "h4", "h5", "h6",
  "strong", "b", "em", "i", "u",
  "ul", "ol", "li", "br", "blockquote", "a", "img",
]);

/**
 * Zero-dependency HTML sanitizer for SSR `<noscript><article>` output.
 * Avoids `sanitize-html` which triggers ERR_REQUIRE_ESM on Vercel's CJS runtime.
 */
function cleanArticleHtml(html: string): string {
  if (!html) return "";
  let out = html
    // Remove script/style/iframe/object/embed/svg blocks completely
    .replace(/<(script|style|iframe|object|embed|svg|noscript|form)[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  out = out.replace(/<\/?([a-z][a-z0-9]*)\b([^>]*)>/gi, (full, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (full.startsWith("</")) {
      return tag === "br" || tag === "img" ? "" : `</${tag}>`;
    }
    if (tag === "br") return "<br>";
    if (tag === "a") {
      const hrefMatch = rawAttrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const href = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || "").trim();
      if (/^https?:\/\//i.test(href)) {
        return `<a href="${escAttr(href)}" rel="noopener noreferrer">`;
      }
      return "<a>";
    }
    if (tag === "img") {
      const srcMatch = rawAttrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const altMatch = rawAttrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const src = (srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3] || "").trim();
      if (!/^https?:\/\//i.test(src)) return "";
      const alt = (altMatch?.[1] || altMatch?.[2] || altMatch?.[3] || "").trim();
      return `<img src="${escAttr(src)}" alt="${escAttr(alt)}">`;
    }
    return `<${tag}>`;
  });

  return out;
}

export async function injectArticleOG(html: string, articleId: string, req: any): Promise<string> {
  try {
    const { storage } = await import("./storage.js");
    const article = await storage.getNewsById(articleId);
    if (!article) return html;

    const baseUrl = (process.env.SITE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
    const slugOrId = article.slug || article.id;
    const pageUrl = `${baseUrl}/noticia/${encodeURIComponent(slugOrId)}`;
    const title = escAttr(article.title);
    const plainDesc = (article.description || "").replace(/<[^>]*>/g, "").trim();
    const description = escAttr(plainDesc.slice(0, 200));
    const image = escAttr(article.imageUrl || `${baseUrl}/og-default.png`);
    const publishedIso = new Date(article.publishedAt).toISOString();
    const isOriginal = Boolean(article.isManual && article.content && article.content.trim().length >= 300);
    const robotsDirective = isOriginal ? "index, follow, max-image-preview:large" : "noindex, follow";

    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "NewsArticle",
      headline: article.title,
      description: plainDesc.slice(0, 200),
      image: {
        "@type": "ImageObject",
        url: article.imageUrl || `${baseUrl}/og-default.png`,
        width: 1200,
        height: 675,
      },
      datePublished: publishedIso,
      dateModified: publishedIso,
      mainEntityOfPage: {
        "@type": "WebPage",
        "@id": pageUrl,
      },
      author: {
        "@type": "Person",
        name: article.author || "Redação Diário do Carioca",
      },
      publisher: {
        "@type": "Organization",
        name: "Diário do Carioca",
        url: baseUrl,
        logo: {
          "@type": "ImageObject",
          url: `${baseUrl}/favicon.svg`,
        },
      },
    };
    const jsonLdSafe = JSON.stringify(jsonLd).replace(/</g, "\\u003c");

    const ogTags = `
    <meta name="robots" content="${robotsDirective}" />
    <meta name="description" content="${description}" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:type" content="article" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="675" />
    <meta property="og:site_name" content="Diário do Carioca" />
    <meta property="article:published_time" content="${publishedIso}" />
    <meta property="article:section" content="${escAttr(article.category)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${image}" />
    <script type="application/ld+json">${jsonLdSafe}</script>
    <title>${title} — Diário do Carioca</title>`;

    let output = html
      .replace(/<title>[^<]*<\/title>/, "")
      .replace(/<meta name="robots"[^>]*>/g, "")
      .replace(/<meta name="description"[^>]*>/g, "")
      .replace(/<meta property="og:[^"]*"[^>]*>/g, "")
      .replace("</head>", () => `${ogTags}\n  </head>`);

    if (isOriginal) {
      const noscriptArticle = `<noscript><article><h1>${title}</h1><p>${description}</p><img src="${image}" width="1200" height="675" alt="${title}" />${cleanArticleHtml(article.content || "")}</article></noscript>`;
      if (output.includes('<script type="module"')) {
        output = output.replace('<script type="module"', () => `${noscriptArticle}\n    <script type="module"`);
      } else {
        output = output.replace("</body>", () => `${noscriptArticle}\n  </body>`);
      }
    }

    return output;
  } catch (err) {
    console.error("[og-ssr] injectArticleOG error:", err);
    return html;
  }
}
