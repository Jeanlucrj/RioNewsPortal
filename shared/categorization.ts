import { type NewsCategory } from "./schema.js";

// Keywords that are unambiguously sports (not also place names)
const unambiguousSportsKeywords = [
    "brasileirão", "campeonato brasileiro", "futebol", "escalação", "gol", "estádio",
    "maracanã", "libertadores", "champions league", "copa do brasil", "placar", "convocação",
    "palmeiras", "corinthians", "são paulo fc", "grêmio", "atlético",
    "série a", "série b", "copa sul-americana", "seleção brasileira",
    "atacante", "zagueiro", "goleiro", "artilheiro",
    "campeonato carioca", "premier league", "laliga", "la liga", "real madrid", "barcelona",
    "supercopa", "boxe", "mma", "ufc", "tênis", "tenis", "vôlei", "volei", "basquete", "surfe", "surf",
    "semifinal", "final do campeonato", "nba", "nfl", "fórmula 1", "formula 1", "são silvestre",
    "globe soccer", "rei da américa", "rainha da américa", "copinha"
];

// Keywords that are ALSO place names in Rio — require extra sports context to classify as sports
const ambiguousSportsKeywords = [
    "botafogo", "flamengo", "fluminense", "vasco"
];

// Context words that confirm sports intent when found alongside ambiguous keywords
const sportsContextWords = [
    "jogo", "time", "clube", "gol", "futebol", "partida", "campeonato", "rodada",
    "escalação", "técnico", "reforço", "contratação", "jogador", "atacante",
    "zagueiro", "goleiro", "meia", "torcida", "torcedor", "vitória", "derrota",
    "empate", "classificação", "rebaixamento", "série a", "série b",
    "brasileirão", "libertadores", "copa", "estádio", "maracanã", "placar",
    "pênalti", "cartão", "arbitragem", "árbitro", "var",
    "semifinal", "quartas", "oitavas", "turno",
    "artilheiro", "capitão", "titular", "reserva", "substituição", "copinha"
];

// Words that strongly indicate the keyword is being used as a place name, not a team
const placeContextWords = [
    "bairro", "rua", "avenida", "praia", "zona sul", "zona norte", "zona oeste",
    "casarão", "desaba", "desabamento", "incêndio", "prédio", "edifício",
    "morador", "moradores", "comunidade", "favela", "estação", "metrô",
    "trânsito", "acidente", "operário", "bombeiros", "resgate", "hospital",
    "delegacia", "assalto", "arrastão", "obra", "prefeitura",
    "restaurante", "bar", "shopping", "loja", "mercado"
];

export const categoryKeywords: Record<Exclude<NewsCategory, "geral">, string[]> = {
    esportes: [
        ...unambiguousSportsKeywords,
        ...ambiguousSportsKeywords,
    ],
    shows: [
        "show de ", "shows", "festival de música", "concerto", "turnê",
        "ingressos", "setlist", "musical", "rock in rio", "todo mundo no rio",
        "anuncia show", "em show", "no palco"
    ],
    cultura: [
        "cinema", "filme", "teatro", "exposição de arte", "exposição gratuita",
        "museu", "literatura", "livro", "livros", "novela", "ator", "atriz",
        "documentário", "galeria de arte", "obra de arte", "bienal"
    ],
    gastronomia: [
        "restaurante", "restaurantes", "gastronomia", "culinária", "cardápio",
        "degustação", "vinhos", "vinho", "chef", "comer e beber", "receita fácil",
        "receita culinária", "receitas fáceis", "petiscos", "botequim", "boteco",
        "churrascaria", "pizzaria", "hamburgueria", "confeitaria", "padaria",
        "bistrô", "cafeteria", "cervejaria", "sommelier", "sobremesa",
        "drinques", "foie gras", "bolo de reis", "cozinha caiçara", "macarronada",
        "suco de melancia", "gastronômico", "gastronômica"
    ],
    internacional: [
        "estados unidos", "eua", "china", "europa", "rússia", "ucrânia", "irã",
        "cuba", "venezuela", "trump", "biden", "macron", "putin", "xi jinping",
        "otan", "onu", "diplomacia", "chanceler", "itamaraty", "relações exteriores",
        "embaixada", "caxemira", "chile", "argentina", "espanha", "itália", "frança"
    ],
    "vida-noturna": [
        "balada", "vida noturna", "boate", "nightclub", "night club",
        "pista de dança", "dj set", "open bar", "happy hour", "after office", "after party",
        "rooftop bar", "bares noturnos", "bar noturno",
        "festa noturna", "pedra do sal", "rio scenarium", "clubbing",
        "barzinho", "noite carioca", "noite no rio",
    ],
    cidade: [
        "prefeitura do rio", "prefeitura municipal", "cet-rio", "obras municipais",
        "manutenção urbana", "pavimentação", "iluminação pública", "calçada",
        "secretaria municipal", "subprefeitura", "brt", "transcarioca",
    ],
    "regiao-metropolitana": [],
};

