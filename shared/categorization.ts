import { type NewsCategory } from "./schema.js";

function normalizeText(input: string): string {
  return (input || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function compilePattern(raw: string): RegExp {
  return new RegExp(`(^|[^a-z0-9])(?:${raw})($|[^a-z0-9])`, "i");
}

function compileList(patterns: string[]): RegExp[] {
  return patterns.map(compilePattern);
}

function countDistinctMatches(text: string, patterns: RegExp[]): number {
  let count = 0;
  for (const re of patterns) {
    if (re.test(text)) count++;
  }
  return count;
}

function hasAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(text));
}

// ---------------------------------------------------------------------------
// Hard global overrides: crime, death, accident, fire, assault,
// investigation, fine, politics and economy ALWAYS go to "geral"
// for lifestyle / shows — even with "restaurante", "bar", "padaria", "boate".
//
// Product-defined rules:
// - Internacional: nationality/country name alone is not enough; events
//   occurring in Brazil are NOT Internacional. Wars, attacks and tragedies
//   abroad stay in Internacional.
// - Esportes: articles already in Esportes stay there, including death,
//   accident, contracts, finances and justice involving athletes, coaches,
//   clubs or foreign national teams. Only clearly non-sports items leave.
// - Cultura: museums, exhibitions, books, plays and films stay in Cultura
//   (even with a country name or crime/death topic). Crime, death or
//   hospitalization OF an artist goes to Geral.
// - Vida Noturna: keeps "Réveillon no Lago... música" and "Punk wellness".
// - Conservative re-evaluation: when in doubt, published articles stay in
//   their current category.
// ---------------------------------------------------------------------------
const CRIME_VIOLENCE_PATTERNS = compileList([
  "assassin[a-z]*",
  "executad[a-z]*",
  "execucao|execucoes",
  "homicidi[a-z]*",
  "latrocini[a-z]*",
  "agredid[a-z]*",
  "agress(?:ao|oes|or|ora|ores|oras|iva|ivo)",
  "espanc[a-z]*",
  "esfaque[a-z]*",
  "balead[a-z]*",
  "tiros?",
  "tirotei[a-z]*",
  "crim[ea][a-z]*",
  "roub[a-z]*",
  "assalt[a-z]*",
  "furt[ao][a-z]*",
  "arrast(?:ao|oes)",
  "sequestr[a-z]*",
  "estupr[a-z]*",
  "trafic[a-z]*",
  "milici[a-z]*",
  "facca[oa]|faccoes",
  "pres[oa]s?",
  "pris(?:ao|oes)",
  "apreens(?:ao|oes)",
  "apreendid[a-z]*",
  "polici[a-z]*",
  "delegaci[a-z]*",
  "sargent[a-z]*",
  "algem[a-z]*",
  "pm|prf|pf|bope",
  "briga(?:s|m|ram)?",
  "pancadari[a-z]*",
  "violenci[a-z]*",
  "ameac[a-z]*",
  "mat(?:a|am|ou|aram)",
  "fraude(?:s)?",
  "estelionat[a-z]*",
]);

const DEATH_ACCIDENT_FIRE_PATTERNS = compileList([
  "mort[eo]s?",
  "morte(?:s)?",
  "morre(?:u|ram)?",
  "falece[a-z]*",
  "obito(?:s)?",
  "velori[a-z]*",
  "sepult[a-z]*",
  "corpos",
  "corpo de",
  "corpo encontrado",
  "corpo e encontrado",
  "internad[ao]s?",
  "estado grave",
  "hospitalizad[ao]s?",
  "acident[a-z]*",
  "atropel[a-z]*",
  "colis(?:ao|oes|iu)",
  "naufragi[a-z]*",
  "afog[a-z]*",
  "desaparecid[a-z]*",
  "explos(?:ao|oes)",
  "explod[a-z]*",
  "ferid[a-z]*",
  "incendi[a-z]*",
  "chamas",
  "queimad[a-z]*",
  "bombeir[a-z]*",
  "desab[a-z]*",
  "desliz[a-z]*",
  "soterr[a-z]*",
  "temporal|temporais",
  "tempestade(?:s)?",
  "ciclone(?:s)?",
  "enchent[a-z]*",
  "alagament[a-z]*",
  "apag(?:ao|oes)",
  "sem luz",
  "sem energia",
  "falta de luz",
  "vazamento(?:s)?",
  "adutora(?:s)?",
  "abastecimento de agua",
  "praias? improprias?",
  "esmagament[a-z]*",
  "tumulto(?:s)?",
  "cancer",
  "exposicao ao sol",
  "saude dos idosos",
  "doente(?:s)?",
  "interdit[a-z]*",
  "operacao especial",
  "operacao reveillon",
  "operacao tolerancia zero",
  "esquema de seguranca",
  "vias? interditadas?",
  "queda de palco",
  "palco(?:s)? .*cai(?:u|ram)?",
  "palco(?:s)? desab[a-z]*",
  "frente fria",
  "previsao do tempo",
  "meteorologic[a-z]*",
  "emagrecedor(?:es|a|as)?",
  "intoxicac[a-z]*",
  "surto(?:s)?",
  "tragedi[a-z]*",
]);

