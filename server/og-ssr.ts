import { currentEntries, guideDate, guideLink } from "../shared/guides.js";
import { articleLocales, CATEGORY_LABELS, isSupportedLang, LANG_OG_LOCALES, type SupportedLang } from "../shared/article-languages.js";
import { alternates, articleVersions, type Version } from "./services/article-versions.js";
import { publishedByNewsroom } from "./services/newsroom-eligibility.js";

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
  "regiao-metropolitana": {
    label: "Grande Rio",
    desc: "Notícias de Niterói, São Gonçalo, Maricá, Itaboraí, Rio Bonito e Tanguá — prefeituras e jornais locais (O Fluminense e O São Gonçalo).",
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
    question: "O que é o Olá Carioca?",
    answer:
      "O Olá Carioca (olacarioca.com.br) é um portal independente de jornalismo digital do Rio de Janeiro, combinando reportagens próprias da Redação e cobertura atualizada de cidade, esportes, cultura, shows, gastronomia, vida noturna e notícias internacionais.",
  },
  {
    question: "Quais assuntos e bairros do Rio de Janeiro o portal cobre?",
    answer:
      "Cobrimos trânsito, CET-Rio, MetrôRio, BRT, saúde, educação, obras e serviços públicos da Zona Sul, Zona Norte, Zona Oeste, Centro, Barra da Tijuca e Região Metropolitana, além de eventos em Copacabana, Ipanema, Lapa e Maracanã.",
  },
  {
    question: "Com que frequência as notícias do Olá Carioca são atualizadas?",
    answer:
      "O portal atualiza a curadoria de notícias continuamente ao longo do dia e a Redação publica 15 reportagens originais por dia em três turnos: manhã (07h–11h), tarde (13h–17h) e noite (19h–23h), no horário de Brasília.",
  },
  {
    question: "Onde acompanhar a agenda de shows, eventos culturais e vida noturna no Rio?",
    answer:
      "As editorias Shows (/categoria/shows), Cultura (/categoria/cultura) e Vida Noturna (/categoria/vida-noturna) reúnem estreias, festivais, peças, exposições, bares e programações de fim de semana na cidade.",
  },
  {
    question: "O Olá Carioca cobre Flamengo, Fluminense, Vasco e Botafogo?",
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
  return (process.env.SITE_URL || `${req?.protocol || "https"}://${req?.get?.("host") || "olacarioca.com.br"}`).replace(/\/$/, "");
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
  return `<header><nav aria-label="Editorias"><a href="/">Olá Carioca</a> ${links}</nav></header>`;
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
    const [allOriginals, recent, guides] = await Promise.all([
      storage.getOriginalArticles(30),
      storage.getNews(undefined, 12, 0),
      storage.getGuides(),
    ]);


    const originals = allOriginals
      .filter((a) => !(Array.isArray(a.tags) && a.tags.includes("guia-rio")))
      .slice(0, 10);

    const origIds = new Set(allOriginals.map((a) => a.id));
    const recentFiltered = recent.filter((a) => !origIds.has(a.id)).slice(0, 8);

    const pageTitle = "Olá Carioca — Notícias do Rio de Janeiro em Tempo Real";
    const pageDesc =
      "Acompanhe notícias atualizadas do Rio de Janeiro: cidade, trânsito, serviços públicos, esportes cariocas, cultura, shows, vida noturna e gastronomia.";

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "NewsMediaOrganization",
          name: "Olá Carioca",
          url: baseUrl,
          logo: {
            "@type": "ImageObject",
            url: `${baseUrl}/logo-google.png`,
            width: 512,
            height: 512,
          },
          areaServed: "Rio de Janeiro, Brazil",
          publishingPrinciples: `${baseUrl}/sobre`,
          sameAs: [
            "https://www.instagram.com/olacarioca.oficial/",
            "https://www.facebook.com/olacarioca.oficial",
          ],
          description: pageDesc,
        },
        {
          "@type": "WebSite",
          name: "Olá Carioca",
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
    <meta property="og:site_name" content="Olá Carioca" />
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

    const bodyHtml = `${renderNavHtml()}
      <main>
        <h1>Olá Carioca — Notícias do Rio de Janeiro em Tempo Real</h1>
        <p>${escAttr(pageDesc)}</p>
        ${guides.length > 0 ? `<section><h2>Guias Permanentes do Rio de Janeiro</h2>\n          ${guidesHtml}\n        </section>` : ""}
        ${originals.length > 0 ? `<section><h2>Destaques da Redação</h2>\n          ${originalsHtml}\n        </section>` : ""}
        ${recentFiltered.length > 0 ? `<section><h2>Últimas Notícias do Rio de Janeiro</h2>\n          ${recentHtml}\n        </section>` : ""}
      </main>
      ${renderFooterHtml()}`;

    return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
  } catch (err) {
    console.error("[og-ssr] injectHomeSSR error:", err);
    return html;
  }
}