// Map source/API categories to our local categories
const externalCategoryMapping: Record<string, NewsCategory> = {
    "esportes": "esportes",
    "futebol": "esportes",
    "pop & arte": "cultura",
    "turismo e viagem": "geral",
    "economia": "geral",
    "política": "geral",
    "mundo": "internacional",

    "business": "geral",
    "entertainment": "cultura",
    "environment": "geral",
    "food": "gastronomia",
    "health": "geral",
    "politics": "geral",
    "science": "geral",
    "sports": "esportes",
    "technology": "geral",
    "top": "geral",
    "world": "internacional",
    "tourism": "geral"
};

// Dedicated sources whose editorial niche is already guaranteed by the feed URL
export const DEDICATED_FEED_SOURCES = new Set<string>([
    "GloboEsporte",
    "Agência Brasil - Esportes",
    "Gazeta do Povo - Esportes",
    "Agência Brasil - Cultura",
    "Gazeta do Povo - Cultura",
    "O Globo - Cultura",
    "Veja Rio - Programe-se",
    "Agenda Cultural Rio de Janeiro",
    "Veja Rio - Comer & Beber",
    "Agência Brasil - Internacional",
    "Prefeitura do Rio",
    "Prefeitura do Rio - Infraestrutura",
    "Prefeitura do Rio - Saúde",
    "Prefeitura do Rio - CET-Rio",
    "Prefeitura do Rio - BRT",
    "Prefeitura do Rio - Transportes",
    "COR-Rio",
    "COR-Rio - Trânsito",
    "COR-Rio - Metrô",
    "COR-Rio - Alerta Rio",
    "Prefeitura de Niterói",
    "Prefeitura de São Gonçalo",
    "Prefeitura de Rio Bonito",
    "Prefeitura de Tanguá",
    "O Fluminense",
    "O São Gonçalo",
    "Folha do Leste",
    "Enfoco",
]);

const sportsBlacklist = [
    "nuclear", "militar", "bélico", "armas", "ogivas", "mísseis", "exército",
    "marinha", "aeronáutica", "defesa nacional", "otan", "nato", "parlamento",
    "eleições", "diplomacia", "macron", "biden", "trump",
    "vagas", "emprego", "concurso", "oportunidade",
    "corpos de", "acidente de lancha", "lancha", "velório", "sepultamento",
    "assassinado", "assassinada", "homicídio", "esfaquead", "balead", "tiroteio",
    "frente fria", "previsão do tempo", "meteorológic", "operação especial",
    "datafolha", "cnpj técnico", "fiscalização em ônibus"
];

const sportsStrictTragedyOnly = [
    "corpos de", "acidente de lancha", "frente fria", "previsão do tempo", "meteorológic"
];

