import type { PhotoCredit } from "../../shared/schema.js";
import { verifyMediaWithVision } from "./media-vision-guard.js";
import { compatibleClip } from "./editorial-media.js";
import { normalizeImageKey } from "./stock-image-service.js";

export const NEUTRAL_BRAND_IMAGE_URL = "https://olacarioca.com.br/og-default.png";
const USER_AGENT = "OlaCarioca/1.0 (https://olacarioca.com.br; jeanluiz38@gmail.com)";

export interface LicensedPhotoCandidate {
  url: string;
  alt: string;
  credit: PhotoCredit;
  source: PhotoCredit["source"];
  query: string;
}

const FORBIDDEN_CREDIT_RE =
  /\b(direitos reservados|divulga[çc][ãa]o|riotur|cbf|globo|ge\.globo|g1|folhapress|estad[ãa]o|reuters|afp|associated press|getty|shutterstock|alamy|google|instagram|facebook|twitter|x\.com|tiktok|youtube|flamengo|fluminense|vasco|botafogo|assessoria)\b/i;

const CRIME_TOPIC_RE =
  /\b(crime|homic[íi]dio|assassinat|executad|balead|tiroteio|mort[eo]|morre|preso|pris[ãa]o|detido|apreend|fuzil|granada|coca[íi]na|droga|tr[áa]fico|roubo|assalto|agredid|agress[ãa]o|suspeito)\b/i;