export interface PageSSRResult {
  status: 200 | 301 | 404 | 503;
  html: string;
  cache: "public" | "nostore";
  redirectUrl?: string;
}

export function isValidCategory(slug: string): boolean {
  return Object.prototype.hasOwnProperty.call(CATEGORY_META, slug);
}

type InstitutionalSlug = "sobre" | "contato" | "privacidade" | "termos";

interface InstitutionalMeta {
  title: string;
  description: string;
  schemaType: "AboutPage" | "ContactPage" | "WebPage";
  bodyHtml: () => string;
}

const INSTITUTIONAL_PAGES: Record<InstitutionalSlug, InstitutionalMeta> = {
  sobre: {
    title: "Sobre Nós",
    description:
      "Conheça a missão editorial, o expediente e o compromisso com a informação local do Rio de Janeiro.",
    schemaType: "AboutPage",
    bodyHtml: () => `
          <p>O <strong>Olá Carioca</strong> (olacarioca.com.br) é um portal independente de notícias dedicado ao cotidiano do Rio de Janeiro e da Região Metropolitana. Nossa cobertura prioriza informações úteis para quem vive, trabalha e visita a cidade: trânsito, mobilidade, serviços públicos, clima, benefícios estaduais e municipais, cultura, gastronomia, shows e esportes cariocas.</p>
          <h2>Linha Editorial</h2>
          <p>Nosso objetivo é entregar notícias claras, diretas e verificadas, com leitura confortável em dispositivos móveis. Trabalhamos com apuração própria, curadoria de múltiplas fontes públicas e revisão editorial para dar contexto prático ao leitor carioca — sem sensacionalismo e sem títulos enganosos.</p>
          <h2>Expediente e Transparência</h2>
          <ul>
            <li><strong>Publicação:</strong> Olá Carioca</li>
            <li><strong>Redação:</strong> Rio de Janeiro — RJ, Brasil</li>
            <li><strong>E-mail editorial:</strong> contato@olacarioca.com.br</li>
          </ul>
          <h2>Política de Correções</h2>
          <p>Caso identifique qualquer erro factual, dado desatualizado ou necessidade de direito de resposta, entre em contato pelo e-mail acima informando o link da matéria. Atualizamos e sinalizamos correções com agilidade e transparência.</p>`,
  },
  contato: {
    title: "Contato",
    description:
      "Canais diretos com a redação, atendimento ao leitor e área comercial do Olá Carioca.",
    schemaType: "ContactPage",
    bodyHtml: () => `
          <p>Fale com nossa equipe para sugestões de pauta, correções, envios de assessoria de imprensa, parcerias ou publicidade.</p>
          <h2>Redação e Sugestões de Pauta</h2>
          <p>Envie informações, notas oficiais e releases para: <a href="mailto:contato@olacarioca.com.br">contato@olacarioca.com.br</a></p>
          <h2>Correções e Direito de Resposta</h2>
          <p>Inclua no assunto <strong>[Correção]</strong> e o endereço da notícia para atendimento prioritário pela nossa equipe editorial.</p>
          <h2>Comercial e Publicidade</h2>
          <p>Para formatos de mídia, patrocínio de seções ou projetos especiais voltados ao público do Rio de Janeiro, utilize o mesmo canal com o assunto <strong>[Comercial]</strong>.</p>
          <h2>Prazo de Resposta</h2>
          <p>Respondemos mensagens em horário comercial (segunda a sexta-feira, das 9h às 18h, horário de Brasília), normalmente em até 2 dias úteis.</p>`,
  },
  privacidade: {
    title: "Política de Privacidade",
    description:
      "Como coletamos, utilizamos e protegemos seus dados conforme a LGPD (Lei nº 13.709/2018) e diretrizes de publicidade.",
    schemaType: "WebPage",
    bodyHtml: () => `
          <p><em>Última atualização: ${new Date().getFullYear()}.</em></p>
          <p>O <strong>Olá Carioca</strong> respeita a privacidade de seus leitores e atua em conformidade com a Lei Geral de Proteção de Dados Pessoais (LGPD — Lei nº 13.709/2018).</p>
          <h2>1. Dados Coletados</h2>
          <ul>
            <li><strong>Newsletter:</strong> quando você se inscreve voluntariamente, armazenamos seu endereço de e-mail apenas para envio de boletins de notícias.</li>
            <li><strong>Métricas de audiência:</strong> o cookie oc_reader contém um código aleatório que expira 24 horas após o último acesso a uma matéria. Usamos uma chave diferente por matéria para evitar contagens repetidas no mesmo navegador por 24 horas. A rotina de limpeza remove as chaves vencidas e preserva os totais.</li>
            <li><strong>Dados técnicos de acesso:</strong> registros padrão de servidor (como navegador e horário da requisição) podem ser usados exclusivamente para segurança e estabilidade do portal.</li>
          </ul>
          <h2>2. Publicidade e Cookies (Google AdSense)</h2>
          <p>Este site pode exibir anúncios fornecidos pelo <strong>Google AdSense</strong> e parceiros de publicidade. O Google e seus parceiros podem utilizar cookies (como o cookie DoubleClick) para veicular anúncios com base nas visitas anteriores do usuário a este ou a outros sites na internet.</p>
          <p>Você pode desativar a publicidade personalizada a qualquer momento acessando as <a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">Configurações de Anúncios do Google</a> ou gerenciar cookies diretamente nas configurações do seu navegador.</p>
          <h2>3. Seus Direitos (LGPD)</h2>
          <p>Você tem direito a solicitar confirmação, acesso, correção ou exclusão de seus dados pessoais (como descadastramento da newsletter) enviando uma solicitação para <a href="mailto:contato@olacarioca.com.br">contato@olacarioca.com.br</a>.</p>
          <h2>4. Links Externos</h2>
          <p>Algumas matérias contêm links para sites e fontes externas. Não nos responsabilizamos pelas políticas de privacidade ou conteúdo de sites de terceiros.</p>`,
  },
  termos: {
    title: "Termos de Uso",
    description:
      "Condições gerais para acesso e utilização do portal Olá Carioca.",
    schemaType: "WebPage",
    bodyHtml: () => `
          <p>Ao acessar o <strong>Olá Carioca</strong> (olacarioca.com.br), você concorda com os termos e condições abaixo.</p>
          <h2>1. Uso do Conteúdo</h2>
          <p>Os textos originais, identidade visual e organização editorial do portal são protegidos por direitos autorais. É permitida a citação de trechos curtos com crédito explícito e link para a matéria original no Olá Carioca. A reprodução integral automatizada ou comercial sem autorização prévia é proibida.</p>
          <h2>2. Créditos a Fontes Externas</h2>
          <p>Quando o portal referencia informações de órgãos públicos, agências ou outros veículos de imprensa, os devidos créditos e links para as fontes originais são informados.</p>
          <h2>3. Precisão e Responsabilidade</h2>
          <p>Buscamos manter todas as informações atualizadas e precisas, especialmente em temas de utilidade pública (como trânsito, horários e serviços). Ainda assim, recomendamos sempre confirmar dados críticos diretamente nos canais oficiais antes de tomar decisões importantes.</p>
          <h2>4. Alterações</h2>
          <p>Estes Termos de Uso podem ser atualizados periodicamente para refletir mudanças editoriais, legais ou técnicas do portal.</p>`,
  },
};