// Hard safety guard so crime, tragedy, politics, tax, weather and utilities NEVER land in lifestyle tabs
const lifestyleBlacklist = [
    "assassinado", "assassinada", "assassinato", "homicídio", "latrocínio",
    "esfaquead", "balead", "tiros", "tiroteio", "morto", "morta", "mortos", "mortes",
    "morre ", "morreu", "esmagamento", "tumulto", "acidente", "atropelad", "corpos",
    "desaparecid", "preso", "presa", "prisão", "prisões", "apreensão", "apreensões",
    "tráfico", "traficante", "delegacia", "polícia", "policial", "policiais",
    "sargento", "crime", "criminoso", "sequestr", "assalto", "arrastão", "roubo", "algema", "pm de folga",
    "emagrecedor", "câncer", "doente", "saúde dos idosos", "exposição ao sol",
    "imposto de renda", "malha fina", "receita federal", "receita paga", "reforma tributária",
    "tributa", "tributário", "déficit", "tesouro", "cobrança retroativa", "cpf",
    "cbs", "ibs", "startups", "pib", "juros", "inflação", "bolsa ", "banco ",
    "mpf", "stf", "juiz", "juíza", "justiça", "tribunal", "processo", "cobrado",
    "moraes", "bolsonaro", "lula", "posse", "esplanada", "ditadura", "senado", "câmara",
    "ciclone", "temporal", "temporais", "tempestade", "chuvas", "fortes chuvas",
    "alagamento", "apagão", "apagões", "sem luz", "sem energia", "falta de luz",
    "vazamento", "adutora", "abastecimento de água", "praias impróprias",
    "interditada", "interdição", "vias interditadas", "esquema de segurança",
    "operação tolerância zero", "operação réveillon", "fechada", "fechado",
    "metrô", "metrôrio", "operação especial", "viagem de réveillon",
    "reconciliação", "namoro", "beijos", "zoa seguidores", "vaquinha", "detona",
    "abandono paterno", "bilheteria dos cinemas", "discurso de ódio"
];

// Specifically prevent "Receita Federal" / financial "receita" from triggering gastronomia
const gastronomyFinanceBlacklist = [
    "receita federal", "receita paga", "malha fina", "imposto", "tributo",
    "tribut", "fiscal", "arrecadação", "orçamento", "déficit", "tesouro",
    "faturamento", "lucro", "vendas de natal", "videogame", "emagrecedor"
];

// Prevent domestic Brazilian politics/weather/crime from landing in internacional
const domesticNonInternationalTerms = [
    "ministro moraes", "alexandre de moraes", "bolsonaro", "lula",
    "resoluções de ano novo", "evitar a ressaca", "fogos de artifício",
    "previsão do tempo", "fim do mundo", "como escolhas de lula"
];