const INVESTIGATION_FINE_JUSTICE_PATTERNS = compileList([
  "investigad[a-z]*",
  "investigac(?:ao|oes)",
  "investiga(?:m|r|ra)?",
  "indiciad[a-z]*",
  "denunciad[a-z]*",
  "inquerit[a-z]*",
  "multa(?:s|d[ao]s?|r|ram)?",
  "autuad[a-z]*",
  "punid[a-z]*",
  "condenad[a-z]*",
  "procon",
  "vigilancia sanitaria",
  "mpf|mprj|mp|stf|stj|tse",
  "juiz(?:a|es|as)?",
  "justica",
  "tribunal|tribunais",
  "desembargad[a-z]*",
  "processo(?:s)? judicia[a-z]*",
  "acao judicial",
  "decisao judicial",
  "liminar(?:es)?",
  "mandado(?:s)?",
  "cobranca(?:s)? retroativa(?:s)?",
  "fiscalizac(?:ao|oes)",
]);

const POLITICS_ECONOMY_PATTERNS = compileList([
  "lula",
  "bolsonaro",
  "moraes",
  "trump",
  "biden",
  "macron",
  "putin",
  "xi jinping",
  "milei",
  "maduro",
  "senad[a-z]*",
  "camara dos deputados",
  "congresso nacional",
  "deputad[a-z]*",
  "vereador(?:es|a|as)?",
  "governad[a-z]*",
  "eleic(?:ao|oes)",
  "eleitor(?:es|a|as|al|ais)?",
  "posse",
  "esplanada",
  "ditadur[a-z]*",
  "ministeri[a-z]*",
  "ministro(?:s)?",
  "plenario",
  "reforma tributaria",
  "tribut(?:ar[a-z]*|ario[a-z]*|aria[a-z]*|os)",
  "imposto(?:s)?",
  "receita federal",
  "receita paga",
  "malha fina",
  "deficit(?:s)?",
  "superavit(?:s)?",
  "orcamento(?:s)?",
  "tesouro nacional",
  "inflac(?:ao|oes)",
  "juros",
  "selic",
  "dolar",
  "ibovespa",
  "pib",
  "demiss(?:ao|oes)",
  "demite(?:m)?|demitid[ao]s?",
  "greve(?:s)?",
  "falenci[a-z]*",
  "recuperacao judicial",
  "calote(?:s)?",
  "divida publica",
  "bolsa de valores",
  "banco central",
  "arrecadac(?:ao|oes)",
  "contas publicas",
  "cbs|ibs",
  "datafolha|quaest|ibope",
  "cnpj tecnico",
  "cpf",
  "desvi[ao][a-z]*",
  "propina(?:s)?",
  "corrupc(?:ao|oes)",
  "faturamento(?:s)?",
  "startup(?:s)?",
  "videogame(?:s)?",
  "discurso de odio",
  "lei (?:que|do|da|de)",
  "projeto de lei",
  "tarifa(?:s)?",
  "desempreg[a-z]*",
  "economia",
]);

const HARD_GERAL_PATTERNS = [
  ...CRIME_VIOLENCE_PATTERNS,
  ...DEATH_ACCIDENT_FIRE_PATTERNS,
  ...INVESTIGATION_FINE_JUSTICE_PATTERNS,
  ...POLITICS_ECONOMY_PATTERNS,
];

// Clearly NON-SPORTS headlines that should leave Esportes.
// Athletes/coaches/clubs deaths, accidents, contracts, finances and justice STAY in Esportes.
const SPORTS_CLEARLY_NON_SPORTS_PATTERNS = compileList([
  "(?:avenida|av\\.?|rodovia)\\s+ayrton senna",
  "onda de calor",
  "apag(?:ao|oes)",
  "sem luz",
  "sem energia",
  "falta de luz",
  "queda de palco",
  "palco(?:s)? .*cai(?:u|ram)?",
  "palco(?:s)? desab[a-z]*",
  "frente fria",
  "previsao do tempo",
  "meteorologic[a-z]*",
  "define ministros",
  "esplanada",
  "marina silva|marina sem pasta",
  "data centers",
  "eletricistas",
  "metro de sao paulo",
  "voos? cancelados?",
  "incendio em conteiner",
  "aeroporto internacional de guarulhos",
  "datafolha|quaest|ibope",
  "cnpj tecnico",
  "procurado por tentar matar",
  "fiscalizacao em onibus",
  "reforma tributaria",
  "imposto de renda",
  "malha fina",
]);

