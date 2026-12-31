import test from "node:test";
import assert from "node:assert/strict";
import { detectCategory, resolveCorrectCategory } from "./categorization.js";

test("tabela oficial enviada pelo usuário", () => {
  const table: Array<[string, string]> = [
    ["Trégua de Ano-Novo começa com 420 violações denunciadas, 407 drones e fogo em queda na frente", "internacional"],
    ["Igreja católica em Lyon é incendiada por dois homens encapuzados", "internacional"],
    ["Atacante do Vasco sofre acidente e desfalca time", "esportes"],
    ["Flamengo demite Filipe Luís após derrota", "esportes"],
    ["Peça de teatro sobre crime famoso estreia no Rio", "cultura"],
    ["Livro sobre a morte de Getúlio ganha nova edição", "cultura"],
    ["Morto há 50 anos, escritor ganha exposição no CCBB", "cultura"],
    ["Ator é internado em estado grave no Rio", "geral"],
    ["Os melhores bares do Rio para o verão", "gastronomia"],
    ["Calor extremo: suco de melancia e gengibre ajuda a hidratar o corpo", "gastronomia"],
    ["Homem é executado dentro de restaurante na Barra", "geral"],
    ["Explosão em padaria deixa feridos na Zona Norte", "geral"],
    ["Mulher é agredida em boate da Lapa", "geral"],
    ["Ivete Sangalo faz show no Maracanã em janeiro", "shows"],
    ["5 festas de Réveillon para curtir no Rio", "vida-noturna"],
  ];

  for (const [title, expected] of table) {
    assert.equal(detectCategory(title, "", "Metrópoles"), expected, `Falhou em: ${title}`);
  }
});

test("novos casos obrigatórios de Esportes", () => {
  const sportsTitles = [
    "Guardiola manda recado e brinca com Klopp",
    "Sabalenka confirma presença no WTA 500 de Brisbane",
    "Goleiro Diógenes, do Santos, morre em acidente de lancha",
    "Retrospectiva 2026: Espanha bicampeã do mundo",
    "Leonardo Jardim encaminha acerto com a seleção da Argélia",
    "Vasco obtém Certidão Negativa na Receita Federal",
    "Atacante do Vasco sofre acidente e desfalca time",
    "Flamengo demite Filipe Luís após derrota",
  ];

  for (const title of sportsTitles) {
    assert.equal(
      resolveCorrectCategory({ title, source: "Metrópoles", category: "esportes" }),
      "esportes",
      `Deveria permanecer em esportes: ${title}`
    );
  }
  assert.equal(
    resolveCorrectCategory({
      title: "Homem morre atropelado na Avenida Ayrton Senna",
      source: "Metrópoles",
      category: "esportes",
    }),
    "geral"
  );
});

test("Internacional bloqueia fatos ocorridos no Brasil", () => {
  assert.equal(
    detectCategory("Turista argentina é assaltada em Copacabana", "", "Jornal O Dia"),
    "geral"
  );
  assert.equal(
    detectCategory("Chinesa é presa com drogas no Galeão", "", "Metrópoles"),
    "geral"
  );
  assert.equal(
    resolveCorrectCategory({
      title: "Turista argentina é assaltada em Copacabana",
      source: "CNN Brasil",
      category: "internacional",
    }),
    "geral"
  );
});

test("Cultura preserva museu, exposição, livro e filme mesmo com país", () => {
  assert.equal(
    resolveCorrectCategory({
      title: "A história de 1,5 bilhão de pessoas: como é o maior museu do mundo, que a Índia quer inaugurar em 2027",
      source: "BBC Brasil",
      category: "cultura",
    }),
    "cultura"
  );
  assert.equal(
    resolveCorrectCategory({
      title: "Sou o Outro do Outro, de Es Devlin, supera 61 mil visitantes em menos de um mês de estreia; visite, é de graça!",
      source: "Metrópoles",
      category: "cultura",
    }),
    "cultura"
  );
});

test("Vida Noturna preserva Réveillon no Lago e Punk wellness", () => {
  assert.equal(
    resolveCorrectCategory({
      title: "Réveillon no Lago celebra a chegada de 2027 com sofisticação e muita música",
      source: "Metrópoles",
      category: "vida-noturna",
    }),
    "vida-noturna"
  );
  assert.equal(
    resolveCorrectCategory({
      title: "Punk wellness: tendência une autocuidado, diversão e rebeldia",
      source: "Metrópoles",
      category: "vida-noturna",
    }),
    "vida-noturna"
  );
});