export function injectInstitutionalSSR(html: string, slug: InstitutionalSlug, req: any): string {
  const page = INSTITUTIONAL_PAGES[slug];
  const baseUrl = getBaseUrl(req);
  const pageUrl = `${baseUrl}/${slug}`;
  const pageTitle = `${page.title} — Olá Carioca`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": page.schemaType,
        name: pageTitle,
        description: page.description,
        url: pageUrl,
        inLanguage: "pt-BR",
        isPartOf: {
          "@type": "WebSite",
          name: "Olá Carioca",
          url: `${baseUrl}/`,
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${baseUrl}/` },
          { "@type": "ListItem", position: 2, name: page.title, item: pageUrl },
        ],
      },
    ],
  };

  const headTags = `
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta name="description" content="${escAttr(page.description)}" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:title" content="${escAttr(pageTitle)}" />
    <meta property="og:description" content="${escAttr(page.description)}" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="${baseUrl}/og-default.png" />
    <meta property="og:site_name" content="Olá Carioca" />
    <meta property="og:locale" content="pt_BR" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escAttr(pageTitle)}" />
    <meta name="twitter:description" content="${escAttr(page.description)}" />
    <meta name="twitter:image" content="${baseUrl}/og-default.png" />
    <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
    <title>${escAttr(pageTitle)}</title>`;

  const bodyHtml = `${renderNavHtml()}
      <main>
        <nav aria-label="Breadcrumb"><a href="/">Home</a> / <span>${escAttr(page.title)}</span></nav>
        <article>
          <h1>${escAttr(page.title)}</h1>
          <p>${escAttr(page.description)}</p>${page.bodyHtml()}
        </article>
      </main>
      ${renderFooterHtml()}`;

  return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
}

export function injectNotFoundSSR(html: string): string {
  const headTags = `
    <meta name="robots" content="noindex, nofollow" />
    <meta name="description" content="A página solicitada não foi encontrada no Olá Carioca." />
    <title>Página não encontrada — Olá Carioca</title>`;

  const bodyHtml = `${renderNavHtml()}
      <main>
        <h1>404 — Página não encontrada</h1>
        <p>A página que você está procurando não existe ou foi movida.</p>
        <p><a href="/">Voltar para a página inicial do Olá Carioca</a></p>
      </main>
      ${renderFooterHtml()}`;

  return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
}

export function injectServiceUnavailableSSR(html: string): string {
  const headTags = `
    <meta name="robots" content="noindex, nofollow" />
    <meta name="description" content="Serviço temporariamente indisponível. Tente novamente em instantes." />
    <title>Serviço temporariamente indisponível — Olá Carioca</title>`;

  const bodyHtml = `${renderNavHtml()}
      <main>
        <h1>Serviço temporariamente indisponível</h1>
        <p>Não foi possível carregar esta página no momento. Tente novamente em instantes.</p>
      </main>
      ${renderFooterHtml()}`;

  return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
}

export function injectTagSSR(html: string, tag: string, req: any): string {
  const baseUrl = getBaseUrl(req);
  const cleanTag = String(tag || "").trim();
  const pageUrl = `${baseUrl}/tag/${encodeURIComponent(cleanTag)}`;
  const pageTitle = `#${cleanTag} — Olá Carioca`;
  const pageDesc = `Matérias marcadas com ${cleanTag} no Olá Carioca.`;

  const headTags = `
    <meta name="robots" content="noindex, follow" />
    <meta name="description" content="${escAttr(pageDesc)}" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:title" content="${escAttr(pageTitle)}" />
    <meta property="og:description" content="${escAttr(pageDesc)}" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Olá Carioca" />
    <title>${escAttr(pageTitle)}</title>`;

  const bodyHtml = `${renderNavHtml()}
      <main>
        <h1>#${escAttr(cleanTag)}</h1>
        <p>${escAttr(pageDesc)}</p>
      </main>
      ${renderFooterHtml()}`;

  return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
}