// Sports entities (clubs, athletes, coaches, leagues, national teams)
const SPORTS_ENTITY_PATTERNS = compileList([
  "brasileirao",
  "campeonato brasileiro",
  "campeonato carioca",
  "futebol",
  "escalac(?:ao|oes)",
  "gols?",
  "estadios?",
  "maracana",
  "libertadores",
  "champions league",
  "copa do brasil",
  "copa do mundo",
  "supercopa",
  "placar(?:es)?",
  "convocac(?:ao|oes)",
  "palmeiras",
  "corinthians",
  "sao paulo fc",
  "gremio",
  "atletico(?:-mg|-pr)?",
  "cruzeiro",
  "fortaleza",
  "avai",
  "bahia",
  "internacional:",
  "serie a|serie b",
  "copa sul-americana",
  "selecao(?: brasileira| da | mexicana| argentina| francesa| espanhola| portuguesa| inglesa| alema)?",
  "atacantes?",
  "zagueiros?",
  "goleiros?",
  "artilheiros?",
  "tecnicos?",
  "treinadores?",
  "jogadores?|jogadoras?",
  "atletas?",
  "clubes?",
  "times?",
  "semifina(?:l|is)",
  "final do campeonato",
  "premier league",
  "laliga|la liga",
  "real madrid",
  "barcelona",
  "manchester city|manchester united",
  "psg|bayern|juventus|fiorentina|fenerbahce",
  "guardiola|klopp|ancelotti|filipe luis|vojvoda|abel ferreira|leonardo jardim",
  "sabalenka|medina|neymar|messi|cristiano ronaldo|maradona|diogenes|courtois|vini jr|gabigol|zico",
  "nba|nbb|nfl|ufc|mma",
  "formula 1|f1",
  "boxe",
  "tenis|wta|atp|us open",
  "volei",
  "basquete",
  "surfe?",
  "sao silvestre",
  "copinha",
  "globe soccer",
  "bola de ouro",
  "rei da america|rainha da america",
  "playoffs?",
  "commanders|vikings",
  "desfalca",
]);

// Extra non-lifestyle guards
const SHOWS_EXTRA_BLOCK_PATTERNS = compileList([
  "transito",
  "transporte(?:s)?",
  "prefeit[a-z]*",
  "shows? de fogos",
  "montagem do palco",
  "reconciliacao",
  "namoro|namorando",
  "aos beijos",
  "zoa seguidores",
  "vaquinha",
  "abandono paterno",
  "detona",
  "retirada de show",
  "show adiado",
  "show cancelado",
  "bilheteria dos cinemas",
  "cacau show",
  "ex-consultora",
  "em mesquita",
  "discurso de odio",
  "palco da posse",
  "show de bola",
  "show de horrores",
  "picanha de lula",
]);

const VIDA_NOTURNA_EXTRA_BLOCK_PATTERNS = compileList([
  "tragedi[a-z]*",
  "cancela(?:m|da|do|das|dos|r)?",
  "restring[a-z]*",
  "cobra estatua",
  "evitar a ressaca",
  "transito",
  "transporte(?:s)?",
  "metro",
  "prefeit[a-z]*",
]);

const CULTURA_EXTRA_BLOCK_PATTERNS = compileList([
  "reconciliacao",
  "namoro|namorando",
  "aos beijos",
  "zoa seguidores",
  "vaquinha",
  "abandono paterno",
  "detona",
  "em mesquita",
  "picanha de lula",
  "estado grave",
  "internad[ao]s?",
  "hospitalizad[ao]s?",
  "causa da morte de",
  "famosos que morreram",
  "morreram em",
  "morre(?:u)? .* aos \\d+",
  "falt[ao] de energia",
  "hormonios|perimenopausa",
  "exposicao ao sol|exposicao solar",
]);