test("uma única palavra no resumo não define categoria", () => {
  assert.equal(
    detectCategory(
      "Novas regras entram em vigor em janeiro",
      "A medida impacta quem frequenta um restaurante no Centro.",
      "CNN Brasil"
    ),
    "geral"
  );
  assert.equal(
    detectCategory(
      "Guia prático para economizar no verão",
      "Quem vai a um show pode planejar os gastos antes.",
      "Metrópoles"
    ),
    "geral"
  );
  assert.equal(
    detectCategory(
      "Veja as novidades da semana na cidade",
      "Um novo restaurante abriu com cardápio de degustação e vinhos naturais.",
      "Veja Rio"
    ),
    "gastronomia"
  );
});

test("crime, morte, acidente, incêndio, agressão, investigação, multa, política e economia vão para geral nos casos reais", () => {
  const cases: string[] = [
    "Sargento da PM é assassinado a tiros após discussão em bar de Alagoas",
    "Dono de padaria é investigado por fraude em licitação",
    "Incêndio atinge boate na Lapa e mobiliza bombeiros",
    "Restaurante é alvo de multa do Procon por irregularidades",
    "Receita paga lote da malha fina do Imposto de Renda nesta quarta",
    "Contas públicas registram déficit de R$ 9,1 bilhões em novembro, aponta Tesouro",
    "Temporal provoca destruição em Foz do Iguaçu (PR) e cancela Réveillon",
    "Porto Belo cancela festa de Réveillon após tragédia em casa de repouso",
    "Cidades do Paraná restringem fogos com barulho para as festas de Ano-Novo",
    "Show de Natal muda trânsito e transporte em Copacabana; veja o esquema",
    "Prefeito visita montagem do palco principal do Réveillon 2027",
    "Causa da morte de Frankie Valli, do grupo The Four Seasons, é revelada",
    "Lula convida Luciana Santos para assumir Ministério do Empreendedorismo",
    "25 mortes em Santos: por que o calor não aparece no atestado de óbito?",
    "Governo inclui condenação do STF na demissão de Eduardo Bolsonaro da PF",
    "\"Boca de Mina de Hoffmann\": o que indica a lesão em coronel achado morto",
    "Quem é Washington Bandeira, que deve assumir governo do Piauí após Lula escolher Rafael Fonteles para a Educação",
    "Nunes aprova R$ 1,4 bilhão a consórcio que irá operar bonde no Centro de SP",
    "Exposição ao sol exige cuidados para evitar complicações; veja dicas",
    "Veja momento em que palco da festa de Réveillon cai em Porto Alegre, no RS; festa foi cancelada",
  ];
  for (const title of cases) {
    assert.equal(detectCategory(title, "", "Metrópoles"), "geral", `Falhou em: ${title}`);
  }
});

test("exceções confirmadas: tributo Nara Leão, Pátria, Zico e São Silvestre", () => {
  assert.equal(
    resolveCorrectCategory({
      title: "TV Brasil transmite tributo a Nara Leão neste domingo, no Recordar TV",
      source: "Agência Brasil - Cultura",
      category: "cultura",
    }),
    "cultura"
  );
  assert.equal(
    resolveCorrectCategory({
      title: "Pátria transforma as feridas do terrorismo em um drama sobre famílias divididas",
      source: "Gazeta do Povo - Cultura",
      category: "cultura",
    }),
    "cultura"
  );
  assert.equal(
    resolveCorrectCategory({
      title: "Zico explica polêmica com show da Xuxa no Maracanã e volta a criticar consórcio: \"Insensibilidade\"",
      source: "GloboEsporte",
      category: "esportes",
    }),
    "esportes"
  );
  assert.equal(
    resolveCorrectCategory({
      title: "São Silvestre: onda de calor faz corredores pedirem antecipação da largada",
      source: "Metrópoles",
      category: "esportes",
    }),
    "esportes"
  );
});

test("exceção: Banco do Brasil patrocina festival de gastronomia é gastronomia", () => {
  assert.equal(
    detectCategory("Banco do Brasil patrocina festival de gastronomia", "", "CNN Brasil"),
    "gastronomia"
  );
});

test("regra conservadora: na dúvida, mantém categoria atual", () => {
  assert.equal(
    resolveCorrectCategory({
      title: "Novidade curiosa movimenta a cidade neste fim de semana",
      source: "Veja Rio",
      category: "cultura",
    }),
    "cultura"
  );
  assert.equal(
    resolveCorrectCategory({
      title: "Sargento da PM é assassinado em bar no Centro",
      description: "Caso investigado pela polícia",
      source: "Olá Carioca",
      category: "gastronomia",
      isManual: true,
    }),
    "gastronomia"
  );
});