function stripHtml(input: string): string {
  return String(input || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function isCrimeArticle(article: { title?: string; description?: string }): boolean {
  return CRIME_TOPIC_RE.test(`${article.title || ""} ${article.description || ""}`);
}

export function isForbiddenPhotoSource(text: string): boolean {
  return FORBIDDEN_CREDIT_RE.test(stripHtml(text || ""));
}

export function formatPhotoCredit(credit: Omit<PhotoCredit, "creditLine">): string {
  const prefix = credit.isArchive ? "Foto de arquivo · " : "Foto: ";
  const base = `${prefix}${credit.author}/${credit.source}`;
  if (credit.source === "Wikimedia Commons" && credit.license) {
    return `${base} (${credit.license})`;
  }
  return base;
}

/**
 * Validates Agência Brasil credit strictly:
 * MUST match "<Photographer Name>/Agência Brasil" and MUST NOT contain
 * "direitos reservados", "divulgação", or any forbidden agency/club/network.
 */
export function validateAgenciaBrasilCredit(
  rawCredit: string,
  captionOrTitle = ""
): { ok: boolean; author?: string; reason?: string } {
  const cleaned = stripHtml(rawCredit);
  if (!cleaned) {
    return { ok: false, reason: "Crédito ausente." };
  }
  if (isForbiddenPhotoSource(cleaned) || isForbiddenPhotoSource(captionOrTitle)) {
    return { ok: false, reason: "Foto com direitos reservados, divulgação ou fonte proibida." };
  }
  const match = cleaned.match(/^(?:foto\s*:\s*)?([^/]{3,80}?)\s*\/\s*ag[êe]ncia brasil$/i);
  if (!match?.[1]) {
    return { ok: false, reason: `Crédito fora do padrão "Nome/Agência Brasil": "${cleaned}"` };
  }
  const rawAuthor = match[1]
    .replace(/^.*?\bfoto\s*:\s*/i, "")
    .replace(/^.*?\(/, "")
    .replace(/^.*?[.;]\s*/, "")
    .trim()
    .replace(/\s+/g, " ");
  const author = rawAuthor;
  if (!author || author.length < 3 || /^ag[êe]ncia brasil$/i.test(author) || /^arquivo$/i.test(author)) {
    return { ok: false, reason: "Nome do fotógrafo inválido." };
  }
  if (isForbiddenPhotoSource(author)) {
    return { ok: false, reason: "Autor/crédito proibido." };
  }
  return { ok: true, author };
}

/**
 * Validates Wikimedia Commons license strictly:
 * Accepts ONLY Public domain, CC0, CC BY, CC BY-SA (rejects NC, ND, missing license, missing author).
 */
export function validateWikimediaLicense(
  licenseShortName?: string | null,
  licenseUrl?: string | null,
  rawArtist?: string | null
): { ok: boolean; author?: string; license?: string; licenseUrl?: string; reason?: string } {
  const license = stripHtml(licenseShortName || "");
  const artist = stripHtml(rawArtist || "")
    .replace(/^No machine-readable author provided\.\s*/i, "")
    .replace(/\s*assumed\s*\(based on copyright claims\)\.?$/i, "")
    .trim()
    .slice(0, 90);
  const url = String(licenseUrl || "").trim();

  if (!artist || artist.length < 2) {
    return { ok: false, reason: "Autor ausente no Wikimedia Commons." };
  }
  if (isForbiddenPhotoSource(artist)) {
    return { ok: false, reason: `Autor/fonte proibida no Wikimedia: "${artist}"` };
  }
  if (!license) {
    return { ok: false, reason: "Licença ausente no Wikimedia Commons." };
  }
  if (/\b(nc|nd|non[- ]?commercial|no[- ]?derivatives|copyrighted|fair use|all rights reserved)\b/i.test(license)) {
    return { ok: false, reason: `Licença não permitida: "${license}"` };
  }

  const isPD = /^(public domain|pd(-[\w.]+)?)$/i.test(license) || /^pd\b/i.test(license);
  const isCC0 = /^cc0\b/i.test(license);
  const isCCBY = /^cc[- ]by(\s*\d\.\d)?(\s+[a-z]{2})?$/i.test(license);
  const isCCBYSA = /^cc[- ]by[- ]sa(\s*\d\.\d)?(\s+[a-z]{2})?$/i.test(license);

  if (!isPD && !isCC0 && !isCCBY && !isCCBYSA) {
    return { ok: false, reason: `Licença fora das aceitas (PD, CC0, CC BY, CC BY-SA): "${license}"` };
  }

  const fallbackLicenseUrl = isCC0
    ? "https://creativecommons.org/publicdomain/zero/1.0/"
    : isPD
      ? "https://creativecommons.org/publicdomain/mark/1.0/"
      : "";
  const finalUrl = /^https:\/\//i.test(url) ? url : fallbackLicenseUrl;

  if ((isCCBY || isCCBYSA) && !finalUrl) {
    return { ok: false, reason: "Link da licença CC ausente." };
  }

  return { ok: true, author: artist, license, licenseUrl: finalUrl || undefined };
}

/**
 * Gate ensuring NO photo (except the neutral Olá Carioca brand card) is ever saved/published
 * without confirmed author, allowed source, and valid license metadata (for Wikimedia).
 */
export function canPublishPhotoWithCredit(
  imageUrl?: string | null,
  credit?: PhotoCredit | null
): boolean {
  if (!imageUrl) return false;
  if (imageUrl === NEUTRAL_BRAND_IMAGE_URL) return true;
  if (/pixabay\.com\/get\//i.test(imageUrl)) return false;
  if (!credit) return false;
  if (!credit.author || credit.author.trim().length < 2) return false;
  if (isForbiddenPhotoSource(credit.author) || isForbiddenPhotoSource(credit.creditLine)) return false;
  if (credit.source === "Agência Brasil") {
    return validateAgenciaBrasilCredit(`${credit.author}/Agência Brasil`).ok;
  }
  if (credit.source === "Wikimedia Commons") {
    return validateWikimediaLicense(credit.license, credit.licenseUrl, credit.author).ok;
  }
  if (credit.source === "Pexels") {
    return Boolean(credit.creditLine && credit.creditLine.includes("Pexels"));
  }
  return false;
}

/**
 * Builds Portuguese queries for Agência Brasil / Wikimedia Commons (preferring RJ landmarks)
 * and English queries for Pexels fallback.
 */
export function buildLicensedPhotoQueries(article: {
  title: string;
  description?: string;
  category?: string;
}): { pt: string[]; en: string[] } {
  const norm = `${article.title || ""} ${article.description || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/\bmaracana\b/.test(norm)) {
    return {
      pt: ["Maracanã estádio Rio de Janeiro", "Maracanã"],
      en: ["maracana stadium rio de janeiro"],
    };
  }
  if (/\bnilton santos\b|\bengenhao\b/.test(norm)) {
    return {
      pt: ["Estádio Nilton Santos Engenhão Rio", "Estádio Nilton Santos"],
      en: ["nilton santos stadium rio de janeiro"],
    };
  }
  if (/\bsao januario\b/.test(norm)) {
    return {
      pt: ["Estádio São Januário Vasco", "São Januário"],
      en: ["sao januario stadium rio"],
    };
  }
  if (/\bcaminho niemeyer\b/.test(norm)) {
    return {
      pt: ["Caminho Niemeyer Niterói", "MAC Niterói"],
      en: ["niteroi contemporary art museum"],
    };
  }
  if (/\bbr[- ]?101\b/.test(norm)) {
    return {
      pt: ["BR-101 Rio de Janeiro rodovia", "Rodovia BR-101"],
      en: ["highway road green mountains brazil"],
    };
  }
  if (/\bniteroi\b/.test(norm) && /\bturismo|iptu|hoteis|lei\b/.test(norm)) {
    return {
      pt: ["Niterói MAC Boa Viagem", "Niterói praia"],
      en: ["niteroi guanabara bay"],
    };
  }
  if (/\bicarai\b/.test(norm) && /\bgospel|show|celebra|musica\b/.test(norm)) {
    return {
      pt: ["show palco luzes noite", "Praia de Icaraí Niterói"],
      en: ["outdoor concert stage lights night"],
    };
  }
  if (/\bcamboinhas\b|\belefante[- ]marinho\b/.test(norm)) {
    return {
      pt: ["elefante marinho praia", "Praia de Camboinhas Niterói"],
      en: ["elephant seal beach sand"],
    };
  }
  if (/\bvila isabel\b/.test(norm) && /\bdemolicao|casarao|ecoponto\b/.test(norm)) {
    return {
      pt: ["demolição prédio escavadeira", "Vila Isabel Rio de Janeiro"],
      en: ["excavator demolishing old building"],
    };
  }
  if (/\bvila isabel\b/.test(norm) && /\blixo|coleta|entulho\b/.test(norm)) {
    return {
      pt: ["acúmulo de lixo rua Rio de Janeiro", "coleta de lixo urbana"],
      en: ["garbage bags street sidewalk"],
    };
  }
  if (/\bmeier\b/.test(norm)) {
    return {
      pt: ["Méier Rio de Janeiro", "calçada comércio Rio de Janeiro"],
      en: ["city sidewalk urban street"],
    };
  }
  if (/\bcarnaval\b/.test(norm)) {
    return {
      pt: ["Carnaval Rio de Janeiro Sapucaí", "Sambódromo Marquês de Sapucaí"],
      en: ["rio de janeiro carnival samba"],
    };
  }
  if (/\breveillon\b|\bano[- ]novo\b/.test(norm) && !/\btransito|cet[- ]rio|interdic|seguranca|apreend\b/.test(norm)) {
    return {
      pt: ["Réveillon Copacabana fogos", "fogos Copacabana"],
      en: ["fireworks beach night rio de janeiro"],
    };
  }
  if (/\bcet[- ]rio|transito|corrida vera cruz\b/.test(norm)) {
    return {
      pt: ["trânsito Rio de Janeiro CET-Rio", "operação de trânsito"],
      en: ["traffic cones asphalt road"],
    };
  }
  if (/\bhemodialise|hospital|clinica\b/.test(norm)) {
    return {
      pt: ["hemodiálise hospital equipamento", "sala hospitalar moderna"],
      en: ["dialysis machine hospital room"],
    };
  }
  if (/\bgaleao|aeroporto\b/.test(norm) && /\bcocaina|droga|apreend|preso\b/.test(norm)) {
    return {
      pt: ["Aeroporto Internacional do Galeão", "bagagem raio-x aeroporto"],
      en: ["airport luggage security scanner"],
    };
  }
  if (/\bsamambaia|homicidio|balead|fuzil|granada|acao da pm\b/.test(norm)) {
    return {
      pt: ["operação policial viatura noite", "polícia segurança"],
      en: ["police siren lights night"],
    };
  }
  if (/\btrump|congresso|eua\b/.test(norm) && !/\bcuba|havana\b/.test(norm)) {
    return {
      pt: ["Capitólio Estados Unidos Washington", "Congresso dos Estados Unidos"],
      en: ["us capitol building washington dc"],
    };
  }
  if (/\bcuba|havana\b/.test(norm)) {
    return {
      pt: ["Havana Cuba porto", "bandeira de Cuba Havana"],
      en: ["havana cuba harbor coast"],
    };
  }
  if (/\bisrael|netanyahu|jerusalem\b/.test(norm)) {
    return {
      pt: ["Jerusalém Israel", "Israel gabinete"],
      en: ["jerusalem skyline dusk"],
    };
  }
  if (/\bhezbollah|libano|beirute\b/.test(norm)) {
    return {
      pt: ["Beirute Líbano", "Líbano cidade"],
      en: ["beirut lebanon city"],
    };
  }
  if (/\bfilme|cinema|tigre de papel|thriller\b/.test(norm)) {
    return {
      pt: ["sala de cinema poltronas", "cinema projeção"],
      en: ["empty red cinema seats dark"],
    };
  }
  if (/\bmelancia|gengibre|suco\b/.test(norm)) {
    return {
      pt: ["suco de melancia copo", "melancia fresca"],
      en: ["watermelon juice glass"],
    };
  }
  if (/\bprf\b/.test(norm)) {
    return {
      pt: ["Polícia Rodoviária Federal viatura", "PRF rodovia"],
      en: ["highway patrol road"],
    };
  }
  if (/\bbasquete|nbb|nba|\d{2,3}\s*(?:a|x)\s*\d{2,3}\b/.test(norm)) {
    return {
      pt: ["basquete quadra cesta", "bola de basquete"],
      en: ["basketball hoop indoor court"],
    };
  }
  const cleanTitle = (article.title || "").replace(/[^a-zA-Z0-9À-ÿ\s-]/g, " ").split(/\s+/).slice(0, 5).join(" ").trim();
  return { pt: cleanTitle ? [cleanTitle] : ["Rio de Janeiro"], en: ["newspaper journalism desk"] };
}

async function fetchWithRetry(url: string, init: RequestInit = {}, attempts = 2): Promise<Response> {
  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fetch(url, {
        ...init,
        signal: init.signal || AbortSignal.timeout(9000),
        headers: { "User-Agent": USER_AGENT, ...(init.headers || {}) },
      });
    } catch (err) {
      lastErr = err;
      if (i < attempts) await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
  throw lastErr;
}

/**
 * 1) Agência Brasil (agenciabrasil.ebc.com.br/fotos)
 * Strictly validates photographer credit format "Nome/Agência Brasil".
 */
export async function searchAgenciaBrasilPhotos(
  query: string,
  usedKeys: Set<string>,
  limit = 6
): Promise<LicensedPhotoCandidate[]> {
  try {
    const searchUrl = `https://agenciabrasil.ebc.com.br/search?term=${encodeURIComponent(query)}&type=foto`;
    const res = await fetchWithRetry(searchUrl);
    if (!res.ok) return [];
    const html = await res.text();
    const rawLinks = Array.from(
      new Set(
        Array.from(html.matchAll(/href="((?:https:\/\/agenciabrasil\.ebc\.com\.br)?\/foto\/[^"]+)"/gi)).map((m) =>
          m[1].startsWith("http") ? m[1] : `https://agenciabrasil.ebc.com.br${m[1]}`
        )
      )
    ).slice(0, Math.min(limit * 2, 10));

    const results: LicensedPhotoCandidate[] = [];
    for (const pageUrl of rawLinks) {
      if (results.length >= limit) break;
      try {
        const pRes = await fetchWithRetry(pageUrl);
        if (!pRes.ok) continue;
        const pHtml = await pRes.text();
        const ogImg = pHtml.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1];
        const ogTitle = stripHtml(pHtml.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1] || "");
        if (!ogImg || !/^https:\/\/imagens\.ebc\.com\.br\//i.test(ogImg)) continue;
        if (usedKeys.has(normalizeImageKey(ogImg))) continue;

        // Extract photographer credit strictly from meta/caption/credit elements (NOT site footer!)
        const creditMatch = pHtml.match(/(?:Foto\s*:\s*|\()([A-ZÀ-Ú][A-Za-zÀ-ÿ.'’ -]{2,50}\/\s*Ag[êe]ncia Brasil)/i)
          || pHtml.match(/title="([A-ZÀ-Ú][A-Za-zÀ-ÿ.'’ -]{2,50}\/\s*Ag[êe]ncia Brasil)"/i);
        const rawCredit = creditMatch?.[1] || "";
        const validation = validateAgenciaBrasilCredit(rawCredit, ogTitle);
        if (!validation.ok || !validation.author) continue;

        const baseCredit = {
          author: validation.author,
          source: "Agência Brasil" as const,
          sourceUrl: pageUrl,
          isArchive: true,
        };
        const credit: PhotoCredit = {
          ...baseCredit,
          creditLine: formatPhotoCredit(baseCredit),
        };
        if (!canPublishPhotoWithCredit(ogImg, credit)) continue;

        results.push({
          url: ogImg,
          alt: ogTitle,
          credit,
          source: "Agência Brasil",
          query,
        });
      } catch {
        // Skip unreachable detail page
      }
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * 2) Wikimedia Commons (official API)
 * Strictly validates license (PD, CC0, CC BY, CC BY-SA) and non-empty artist.
 */
export async function searchWikimediaCommonsPhotos(
  query: string,
  usedKeys: Set<string>,
  limit = 6
): Promise<LicensedPhotoCandidate[]> {
  try {
    const sUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&list=search` +
      `&srsearch=${encodeURIComponent(query)}&srnamespace=6&srlimit=${Math.min(limit * 2, 12)}&format=json`;
    const sRes = await fetchWithRetry(sUrl);
    if (!sRes.ok) return [];
    const sJson = (await sRes.json()) as { query?: { search?: Array<{ title?: string }> } };
    const titles = (sJson.query?.search || [])
      .map((item) => item.title || "")
      .filter((t) => /\.(jpe?g|png|webp)$/i.test(t));
    if (titles.length === 0) return [];

    const iUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.join("|"))}` +
      `&prop=imageinfo&iiprop=url|extmetadata|size|mime&iiurlwidth=1280&format=json`;
    const iRes = await fetchWithRetry(iUrl);
    if (!iRes.ok) return [];
    const iJson = (await iRes.json()) as { query?: { pages?: Record<string, any> } };
    const pages = Object.values(iJson.query?.pages || {}) as any[];

    const results: LicensedPhotoCandidate[] = [];
    for (const p of pages) {
      if (results.length >= limit) break;
      const info = p.imageinfo?.[0];
      if (!info) continue;
      const mime = String(info.mime || "").toLowerCase();
      if (!/^image\/(jpeg|png|webp)$/.test(mime)) continue;
      const w = Number(info.width || 0);
      const h = Number(info.height || 0);
      if (w < 800 || h < 450 || w < h) continue;
      const imgUrl = String(info.thumburl || info.url || "").trim();
      if (!/^https:\/\//i.test(imgUrl) || usedKeys.has(normalizeImageKey(imgUrl))) continue;

      const ext = info.extmetadata || {};
      const lic = validateWikimediaLicense(
        ext.LicenseShortName?.value,
        ext.LicenseUrl?.value,
        ext.Artist?.value
      );
      if (!lic.ok || !lic.author || !lic.license) continue;

      const desc = stripHtml(ext.ImageDescription?.value || p.title || "").slice(0, 180);
      if (isForbiddenPhotoSource(desc)) continue;

      const pageUrl = `https://commons.wikimedia.org/wiki/${encodeURIComponent(String(p.title || "").replace(/ /g, "_"))}`;
      const baseCredit = {
        author: lic.author,
        source: "Wikimedia Commons" as const,
        license: lic.license,
        licenseUrl: lic.licenseUrl,
        sourceUrl: pageUrl,
        isArchive: true,
      };
      const credit: PhotoCredit = {
        ...baseCredit,
        creditLine: formatPhotoCredit(baseCredit),
      };
      if (!canPublishPhotoWithCredit(imgUrl, credit)) continue;

      results.push({
        url: imgUrl,
        alt: desc || String(p.title || ""),
        credit,
        source: "Wikimedia Commons",
        query,
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * 3) Pexels fallback (only used if Agência Brasil and Wikimedia Commons return no approved photo).
 * Always attaches photographer credit. Never uses expiring pixabay.com/get/* links.
 */
export async function searchPexelsLicensedPhotos(
  query: string,
  usedKeys: Set<string>,
  limit = 6
): Promise<LicensedPhotoCandidate[]> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return [];
  try {
    const resp = await fetchWithRetry(
      `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=10&page=1&orientation=landscape`,
      { headers: { Authorization: key } }
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      photos?: Array<{
        url?: string;
        photographer?: string;
        alt?: string;
        width?: number;
        height?: number;
        src?: { large2x?: string; large?: string };
      }>;
    };
    const results: LicensedPhotoCandidate[] = [];
    for (const p of data.photos || []) {
      if (results.length >= limit) break;
      const imgUrl = p.src?.large2x || p.src?.large || "";
      const author = stripHtml(p.photographer || "");
      if (!imgUrl || !author || (p.width ?? 0) < (p.height ?? 0)) continue;
      if (/pixabay\.com\/get\//i.test(imgUrl) || usedKeys.has(normalizeImageKey(imgUrl))) continue;

      const baseCredit = {
        author,
        source: "Pexels" as const,
        sourceUrl: p.url,
        isArchive: true,
      };
      const credit: PhotoCredit = {
        ...baseCredit,
        creditLine: formatPhotoCredit(baseCredit),
      };
      if (!canPublishPhotoWithCredit(imgUrl, credit)) continue;

      results.push({
        url: imgUrl,
        alt: stripHtml(p.alt || ""),
        credit,
        source: "Pexels",
        query,
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Unified priority photo selector for Redação:
 *   1. Agência Brasil ("Nome/Agência Brasil" only)
 *   2. Wikimedia Commons (PD, CC0, CC BY, CC BY-SA only)
 *   3. Pexels (with photographer credit — never pixabay.com/get/*)
 *   4. Neutral Olá Carioca art (never blocks publishing)
 *
 * Every candidate MUST pass vision AI (matchesSubject=true, placeOk=true, score>=8)
 * and credit validation before being returned.
 */
export async function selectLicensedPhotoWithAI(input: {
  title: string;
  description: string;
  category: string;
  usedImageUrls?: string[];
  enQueries?: string[];
  ptQueries?: string[];
  deadlineMs?: number;
}): Promise<{
  imageUrl: string;
  credit: PhotoCredit | null;
  source: PhotoCredit["source"];
  visionScore?: number;
  visionReason?: string;
}> {
  const usedKeys = new Set<string>(
    (input.usedImageUrls || []).map((u) => normalizeImageKey(u)).filter(Boolean)
  );
  const autoQ = buildLicensedPhotoQueries(input);
  const ptQueries = Array.from(new Set([...(input.ptQueries || []), ...autoQ.pt])).slice(0, 3);
  const enQueries = Array.from(new Set([...(input.enQueries || []), ...autoQ.en])).slice(0, 3);
  const topic = `${input.title} ${input.description}`;

  const pastDeadline = () => Boolean(input.deadlineMs && Date.now() >= input.deadlineMs);
  const tryCandidates = async (candidates: LicensedPhotoCandidate[]) => {
    for (const c of candidates) {
      if (pastDeadline()) return null;
      if (!canPublishPhotoWithCredit(c.url, c.credit)) continue;
      if (!compatibleClip(topic, c.alt)) continue;
      const vision = await verifyMediaWithVision(
        c.url,
        { title: input.title, description: input.description, category: input.category },
        "photo",
        { deadlineMs: input.deadlineMs }
      );
      if (vision.approved) {
        return {
          imageUrl: c.url,
          credit: c.credit,
          source: c.source,
          visionScore: vision.score,
          visionReason: vision.reason,
        };
      }
      console.log(`🚫 [LicensedPhoto:${c.source}] Reprovada "${input.title.slice(0, 38)}" (nota ${vision.score}/10: ${vision.reason})`);
    }
    return null;
  };

  // 1) Agência Brasil
  for (const q of ptQueries) {
    if (pastDeadline()) break;
    const cands = await searchAgenciaBrasilPhotos(q, usedKeys, 4);
    const hit = await tryCandidates(cands);
    if (hit) return hit;
  }

  // 2) Wikimedia Commons
  for (const q of ptQueries) {
    if (pastDeadline()) break;
    const cands = await searchWikimediaCommonsPhotos(q, usedKeys, 5);
    const hit = await tryCandidates(cands);
    if (hit) return hit;
  }

  // 3) Pexels fallback
  for (const q of enQueries) {
    if (pastDeadline()) break;
    const cands = await searchPexelsLicensedPhotos(q, usedKeys, 5);
    const hit = await tryCandidates(cands);
    if (hit) return hit;
  }

  // 4) Neutral Olá Carioca brand card (never blocks publishing)
  return {
    imageUrl: NEUTRAL_BRAND_IMAGE_URL,
    credit: {
      author: "Olá Carioca",
      source: "Olá Carioca",
      isArchive: false,
      creditLine: "Arte: Olá Carioca",
    },
    source: "Olá Carioca",
  };
}