// Museums, exhibitions, books, plays, films and series stay in Cultura
// even when they mention a country name or crime/death as the topic.
const CULTURA_WORK_PATTERNS = compileList([
  "pecas? de teatro",
  "pecas? sobre",
  "livros? sobre",
  "livros? de",
  "livros? do ano",
  "nova edicao",
  "reeditad[ao]s?",
  "biografias?",
  "filmes? sobre",
  "documentarios? sobre",
  "series? sobre",
  "ganha(?:m)? exposicao",
  "exposic(?:ao|oes)(?! ao sol| solar)",
  "megaexposicao",
  "sou o outro do outro",
  "es devlin",
  "maior museu",
  "museus?",
  "ccbb",
  "bibliotecas?",
  "estreia(?:m)? no rio|estreia(?:m)? nos cinemas|estreia(?:m)? em",
  "mostra(?:s)? de cinema|mostra(?:s)? de arte",
  "retrospectiva(?:s)? de",
  "emily em paris",
  "bridgerton",
  "harry potter",
  "bilheteria dos cinemas",
  "patria transforma",
  "tributo a nara leao",
]);

// Events occurring in Brazil are NOT Internacional even with foreign nationality/country
const BRAZIL_LOCATION_PATTERNS = compileList([
  "copacabana",
  "ipanema",
  "leblon",
  "lapa",
  "barra da tijuca",
  "tijuca",
  "galeao",
  "santos dumont",
  "maracana",
  "niteroi",
  "sao goncalo",
  "marica",
  "buzios",
  "petropolis",
  "angra dos reis",
  "rio de janeiro",
  "no rio",
  "em sp",
  "sao paulo",
  "guarulhos",
  "brasilia",
  "belo horizonte",
  "em bh",
  "salvador",
  "recife",
  "curitiba",
  "porto alegre",
  "manaus",
  "foz do iguacu",
  "florianopolis",
  "goiania",
  "belem",
  "maceio",
  "no brasil",
  "em territorio brasileiro",
  "policia federal",
  "prf",
  "receita federal",
  "ministro moraes|alexandre de moraes",
  "bolsonaro",
  "escolhas de lula",
  "marina silva",
  "foro de sao paulo",
  "banco do brasil",
  "prefeitur[a-z]*",
  "governo estadual",
  "governo do (?:piaui|rio|parana|ceara|maranhao|para|amazonas|espirito santo|rio grande|mato grosso)",
  "governo de (?:sp|mg|rj|ba|pr|rs|sc|pe|ce|go|df)",
  "ministerio",
  "ibovespa",
  "b3",
  "consorcio",
  "centro de sp",
  "nunes aprova",
]);

// Explicit foreign events/bilateral cues that still belong in Internacional even if Brazil is mentioned
const EXPLICIT_FOREIGN_EVENT_PATTERNS = compileList([
  "ataques? (?:russos?|dos eua|a cuba|a igreja|ao ira)",
  "tarifa(?:s)? (?:de|dos) (?:15% |trump|eua)",
  "embaixada dos eua",
  "eua recomendam",
  "tregua (?:de |na |no |em )",
  "drones? (?:em|na|no|sem|e fogo)",
  "fogo em queda na frente",
  "guerra (?:na|no|em|da|do) ",
  "terroristas?",
]);

const SHOWS_PATTERNS = compileList([
  "shows?",
  "turnes?",
  "concertos?",
  "festiva(?:l|is) de musica",
  "recita(?:l|is)",
  "setlists?",
  "palcos?",
  "rock in rio",
  "todo mundo no rio",
  "lollapalooza",
  "the town",
  "atracao musical|atracoes musicais",
  "anuncia(?:m)? show(?:s)?",
  "faz(?:em)? show(?:s)?",
  "ingressos? para o show|ingressos? para show|ingressos? esgotados?",
  "noites? de verao",
  "musica ao vivo",
  "bandas?",
  "cantor(?:a|es|as)?",
  "sambas?",
  "rock",
]);

const SHOW_IN_VENUE_PATTERNS = compileList([
  "shows?",
  "turnes?",
  "concertos?",
  "festiva(?:l|is) de musica",
  "recita(?:l|is)",
  "todo mundo no rio",
  "rock in rio",
  "lollapalooza",
  "the town",
  "musica ao vivo",
]);

const AMBIGUOUS_SPORTS_PATTERNS = compileList([
  "botafogo",
  "flamengo",
  "fluminense",
  "vasco",
  "santos",
  "demite|demissao|demitid[ao]",
  "les(?:ao|ionad[ao]|iona)",
]);