function matchKeyword(text: string, keyword: string): boolean {
    const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^\\wÀ-ÿ])${escapedKeyword}([^\\wÀ-ÿ]|$)`, 'i');
    return regex.test(text);
}

function hasAnyTerm(text: string, terms: string[]): boolean {
    const lower = text.toLowerCase();
    return terms.some(t => lower.includes(t));
}

function isBlockedForCategory(category: NewsCategory, title: string, desc = "", dedicated = false): boolean {
    const lowerTitle = title.toLowerCase();
    if (category === "esportes") {
        const list = dedicated ? sportsStrictTragedyOnly : sportsBlacklist;
        return list.some(term => lowerTitle.includes(term));
    }
    if (category === "gastronomia") {
        if (hasAnyTerm(lowerTitle, lifestyleBlacklist) || hasAnyTerm(lowerTitle, gastronomyFinanceBlacklist)) {
            return true;
        }
        return false;
    }
    if (category === "vida-noturna") {
        return hasAnyTerm(lowerTitle, lifestyleBlacklist);
    }
    if (category === "shows") {
        return hasAnyTerm(lowerTitle, lifestyleBlacklist) || lowerTitle.includes("palco da posse") || lowerTitle.includes("show de bola");
    }
    if (category === "cultura") {
        if (lowerTitle.includes("exposição de arte") || lowerTitle.includes("exposição gratuita")) return false;
        return hasAnyTerm(lowerTitle, lifestyleBlacklist) || lowerTitle.includes("exposição ao sol") || lowerTitle.includes("lei que tributa streaming") || lowerTitle.includes("lei do streaming");
    }
    if (category === "internacional") {
        if (hasAnyTerm(lowerTitle, domesticNonInternationalTerms) && !matchKeyword(lowerTitle + " " + desc.toLowerCase(), "cuba") && !matchKeyword(lowerTitle, "trump") && !matchKeyword(lowerTitle, "eua")) {
            return true;
        }
    }
    return false;
}

function isAmbiguousKeywordSports(fullText: string): boolean {
    const lower = fullText.toLowerCase();
    const hasPlaceContext = placeContextWords.some(w => matchKeyword(lower, w));
    const hasSportsContext = sportsContextWords.some(w => matchKeyword(lower, w));

    if (hasPlaceContext && !hasSportsContext) return false;
    if (hasSportsContext) return true;
    return false;
}

function matchesSportsKeyword(text: string, fullText: string): boolean {
    if (unambiguousSportsKeywords.some(kw => matchKeyword(text, kw))) {
        return true;
    }
    if (ambiguousSportsKeywords.some(kw => matchKeyword(text, kw))) {
        return isAmbiguousKeywordSports(fullText);
    }
    return false;
}

export function detectCategory(
    title: string,
    description?: string,
    sourceName?: string,
    externalCategories?: string[]
): NewsCategory {
    const lowerTitle = title.toLowerCase();
    const lowerDesc = (description || "").toLowerCase().substring(0, 300);
    const fullText = lowerTitle + " " + lowerDesc;
    const isGazeta = sourceName?.toLowerCase().includes("gazeta do povo");

    if (externalCategories && externalCategories.length > 0) {
        for (const extCat of externalCategories) {
            const mapped = externalCategoryMapping[extCat.toLowerCase()];
            if (mapped && mapped !== "geral") {
                if (mapped === "esportes" && isGazeta) return "geral";
                if (isBlockedForCategory(mapped, title, description)) return "geral";
                return mapped;
            }
        }
    }

    const priorityOrder: Exclude<NewsCategory, "geral">[] = ["esportes", "internacional", "shows", "cultura", "gastronomia", "vida-noturna"];

    const titleMatches: NewsCategory[] = [];
    for (const category of priorityOrder) {
        if (category === "esportes") {
            if (isGazeta || isBlockedForCategory("esportes", title, description)) continue;
            if (matchesSportsKeyword(lowerTitle, fullText)) {
                titleMatches.push(category);
            }
            continue;
        }

        if (isBlockedForCategory(category, title, description)) continue;
        const keywords = categoryKeywords[category];
        if (keywords.some(keyword => matchKeyword(lowerTitle, keyword))) {
            titleMatches.push(category);
        }
    }

    if (titleMatches.length === 1) return titleMatches[0];
    if (titleMatches.length > 1) {
        if (titleMatches.includes("internacional") && !titleMatches.includes("esportes")) return "internacional";
        return "geral";
    }

    const descMatches: NewsCategory[] = [];
    for (const category of priorityOrder) {
        if (category === "esportes") {
            if (isGazeta || isBlockedForCategory("esportes", title, description)) continue;
            if (matchesSportsKeyword(lowerDesc, fullText)) {
                descMatches.push(category);
            }
            continue;
        }

        if (isBlockedForCategory(category, title, description)) continue;
        const keywords = categoryKeywords[category];
        if (keywords.some(keyword => matchKeyword(lowerDesc, keyword))) {
            descMatches.push(category);
        }
    }

    if (descMatches.length === 1) return descMatches[0];

    return "geral";
}

/**
 * Computes the corrected category for an existing non-manual article.
 * Dedicated niche feeds keep their category unless a hard safety blacklist applies.
 */
export function resolveCorrectCategory(article: {
    title: string;
    description?: string | null;
    source?: string | null;
    category: NewsCategory;
    isManual?: boolean | null;
}): NewsCategory {
    if (article.isManual) return article.category;
    const source = article.source || "";
    if (article.category === "regiao-metropolitana" || article.category === "cidade") {
        return article.category;
    }
    if (article.category === "esportes" && !isBlockedForCategory("esportes", article.title, article.description || "")) {
        return "esportes";
    }
    if (DEDICATED_FEED_SOURCES.has(source)) {
        if (isBlockedForCategory(article.category, article.title, article.description || "", true)) {
            return "geral";
        }
        return article.category;
    }
    return detectCategory(article.title, article.description || "", source, undefined);
}