export function injectNoIndexAppRouteSSR(html: string, label: string): string {
  const pageTitle = `${label} — Olá Carioca`;
  const headTags = `
    <meta name="robots" content="noindex, nofollow" />
    <title>${escAttr(pageTitle)}</title>`;

  const bodyHtml = `${renderNavHtml()}
      <main>
        <h1>${escAttr(label)}</h1>
      </main>
      ${renderFooterHtml()}`;

  return replaceRootContent(replaceHeadTags(html, headTags), bodyHtml);
}

export async function renderCategorySSR(html: string, category: string, req: any): Promise<PageSSRResult> {
  const safeSlug = String(category || "").toLowerCase().trim();
  if (!isValidCategory(safeSlug)) {
    return { status: 404, html: injectNotFoundSSR(html), cache: "nostore" };
  }

  const meta = CATEGORY_META[safeSlug];
  let items: any[] = [];
  try {
    const { storage } = await import("./storage.js");
    items = await storage.getNews(safeSlug as any, 15, 0);
  } catch (err) {
    console.error("[og-ssr] renderCategorySSR db error:", err);
    return { status: 503, html: injectServiceUnavailableSSR(html), cache: "nostore" };
  }

  const baseUrl = getBaseUrl(req);
  const pageTitle = `${meta.label} no Rio de Janeiro — Olá Carioca`;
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
        name: `${meta.label} — Olá Carioca`,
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
    <meta property="og:site_name" content="Olá Carioca" />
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
        <h1>${escAttr(meta.label)} no Rio de Janeiro — Olá Carioca</h1>
        <p>${escAttr(meta.desc)}</p>
        <section>
          ${listHtml}
        </section>
      </main>
      ${renderFooterHtml()}`;

  return { status: 200, html: replaceRootContent(replaceHeadTags(html, headTags), bodyHtml), cache: "public" };
}

export async function injectCategorySSR(html: string, category: string, req: any): Promise<string> {
  const result = await renderCategorySSR(html, category, req);
  return result.html;
}

export async function renderArticleSSR(html: string, articleId: string, req: any): Promise<PageSSRResult> {
  const cleanId = String(articleId || "").trim();
  if (!cleanId) {
    return { status: 404, html: injectNotFoundSSR(html), cache: "nostore" };
  }

  let article: any;
  try {
    const { storage } = await import("./storage.js");
    article = await storage.getNewsById(cleanId);
  } catch (err) {
    console.error("[og-ssr] renderArticleSSR db error:", err);
    return { status: 503, html: injectServiceUnavailableSSR(html), cache: "nostore" };
  }

  if (!article) {
    return { status: 404, html: injectNotFoundSSR(html), cache: "nostore" };
  }

  // If the requested slug/id belonged to a duplicate, 301 redirect to the canonical article
  const canonicalKey = article.slug || article.id;
  if (cleanId !== article.id && cleanId !== article.slug && canonicalKey) {
    const langQ = typeof req.query?.lang === "string" && req.query.lang.trim() ? `?lang=${encodeURIComponent(req.query.lang.trim())}` : "";
    return {
      status: 301,
      html: "",
      cache: "public",
      redirectUrl: `/noticia/${encodeURIComponent(canonicalKey)}${langQ}`,
    };
  }

  const baseUrl = getBaseUrl(req);
  const slugOrId = article.slug || article.id;
  const isOriginal = Boolean(publishedByNewsroom(article) && article.content && article.content.trim().length >= 300);
  const requestedRaw = String(req.query?.lang || "").toLowerCase().trim();
  const requested: SupportedLang = isSupportedLang(requestedRaw) ? requestedRaw : "pt";
  let versions: Version[] = [];
  if (isOriginal) {
    try {
      [versions] = await articleVersions([article], baseUrl);
    } catch {
      return { status: 503, html: injectServiceUnavailableSSR(html), cache: "nostore" };
    }
  }
  const selected = versions.find(v => v.lang === requested);
  const lang = selected?.lang || "pt";
  const locale = articleLocales[lang];
  if (selected) article = selected.article;
  const pageUrl = selected?.url || `${baseUrl}/noticia/${encodeURIComponent(slugOrId)}`;
  const title = escAttr(article.title);
  const plainDesc = stripTags(article.description || "");
  const description = escAttr(plainDesc.slice(0, 200));
  const image = escAttr(article.imageUrl || `${baseUrl}/og-default.png`);
  const publishedIso = new Date(article.publishedAt).toISOString();
  const robotsDirective = selected ? "index, follow, max-image-preview:large" : "noindex, follow";
  const catMeta = CATEGORY_META[article.category] || { label: article.category, desc: "" };
  const section = CATEGORY_LABELS[lang][article.category] || catMeta.label;
  const labels: Record<SupportedLang, [string, string, string]> = {
    pt: ["Início", "Fonte", "Editoria"],
    en: ["Home", "Source", "Section"],
    es: ["Inicio", "Fuente", "Sección"],
    it: ["Home", "Fonte", "Sezione"],
    fr: ["Accueil", "Source", "Rubrique"],
    ru: ["Главная", "Источник", "Раздел"],
    zh: ["首页", "来源", "栏目"],
    hi: ["होम", "स्रोत", "श्रेणी"],
  };
  const pageLabels = labels[lang];
  const displaySource = article.source === "Diário do Carioca" ? "Olá Carioca" : article.source;
  const displayAuthor =
    article.author === "Redação Diário do Carioca" ? "Redação Olá Carioca" : article.author;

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
      dateModified: article.guideUpdate?.updatedAt || publishedIso,
      inLanguage: locale,
      mainEntityOfPage: {
        "@type": "WebPage",
        "@id": pageUrl,
      },
      author: {
        "@type": "Person",
        name: displayAuthor || "Redação Olá Carioca",
      },
      publisher: {
        "@type": "Organization",
        name: "Olá Carioca",
        url: baseUrl,
        logo: {
          "@type": "ImageObject",
          url: `${baseUrl}/logo-google.png`,
          width: 512,
          height: 512,
        },
      },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: pageLabels[0], item: `${baseUrl}/` },
        { "@type": "ListItem", position: 2, name: section, item: `${baseUrl}/categoria/${encodeURIComponent(article.category)}` },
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
    ${selected ? alternates(versions) : ""}
    <meta property="og:locale" content="${LANG_OG_LOCALES[lang]}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:type" content="article" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="675" />
    <meta property="og:site_name" content="Olá Carioca" />
    <meta property="article:published_time" content="${publishedIso}" />
    <meta property="article:section" content="${escAttr(article.category)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${image}" />
    <script type="application/ld+json">${jsonLdSafe}</script>
    <title>${title} — Olá Carioca</title>`;

  const bodyContent = isOriginal ? cleanArticleHtml(article.content || "") : `<p>${description}</p>`;
  const bodyHtml = `${renderNavHtml()}
      <main>
        <article>
          <h1>${title}</h1>
          <p>${description}</p>
          <p><strong>${pageLabels[1]}:</strong> ${escAttr(displaySource)} | <strong>${pageLabels[2]}:</strong> ${escAttr(section)}</p>
          <img src="${image}" width="1200" height="675" alt="${title}" />
          ${article.guideUpdate && lang === "pt" ? `<section><h2>Programação no Rio</h2><ul>${currentEntries(article.guideUpdate).map(item =>
            `<li>${guideDate(item)} · <a href="${guideLink(item)}">${escAttr(item.title)}</a> ${escAttr(item.venue)}</li>`
          ).join("")}</ul><a href="https://www.riotur.rio/ano-inteiro">Programação completa na Riotur</a></section>` : ""}
          ${bodyContent}
        </article>
      </main>
      ${renderFooterHtml()}`;

  const localizedHtml = html.replace(/<html lang="[^"]*"/i, `<html lang="${locale}"`);
  return { status: 200, html: replaceRootContent(replaceHeadTags(localizedHtml, headTags), bodyHtml),
    cache: isOriginal && versions.length < 3 ? "nostore" : "public" };
}