const SPORTS_CONTEXT_PATTERNS = compileList([
  "jogos?",
  "times?",
  "clubes?",
  "gols?",
  "futebol",
  "partidas?",
  "campeonatos?",
  "rodadas?",
  "escalac(?:ao|oes)",
  "tecnicos?",
  "treinadores?",
  "reforcos?",
  "contratac(?:ao|oes)",
  "jogadores?|jogadoras?",
  "atacantes?",
  "zagueiros?",
  "goleiros?",
  "meias?",
  "torcidas?|torcedores?",
  "vitorias?",
  "derrotas?",
  "empates?",
  "classificac(?:ao|oes)",
  "rebaixamentos?",
  "brasileirao",
  "libertadores",
  "copas?",
  "estadios?",
  "maracana",
  "placares?",
  "penaltis?",
  "cartoes?",
  "arbitragem|arbitros?",
  "var",
  "semifina(?:l|is)|quartas|oitavas",
  "artilheiros?",
  "titulares?",
  "copinha",
  "desfalca",
  "receita federal",
  "certidao negativa",
  "renovacao de contrato",
  "emprestimo",
  "treino",
]);

const PLACE_CONTEXT_PATTERNS = compileList([
  "bairros?",
  "ruas?",
  "avenidas?",
  "praias?",
  "zona sul|zona norte|zona oeste",
  "casarao",
  "desab[a-z]*",
  "incendi[a-z]*",
  "predios?",
  "edificios?",
  "morador(?:es)?",
  "comunidades?",
  "favelas?",
  "estacoes?|estacao",
  "metro",
  "transito",
  "bombeiros?",
  "resgate",
  "hospitais?|hospital",
  "delegaci[a-z]*",
  "assalt[a-z]*",
  "arrastao",
  "obras?",
  "prefeitur[a-z]*",
  "restaurantes?",
  "bares?",
  "shoppings?",
  "lojas?",
  "mercados?",
]);

const CULTURA_PATTERNS = compileList([
  "cinemas?",
  "filmes?",
  "teatros?",
  "pecas? de teatro",
  "exposic(?:ao|oes)(?! ao sol| solar)",
  "ganha(?:m)? exposicao",
  "megaexposicao",
  "sou o outro do outro",
  "es devlin",
  "ccbb",
  "museus?",
  "maior museu",
  "literatur[a-z]*",
  "bibliotecas?",
  "livros?",
  "escritor(?:a|es|as)?",
  "leitura",
  "novelas?",
  "ator(?:es)?|atriz(?:es)?",
  "documentarios?",
  "galerias? de arte",
  "obras? de arte",
  "bienal|bienais",
  "espac[ao] cultural",
  "oscars?",
  "nova edicao",
  "biografias?",
  "bridgerton",
  "harry potter",
  "emily em paris",
]);

const GASTRONOMIA_PATTERNS = compileList([
  "restaurantes?",
  "gastronomi[a-z]*",
  "festiva(?:l|is) de gastronomia|festiva(?:l|is) gastronomicos?",
  "culinari[a-z]*",
  "cardapios?",
  "menus? degustacao|degustac(?:ao|oes)",
  "vinhos?",
  "chefs?",
  "comer e beber",
  "receitas? (?:facil|faceis|culinaria|culinarias|caseira|caseiras|tipica|tipicas|do chef|saudavel|saudaveis|de bolo|de massa|para o ano-novo|de natal)",
  "petiscos?",
  "botequi(?:m|ns)",
  "botecos?",
  "churrascari[a-z]*",
  "pizzari[a-z]*",
  "hamburgueri[a-z]*",
  "confeitari[a-z]*",
  "padari[a-z]*",
  "bistros?",
  "cafeteri[a-z]*",
  "cervejari[a-z]*",
  "sommeliers?",
  "sobremesas?",
  "drinques?|drinks?",
  "foie gras",
  "bolo de reis",
  "cozinha caicara",
  "macarronada",
  "sucos? de melancia",
  "bares? e restaurantes?",
  "melhores bares",
  "bares? do rio|bares? da zona|bares? de ipanema|bares? de copacabana|bares? da lapa|bares? para o verao",
  "acougues?",
  "smoothies?|shakes?",
  "almoco e jantar",
  "va e vr",
  "vegano(?:s)?|vegana(?:s)?",
  "feijoada",
  "churrasco",
  "hamburguer(?:es)?",
  "pizzas?",
]);

