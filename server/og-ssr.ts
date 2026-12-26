function escAttr(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function stripTags(value: string): string {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

const ALLOWED_TAGS = new Set([
  "p", "h2", "h3", "h4", "h5", "h6",
  "strong", "b", "em", "i", "u",
  "ul", "ol", "li", "br", "blockquote", "a", "img",
]);

const CATEGORY_META: Record<string, { label: string; desc: string }> = {
  cidade: {
    label: "Cidade",
    desc: "Notícias do Rio de Janeiro sobre trânsito, metrô, ônibus, obras, saúde, segurança e serviços públicos em todos os bairros cariocas.",
  },
  cultura: {
    label: "Cultura",
    desc: "Exposições, museus, teatro, cinema, literatura e programação cultural no Rio de Janeiro.",
  },
  esportes: {
    label: "Esportes",
    desc: "Cobertura diária de Flamengo, Fluminense, Vasco, Botafogo, Maracanã e esportes do Rio e do Brasil.",
  },
  shows: {
    label: "Shows",
    desc: "Agenda de shows, festivais, concertos e ingressos no Rio de Janeiro.",
  },
  "vida-noturna": {
    label: "Vida Noturna",
    desc: "Bares, baladas, festas, rodas de samba e os principais roteiros da noite carioca.",
  },
  gastronomia: {
    label: "Gastronomia",
    desc: "Restaurantes, botequins, chefs, receitas refrescantes e novidades gastronômicas do Rio de Janeiro.",
  },
  internacional: {
    label: "Internacional",
    desc: "Principais acontecimentos globais, economia, diplomacia e ciência em português.",
  },
  geral: {
    label: "Geral",
    desc: "Últimas notícias do Rio de Janeiro e do Brasil atualizadas em tempo real.",
  },
};

export interface FaqItem {
  question: string;
  answer: string;
}

export const HOME_FAQ_ITEMS: FaqItem[] = [
  {
    question: "O que é o Diário do Carioca?",
    answer:
      "O Diário do Carioca (odiariocarioca.com.br) é um portal independente de jornalismo digital do Rio de Janeiro, combinando reportagens próprias da Redação e cobertura atualizada de cidade, esportes, cultura, shows, gastronomia, vida noturna e notícias internacionais.",
  },
  {
    question: "Quais assuntos e bairros do Rio de Janeiro o portal cobre?",
    answer:
      "Cobrimos trânsito, CET-Rio, MetrôRio, BRT, saúde, educação, obras e serviços públicos da Zona Sul, Zona Norte, Zona Oeste, Centro, Barra da Tijuca e Região Metropolitana, além de eventos em Copacabana, Ipanema, Lapa e Maracanã.",
  },
  {
    question: "Com que frequência as notícias do Diário do Carioca são atualizadas?",
    answer:
      "O portal atualiza a curadoria de notícias continuamente ao longo do dia e a Redação publica 15 reportagens originais por dia em três turnos: manhã (07h–11h), tarde (13h–17h) e noite (19h–23h), no horário de Brasília.",
  },
  {
    question: "Onde acompanhar a agenda de shows, eventos culturais e vida noturna no Rio?",
    answer:
      "As editorias Shows (/categoria/shows), Cultura (/categoria/cultura) e Vida Noturna (/categoria/vida-noturna) reúnem estreias, festivais, peças, exposições, bares e programações de fim de semana na cidade.",
  },
  {
    question: "O Diário do Carioca cobre Flamengo, Fluminense, Vasco e Botafogo?",
    answer:
      "Sim. A editoria Esportes (/categoria/esportes) prioriza os quatro grandes clubes do Rio de Janeiro, partidas no Maracanã, campeonatos nacionais e destaques do esporte brasileiro.",
  },
  {
    question: "Posso ler as notícias em inglês ou espanhol?",
    answer:
      "Sim. O cabeçalho do site oferece alternância rápida entre Português (PT), Inglês (EN) e Espanhol (ES), permitindo que visitantes e turistas no Rio acompanhem as matérias no idioma preferido.",
  },
];

function getBaseUrl(req: any): string {
  return (process.env.SITE_URL || `${req?.protocol || "https"}://${req?.get?.("host") || "odiariocarioca.com.br"}`).replace(/\/$/, "");
}

function replaceHeadTags(html: string, newHeadTags: string): string {
  return html
    .replace(/<title>[^<]*<\/title>/gi, "")
    .replace(/<link\s+rel=["']canonical["'][^>]*>/gi, "")
    .replace(/<meta\s+name=["']robots["'][^>]*>/gi, "")
    .replace(/<meta\s+name=["']description["'][^>]*>/gi, "")
    .replace(/<meta\s+property=["']og:[^"']*["'][^>]*>/gi, "")
    .replace(/<meta\s+name=["']twitter:[^"']*["'][^>]*>/gi, "")
    .replace("</head>", () => `${newHeadTags}\n  </head>`);
}

function replaceRootContent(html: string, innerHtml: string): string {
  const startMarker = "<!-- SSR_ROOT_START -->";
  const endMarker = "<!-- SSR_ROOT_END -->";
  const sIdx = html.indexOf(startMarker);
  const eIdx = html.indexOf(endMarker);
  if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
    return `${html.slice(0, sIdx + startMarker.length)}\n${innerHtml}\n    ${html.slice(eIdx)}`;
  }
  return html.replace(/<div id="root">[\s\S]*?<\/div>/i, () => `<div id="root">${startMarker}\n${innerHtml}\n    ${endMarker}</div>`);
}

function renderNavHtml(): string {
  const links = Object.entries(CATEGORY_META)
    .map(([slug, meta]) => `<a href="/categoria/${slug}">${escAttr(meta.label)}</a>`)
    .join(" ");
  return `<header><nav aria-label="Editorias"><a href="/">Diário do Carioca</a> ${links}</nav></header>`;
}

function renderFooterHtml(): string {
  return `<footer><nav aria-label="Institucional"><a href="/sobre">Sobre</a> <a href="/contato">Contato</a> <a href="/privacidade">Privacidade</a> <a href="/termos">Termos</a> <a href="/rss.xml">RSS</a> <a href="/sitemap.xml">Sitemap</a> <a href="/llms.txt">Guia para IA</a></nav></footer>`;
}

/**
 * Zero-dependency HTML sanitizer for SSR article output.
 * Avoids `sanitize-html` which triggers ERR_REQUIRE_ESM on Vercel's CJS runtime.
 */
function cleanArticleHtml(html: string): string {
  if (!html) return "";
  let out = html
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
      if (/^https?:\/\//i.test(href) || href.startsWith("/")) {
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

function extractArticleFaq(html: string): FaqItem[] {
  if (!html) return [];
  const items: FaqItem[] = [];
  const regex = /<h[23][^>]*>([^<]*\?)\s*<\/h[23]>\s*<p[^>]*>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null && items.length < 6) {
    const q = stripTags(match[1]);
    const a = stripTags(match[2]);
    if (q.length >= 10 && a.length >= 15) {
      items.push({ question: q, answer: a.slice(0, 400) });
    }
  }
  return items;
}

export async function injectHomeSSR(html: string, req: any): Promise<string> {
  try {
    const { storage } = await import("./storage.js");
    const baseUrl = getBaseUrl(req);
    const [allOriginals, recent] = await Promise.all([
      storage.getOriginalArticles(30),
      storage.getNews(undefined, 12, 0),
    ]);

    const guides = allOriginals.filter((a) => Array.isArray(a.tags) && a.tags.includes("guia-rio"));
    const originals = allOriginals
      .filter((a) => !(Array.isArray(a.tags) && a.tags.includes("guia-rio")))
      .slice(0, 10);

    const origIds = new Set(allOriginals.map((a) => a.id));
    const recentFiltered = recent.filter((a) => !origIds.has(a.id)).slice(0, 8);

    const pageTitle = "Diário do Carioca — Notícias do Rio de Janeiro em Tempo Real";
    const pageDesc =
      "Acompanhe notícias atualizadas do Rio de Janeiro: cidade, trânsito, serviços públicos, esportes cariocas, cultura, shows, vida noturna e gastronomia.";

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "NewsMediaOrganization",
          name: "Diário do Carioca",
          url: baseUrl,
          logo: {
            "@type": "ImageObject",
            url: `${baseUrl}/og-default.png`,
          },
          areaServed: "Rio de Janeiro, Brazil",
          publishingPrinciples: `${baseUrl}/sobre`,
          description: pageDesc,
        },
        {
          "@type": "WebSite",
          name: "Diário do Carioca",
          url: `${baseUrl}/`,
          inLanguage: "pt-BR",
        },
        {
          "@type": "ItemList",
          name: "Guias Permanentes e Reportagens da Redação",
          itemListElement: [...guides, ...originals].slice(0, 16).map((a, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            name: a.title,
            url: `${baseUrl}/noticia/${encodeURIComponent(a.slug || a.id)}`,
          })),
        },
        {
          "@type": "FAQPage",
          mainEntity: HOME_FAQ_ITEMS.map((faq) => ({
            "@type": "Question",
            name: faq.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: faq.answer,
            },
          })),
        },
      ],
    };

    const headTags = `
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta name="description" content="${escAttr(pageDesc)}" />
    <link rel="canonical" href="${baseUrl}/" />
    <meta property="og:title" content="${escAttr(pageTitle)}" />
    <meta property="og:description" content="${escAttr(pageDesc)}" />
    <meta property="og:url" content="${baseUrl}/" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="${baseUrl}/og-default.png" />
    <meta property="og:site_name" content="Diário do Carioca" />
    <meta property="og:locale" content="pt_BR" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escAttr(pageTitle)}" />
    <meta name="twitter:description" content="${escAttr(pageDesc)}" />
    <meta name="twitter:image" content="${baseUrl}/og-default.png" />
    <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
    <title>${escAttr(pageTitle)}</title>`;

    const guidesHtml = guides
      .map(
        (a) =>
          `<article><h3><a href="/noticia/${encodeURIComponent(a.slug || a.id)}">${escAttr(a.title)}</a></h3><p>${escAttr(stripTags(a.description || ""))}</p></article>`
      )
      .join("\n          ");

    const originalsHtml = originals
      .slice(0, 10)
      .map(
        (a) =>
          `<article><h3><a href="/noticia/${encodeURIComponent(a.slug || a.id)}">${escAttr(a.title)}</a></h3><p>${escAttr(stripTags(a.description || ""))}</p></article>`
      )
      .join("\n          ");

    const recentHtml = recentFiltered
      .map(
        (a) =>
          `<article><h3><a href="/noticia/${encodeURIComponent(a.slug || a.id)}">${escAttr(a.title)}</a></h3><p>${escAttr(stripTags(a.description || ""))}</p></article>`
      )
      .join("\n          ");

    const faqHtml = HOME_FAQ_ITEMS.map(
      (f) => `<article><h3>${escAttr(f.question)}</h3><p>${escAttr(f.answer)}</p></article>`
    ).join("\n          ");

    const bodyHtml = `${renderNavHtml()}
      <main>
        <h1>Diário do Carioca — Notícias do Rio de Janeiro em Tempo Real</h1>
        <p>${escAttr(pageDesc)}</p>
        ${guides.length > 0 ? `<section><h2>Guias Permanentes do Rio de Janeiro</h2>\n          ${guidesHtml}\n        </section>` : ""}
        ${originals.length > 0 ? `<section><h2>Destaques da Redação</h2>\n          ${originalsHtml}\n        </section>` : ""}
        ${recentFiltered.length > 0 ? `<section><h2>Últimas Notícias do Rio de Janeiro</h2>\n          ${recentHtml}\n        </section>` : ""}
        <section><h2>Perguntas Frequentes sobre o Diário do Carioca e o Rio de Janeiro</h2>
          ${faqHtml}
        </section>
      </main>
      ${renderFooterHtml()}`;

    return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
  } catch (err) {
    console.error("[og-ssr] injectHomeSSR error:", err);
    return html;
  }
}

export async function injectCategorySSR(html: string, category: string, req: any): Promise<string> {
  try {
    const safeSlug = String(category || "geral").toLowerCase().trim();
    const meta = CATEGORY_META[safeSlug] || {
      label: safeSlug.charAt(0).toUpperCase() + safeSlug.slice(1),
      desc: `Últimas notícias de ${safeSlug} no Rio de Janeiro — Diário do Carioca.`,
    };
    const { storage } = await import("./storage.js");
    const baseUrl = getBaseUrl(req);
    const items = await storage.getNews(safeSlug as any, 15, 0);

    const pageTitle = `${meta.label} no Rio de Janeiro — Diário do Carioca`;
    const pageUrl = `${baseUrl}/categoria/${encodeURIComponent(safeSlug)}`;

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "CollectionPage",
          name: pageTitle,
          description: meta.desc,
          url: pageUrl,
          inLanguage: "pt-BR",
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Início", item: `${baseUrl}/` },
            { "@type": "ListItem", position: 2, name: meta.label, item: pageUrl },
          ],
        },
        {
          "@type": "ItemList",
          name: `${meta.label} — Diário do Carioca`,
          itemListElement: items.slice(0, 12).map((a, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            name: a.title,
            url: `${baseUrl}/noticia/${encodeURIComponent(a.slug || a.id)}`,
          })),
        },
      ],
    };

    const headTags = `
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta name="description" content="${escAttr(meta.desc)}" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:title" content="${escAttr(pageTitle)}" />
    <meta property="og:description" content="${escAttr(meta.desc)}" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="${baseUrl}/og-default.png" />
    <meta property="og:site_name" content="Diário do Carioca" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escAttr(pageTitle)}" />
    <meta name="twitter:description" content="${escAttr(meta.desc)}" />
    <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
    <title>${escAttr(pageTitle)}</title>`;

    const listHtml = items
      .map(
        (a) =>
          `<article><h2><a href="/noticia/${encodeURIComponent(a.slug || a.id)}">${escAttr(a.title)}</a></h2><p>${escAttr(stripTags(a.description || ""))}</p></article>`
      )
      .join("\n          ");

    const bodyHtml = `${renderNavHtml()}
      <main>
        <h1>${escAttr(meta.label)} no Rio de Janeiro — Diário do Carioca</h1>
        <p>${escAttr(meta.desc)}</p>
        <section>
          ${listHtml}
        </section>
      </main>
      ${renderFooterHtml()}`;

    return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
  } catch (err) {
    console.error("[og-ssr] injectCategorySSR error:", err);
    return html;
  }
}