export async function injectArticleOG(html: string, articleId: string, req: any): Promise<string> {
  const result = await renderArticleSSR(html, articleId, req);
  return result.html;
}

export async function resolvePageSSR(reqPath: string, baseHtml: string, req: any): Promise<PageSSRResult> {
  const raw = String(reqPath || "/").split("?")[0].split("#")[0];
  const normalized = raw.replace(/\/+$/, "") || "/";

  if (normalized === "/") {
    try {
      const html = await injectHomeSSR(baseHtml, req);
      return { status: 200, html, cache: "public" };
    } catch (err) {
      console.error("[og-ssr] resolvePageSSR home error:", err);
      return { status: 503, html: injectServiceUnavailableSSR(baseHtml), cache: "nostore" };
    }
  }

  if (normalized === "/sobre" || normalized === "/contato" || normalized === "/privacidade" || normalized === "/termos") {
    const slug = normalized.slice(1) as InstitutionalSlug;
    return { status: 200, html: injectInstitutionalSSR(baseHtml, slug, req), cache: "public" };
  }

  if (normalized === "/admin") {
    return { status: 200, html: injectNoIndexAppRouteSSR(baseHtml, "Painel Administrativo"), cache: "nostore" };
  }
  if (normalized === "/login") {
    return { status: 200, html: injectNoIndexAppRouteSSR(baseHtml, "Entrar"), cache: "nostore" };
  }
  if (normalized === "/register") {
    return { status: 200, html: injectNoIndexAppRouteSSR(baseHtml, "Cadastro"), cache: "nostore" };
  }

  const catMatch = normalized.match(/^\/categoria\/([^/]+)$/);
  if (catMatch) {
    let decoded = "";
    try {
      decoded = decodeURIComponent(catMatch[1]);
    } catch {
      return { status: 404, html: injectNotFoundSSR(baseHtml), cache: "nostore" };
    }
    return renderCategorySSR(baseHtml, decoded, req);
  }

  const artMatch = normalized.match(/^\/noticia\/(.+)$/);
  if (artMatch) {
    let decoded = "";
    try {
      decoded = decodeURIComponent(artMatch[1]);
    } catch {
      return { status: 404, html: injectNotFoundSSR(baseHtml), cache: "nostore" };
    }
    return renderArticleSSR(baseHtml, decoded, req);
  }

  const tagMatch = normalized.match(/^\/tag\/([^/]+)$/);
  if (tagMatch) {
    let decoded = "";
    try {
      decoded = decodeURIComponent(tagMatch[1]);
    } catch {
      return { status: 404, html: injectNotFoundSSR(baseHtml), cache: "nostore" };
    }
    return { status: 200, html: injectTagSSR(baseHtml, decoded, req), cache: "public" };
  }

  return { status: 404, html: injectNotFoundSSR(baseHtml), cache: "nostore" };
}

export async function buildLlmsTxt(baseUrl: string): Promise<string> {
  const cleanBase = baseUrl.replace(/\/$/, "");
  const { storage } = await import("./storage.js");
  const allOriginals = await storage.getOriginalArticles(40);
  const guides = await storage.getGuides();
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

  return `# Olá Carioca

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