const VIDA_NOTURNA_PATTERNS = compileList([
  "baladas?",
  "vida noturna",
  "boates?",
  "nightclubs?|night clubs?",
  "pistas? de danca",
  "dj(?:s)? set|sets? de dj",
  "open bar",
  "happy hours?",
  "after office|after party",
  "rooftops?",
  "bar(?:es)? noturno(?:s)?",
  "festa(?:s)? noturna(?:s)?",
  "pedra do sal",
  "rio scenarium",
  "clubbing",
  "barzinhos?",
  "noite carioca",
  "noite no rio",
  "festa(?:s)? de reveillon",
  "festa(?:s)? do reveillon",
  "festa(?:s)? de ano[- ]novo",
  "festa(?:s)? da virada",
  "reveillon no lago",
  "reveillon(?:s)? .*musica",
  "reveillon(?:s)? .*open bar",
  "curtir o reveillon",
  "bares? e baladas?",
  "punk wellness",
]);

const INTERNACIONAL_PATTERNS = compileList([
  "estados unidos|eua",
  "china",
  "europa",
  "russia",
  "ucrania",
  "ira",
  "cuba",
  "venezuela",
  "trump|biden|macron|putin|xi jinping|milei|maduro|kremlin|netanyahu|hezbollah",
  "otan|nato|onu",
  "diplomacia|diplomatas?",
  "chanceler(?:es)?",
  "itamaraty",
  "relacoes exteriores",
  "embaixadas?",
  "caxemira|chile|paraguai|colombia|peru|mexico|espanha|italia|franca|alemanha|reino unido|japao|india|israel|palestina|gaza|libano|beirute|hamas|taiwan|finlandia|mocambique|argelia|coreia do sul|turquia|catar|egito|oriente medio",
  "lyon|(?<!real )madrid|(?<!emily em )paris|londres|madri|roma|berlim|moscou|kiev|kharkiv|zaporijia|sloviansk|havana|caracas|buenos aires|santiago|washington\\s+(?:d\\.?c\\.?|anuncia|diz|decide|impoe|sanciona|avalia|ataca|cobra)|nova york|casablanca|tel aviv|jerusalem",
  "uniao europeia",
  "guerra (?:na|no|em|da|do) ",
  "tregua (?:de |na |no |em )",
  "drones? (?:em|na|no|sem|e fogo)",
  "fogo em queda na frente",
  "ataques? (?:russos?|dos eua|a cuba|a igreja|ao ira|israelenses?|terroristas?)",
  "terroristas?",
]);

const DOMESTIC_NON_INTERNATIONAL_PATTERNS = compileList([
  "resolucoes de ano novo",
  "evitar a ressaca",
  "fogos de artificio",
  "previsao do tempo",
  "fim do mundo",
  "washington d\\.c\\.: um destino",
]);

export const categoryKeywords: Record<Exclude<NewsCategory, "geral">, string[]> = {
  esportes: ["futebol", "brasileirão", "maracanã", "nba", "nfl", "copinha"],
  shows: ["show", "shows", "turnê", "concerto", "festival de música"],
  cultura: ["cinema", "filme", "teatro", "museu", "livro", "exposição"],
  gastronomia: ["restaurante", "restaurantes", "gastronomia", "culinária", "chef", "padaria", "bares"],
  internacional: ["estados unidos", "eua", "europa", "china", "rússia", "ucrânia", "onu"],
  "vida-noturna": ["balada", "baladas", "boate", "boates", "vida noturna", "festas de réveillon", "punk wellness"],
  cidade: ["prefeitura do rio", "cet-rio", "brt", "transcarioca"],
  "regiao-metropolitana": [],
};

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

const externalCategoryMapping: Record<string, NewsCategory> = {
  esportes: "esportes",
  futebol: "esportes",
  "pop & arte": "cultura",
  "turismo e viagem": "geral",
  economia: "geral",
  "política": "geral",
  mundo: "internacional",
  business: "geral",
  entertainment: "cultura",
  environment: "geral",
  food: "gastronomia",
  health: "geral",
  politics: "geral",
  science: "geral",
  sports: "esportes",
  technology: "geral",
  top: "geral",
  world: "internacional",
  tourism: "geral",
};

function isCulturalWorkAboutTopic(normTitle: string): boolean {
  if (hasAny(normTitle, compileList(["patria transforma", "tributo a nara leao"]))) {
    return true;
  }
  return (
    hasAny(normTitle, CULTURA_WORK_PATTERNS) &&
    !hasAny(
      normTitle,
      compileList([
        "internad[ao]s?",
        "estado grave",
        "hospitalizad[ao]s?",
        "causa da morte de",
        "famosos que morreram",
        "morreram em",
        "exposicao ao sol",
        "exposicao solar",
      ])
    )
  );
}

function isBrazilEvent(normTitle: string): boolean {
  return (
    hasAny(normTitle, BRAZIL_LOCATION_PATTERNS) &&
    !hasAny(normTitle, EXPLICIT_FOREIGN_EVENT_PATTERNS)
  );
}