export async function injectArticleOG(html: string, articleId: string, req: any): Promise<string> {
  try {
    const { storage } = await import("./storage.js");
    const article = await storage.getNewsById(articleId);
    if (!article) return html;

    const baseUrl = getBaseUrl(req);
    const slugOrId = article.slug || article.id;
    const pageUrl = `${baseUrl}/noticia/${encodeURIComponent(slugOrId)}`;
    const title = escAttr(article.title);
    const plainDesc = stripTags(article.description || "");
    const description = escAttr(plainDesc.slice(0, 200));
    const image = escAttr(article.imageUrl || `${baseUrl}/og-default.png`);
    const publishedIso = new Date(article.publishedAt).toISOString();
    const isOriginal = Boolean(article.isManual && article.content && article.content.trim().length >= 300);
    const robotsDirective = isOriginal ? "index, follow, max-image-preview:large" : "noindex, follow";
    const catMeta = CATEGORY_META[article.category] || { label: article.category, desc: "" };

    const graph: any[] = [
      {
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
        inLanguage: "pt-BR",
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
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Início", item: `${baseUrl}/` },
          { "@type": "ListItem", position: 2, name: catMeta.label, item: `${baseUrl}/categoria/${encodeURIComponent(article.category)}` },
          { "@type": "ListItem", position: 3, name: article.title, item: pageUrl },
        ],
      },
    ];

    const detectedFaq = isOriginal ? extractArticleFaq(article.content || "") : [];
    if (detectedFaq.length > 0) {
      graph.push({
        "@type": "FAQPage",
        mainEntity: detectedFaq.map((f) => ({
          "@type": "Question",
          name: f.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: f.answer,
          },
        })),
      });
    }

    const jsonLdSafe = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");

    const headTags = `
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

    const bodyContent = isOriginal ? cleanArticleHtml(article.content || "") : `<p>${description}</p>`;
    const bodyHtml = `${renderNavHtml()}
      <main>
        <article>
          <h1>${title}</h1>
          <p>${description}</p>
          <p><strong>Fonte:</strong> ${escAttr(article.source)} | <strong>Editoria:</strong> ${escAttr(catMeta.label)}</p>
          <img src="${image}" width="1200" height="675" alt="${title}" />
          ${bodyContent}
        </article>
      </main>
      ${renderFooterHtml()}`;

    return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
  } catch (err) {
    console.error("[og-ssr] injectArticleOG error:", err);
    return html;
  }
}

export async function buildLlmsTxt(baseUrl: string): Promise<string> {
  const cleanBase = baseUrl.replace(/\/$/, "");
  const { storage } = await import("./storage.js");
  const allOriginals = await storage.getOriginalArticles(40);
  const guides = allOriginals.filter((a) => Array.isArray(a.tags) && a.tags.includes("guia-rio"));
  const originals = allOriginals
    .filter((a) => !(Array.isArray(a.tags) && a.tags.includes("guia-rio")))
    .slice(0, 25);

  const editorias = Object.entries(CATEGORY_META)
    .map(([slug, meta]) => `- [${meta.label}](${cleanBase}/categoria/${slug}): ${meta.desc}`)
    .join("\n");

  const guideLines = guides
    .map((a) => {
      const url = `${cleanBase}/noticia/${encodeURIComponent(a.slug || a.id)}`;
      const desc = stripTags(a.description || "").slice(0, 180);
      return `- [${a.title}](${url}): ${desc}`;
    })
    .join("\n");

  const articles = originals
    .map((a) => {
      const url = `${cleanBase}/noticia/${encodeURIComponent(a.slug || a.id)}`;
      const date = new Date(a.publishedAt).toISOString().split("T")[0];
      const desc = stripTags(a.description || "").slice(0, 180);
      return `- [${a.title}](${url}) (${date}): ${desc}`;
    })
    .join("\n");

  return `# Diário do Carioca

> Portal de jornalismo digital do Rio de Janeiro (${cleanBase}). Cobertura atualizada de cidade, trânsito, serviços públicos, esportes cariocas, cultura, shows, vida noturna, gastronomia e notícias internacionais. Conteúdo disponível em português (PT), inglês (EN) e espanhol (ES).

## Editorias

${editorias}

${guides.length > 0 ? `## Guias Permanentes do Rio de Janeiro\n\n${guideLines}\n\n` : ""}## Feeds e Mapas

- [Sitemap Principal](${cleanBase}/sitemap.xml)
- [Google News Sitemap](${cleanBase}/sitemap-news.xml)
- [Feed RSS](${cleanBase}/rss.xml)

## Reportagens Recentes da Redação

${articles || "- Nenhuma reportagem original encontrada no momento."}
`;
}