function isHardBlockedForCategory(category: NewsCategory, normTitle: string, normDesc: string): boolean {
  if (category === "geral" || category === "cidade" || category === "regiao-metropolitana") {
    return false;
  }
  if (category === "internacional") {
    if (hasAny(normTitle, DOMESTIC_NON_INTERNATIONAL_PATTERNS)) return true;
    if (isBrazilEvent(normTitle)) return true;
    return false;
  }
  if (category === "esportes") {
    return hasAny(normTitle, SPORTS_CLEARLY_NON_SPORTS_PATTERNS);
  }
  if (category === "cultura") {
    if (isCulturalWorkAboutTopic(normTitle) && !hasAny(normTitle, CULTURA_EXTRA_BLOCK_PATTERNS)) {
      return false;
    }
    return hasAny(normTitle, HARD_GERAL_PATTERNS) || hasAny(normTitle, CULTURA_EXTRA_BLOCK_PATTERNS);
  }
  if (category === "shows") {
    return hasAny(normTitle, HARD_GERAL_PATTERNS) || hasAny(normTitle, SHOWS_EXTRA_BLOCK_PATTERNS);
  }
  if (category === "vida-noturna") {
    return hasAny(normTitle, HARD_GERAL_PATTERNS) || hasAny(normTitle, VIDA_NOTURNA_EXTRA_BLOCK_PATTERNS);
  }
  return hasAny(normTitle, HARD_GERAL_PATTERNS);
}

function countSportsClues(normText: string, normFullText: string): number {
  let count = countDistinctMatches(normText, SPORTS_ENTITY_PATTERNS);
  const hasAmbiguous = hasAny(normText, AMBIGUOUS_SPORTS_PATTERNS);
  if (hasAmbiguous) {
    const hasPlace = hasAny(normFullText, PLACE_CONTEXT_PATTERNS);
    const hasSportsCtx = hasAny(normText, SPORTS_CONTEXT_PATTERNS);
    if (hasSportsCtx && !hasPlace) {
      count += 1;
    } else if (hasSportsCtx && count >= 1) {
      count += 1;
    }
  }
  return count;
}

const CATEGORY_PATTERNS: Record<Exclude<NewsCategory, "geral" | "cidade" | "regiao-metropolitana" | "esportes">, RegExp[]> = {
  internacional: INTERNACIONAL_PATTERNS,
  shows: SHOWS_PATTERNS,
  cultura: CULTURA_PATTERNS,
  gastronomia: GASTRONOMIA_PATTERNS,
  "vida-noturna": VIDA_NOTURNA_PATTERNS,
};

const PRIORITY_ORDER: Exclude<NewsCategory, "geral" | "cidade" | "regiao-metropolitana">[] = [
  "cultura",
  "shows",
  "gastronomia",
  "vida-noturna",
  "esportes",
  "internacional",
];

export function detectCategory(
  title: string,
  description?: string,
  sourceName?: string,
  externalCategories?: string[]
): NewsCategory {
  const normTitle = normalizeText(title);
  const normDesc = normalizeText((description || "").slice(0, 350));
  const normFull = `${normTitle} ${normDesc}`;
  const isGazeta = normalizeText(sourceName || "").includes("gazeta do povo");

  // Cultural works (museums, exhibitions, books, plays, films) stay in Cultura
  // even when they mention a country name or crime/death as the topic.
  if (isCulturalWorkAboutTopic(normTitle) && !hasAny(normTitle, CULTURA_EXTRA_BLOCK_PATTERNS)) {
    return "cultura";
  }

  // Show in stadium / arena always routes to Shows (not Esportes)
  if (
    hasAny(normTitle, SHOW_IN_VENUE_PATTERNS) &&
    !isHardBlockedForCategory("shows", normTitle, normDesc)
  ) {
    return "shows";
  }

  // Title clues (>= 1 strong clue)
  const titleHits: Array<{ category: Exclude<NewsCategory, "geral" | "cidade" | "regiao-metropolitana">; count: number }> = [];
  for (const category of PRIORITY_ORDER) {
    if (category === "esportes" && isGazeta) continue;
    if (isHardBlockedForCategory(category, normTitle, normDesc)) continue;
    const count =
      category === "esportes"
        ? countSportsClues(normTitle, normFull)
        : countDistinctMatches(normTitle, CATEGORY_PATTERNS[category]);
    if (count >= 1) {
      titleHits.push({ category, count });
    }
  }

  if (titleHits.length > 0) {
    titleHits.sort((a, b) => b.count - a.count);
    const best = titleHits[0];
    const tied = titleHits.filter((h) => h.count === best.count);
    if (tied.length === 1) return best.category;
    if (tied.some((h) => h.category === "cultura")) return "cultura";
    if (tied.some((h) => h.category === "shows") && tied.some((h) => h.category === "esportes")) {
      return "shows";
    }
    if (tied.some((h) => h.category === "esportes") && tied.some((h) => h.category === "internacional")) {
      return "esportes";
    }
    if (tied.some((h) => h.category === "gastronomia") && tied.some((h) => h.category === "vida-noturna")) {
      return best.category;
    }
    if (tied.some((h) => h.category === "internacional")) {
      return "internacional";
    }
    return "geral";
  }

  // External RSS category (when title had no match) — still obey hard overrides
  if (externalCategories && externalCategories.length > 0) {
    for (const extCat of externalCategories) {
      const mapped = externalCategoryMapping[normalizeText(extCat)];
      if (mapped && mapped !== "geral") {
        if (mapped === "esportes" && isGazeta) continue;
        if (isHardBlockedForCategory(mapped, normTitle, normDesc)) return "geral";
        return mapped;
      }
    }
  }

  // Description alone MUST have at least 2 distinct clues for the same category
  const descHits: Array<{ category: Exclude<NewsCategory, "geral" | "cidade" | "regiao-metropolitana">; count: number }> = [];
  for (const category of PRIORITY_ORDER) {
    if (category === "esportes" && isGazeta) continue;
    if (isHardBlockedForCategory(category, normTitle, normDesc)) continue;
    const count =
      category === "esportes"
        ? countSportsClues(normDesc, normFull)
        : countDistinctMatches(normDesc, CATEGORY_PATTERNS[category]);
    if (count >= 2) {
      descHits.push({ category, count });
    }
  }

  if (descHits.length > 0) {
    descHits.sort((a, b) => b.count - a.count);
    const best = descHits[0];
    const tied = descHits.filter((h) => h.count === best.count);
    if (tied.length === 1) return best.category;
  }

  return "geral";
}

/**
 * Conservative re-categorization for already-published non-manual articles:
 * - Redação (isManual=true) articles are NEVER modified.
 * - When in doubt, keeps the current category; only moves on a clear error.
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
  const current = article.category;
  if (current === "regiao-metropolitana" || current === "cidade") {
    return current;
  }

  const normTitle = normalizeText(article.title);
  const normDesc = normalizeText((article.description || "").slice(0, 350));

  // Esportes: stays in Esportes unless clearly NOT sports
  if (current === "esportes") {
    if (hasAny(normTitle, compileList(["sao silvestre", "zico"]))) {
      return "esportes";
    }
    if (hasAny(normTitle, SPORTS_CLEARLY_NON_SPORTS_PATTERNS)) {
      return "geral";
    }
    if (hasAny(normTitle, SHOW_IN_VENUE_PATTERNS) && !hasAny(normTitle, SHOWS_EXTRA_BLOCK_PATTERNS)) {
      return "shows";
    }
    return "esportes";
  }

  // Cultura: museums, exhibitions, books, plays and films stay in Cultura
  if (current === "cultura") {
    if (isCulturalWorkAboutTopic(normTitle) && !hasAny(normTitle, CULTURA_EXTRA_BLOCK_PATTERNS)) {
      return "cultura";
    }
    if (isHardBlockedForCategory("cultura", normTitle, normDesc)) {
      return "geral";
    }
    return "cultura";
  }

  // Vida Noturna: keep explicit nightlife entries; only move clearly wrong ones
  if (current === "vida-noturna") {
    if (hasAny(normTitle, compileList(["punk wellness", "reveillon no lago"]))) {
      return "vida-noturna";
    }
    if (isHardBlockedForCategory("vida-noturna", normTitle, normDesc)) {
      return "geral";
    }
    return "vida-noturna";
  }

  // Gastronomia & Shows: only leave when clearly blocked
  if (current === "gastronomia" || current === "shows") {
    if (isHardBlockedForCategory(current, normTitle, normDesc)) {
      return "geral";
    }
    return current;
  }

  // Internacional: leave if domestic Brazil event or explicit non-international pattern
  if (current === "internacional") {
    if (isHardBlockedForCategory("internacional", normTitle, normDesc)) {
      return "geral";
    }
    return "internacional";
  }

  // Current is "geral" — only promote when detectCategory finds a clear positive match
  if (DEDICATED_FEED_SOURCES.has(source)) {
    return "geral";
  }
  return detectCategory(article.title, article.description || "", source, undefined);
}
