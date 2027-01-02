import assert from "node:assert/strict";
import sharp from "sharp";
import {
  areDedupeCandidates,
  computeDHashFromBuffer,
  confirmSameFactBatchWithAI,
  confirmSameFactWithAI,
  DEDUPE_BATCH_SIZE,
  hammingDistanceHex,
  isSamePhotoHash,
  isStandardDefaultImage,
  parseBatchVerdictJson,
  pickCanonicalArticle,
  separateSamePhotoCards,
  shouldHoldForDedupe,
  titleSimilarity,
} from "./news-dedupe.js";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

const HASH_A = "a".repeat(64);
const HASH_A_NEAR = "a".repeat(63) + "b"; // 1 bit difference
const HASH_B = "5".repeat(64); // very different

async function main() {
  await test("dHash 16x16 produces 64-char hex (256 bits) and matches identical/near-identical images", async () => {
    const img1 = await sharp({
      create: { width: 200, height: 120, channels: 3, background: { r: 30, g: 90, b: 180 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 90, height: 120, channels: 3, background: { r: 220, g: 200, b: 80 } },
          }).png().toBuffer(),
          left: 0,
          top: 0,
        },
      ])
      .jpeg({ quality: 95 })
      .toBuffer();

    const img2 = await sharp(img1).resize(100, 60).jpeg({ quality: 65 }).toBuffer(); // re-encoded smaller copy
    const h1 = await computeDHashFromBuffer(img1);
    const h2 = await computeDHashFromBuffer(img2);
    assert.ok(h1 && h1.length === 64);
    assert.ok(h2 && h2.length === 64);
    assert.ok(hammingDistanceHex(h1, h2) <= 10);
    assert.equal(isSamePhotoHash(h1, h2), true);
    assert.equal(isSamePhotoHash(HASH_A, HASH_A_NEAR), true);
    assert.equal(isSamePhotoHash(HASH_A, HASH_B), false);
  });

  await test("standard/default images (COR-Rio, logos, og-default) never count as duplicate proof", () => {
    assert.equal(isStandardDefaultImage("https://olacarioca.com.br/og-default.png"), true);
    assert.equal(isStandardDefaultImage("https://cor-rio.prefeitura.rio/logo.png"), true);
    assert.equal(isStandardDefaultImage("https://agenciabrasil.ebc.com.br/assets-ebc/img/ebc.png"), true);
    assert.equal(isStandardDefaultImage("https://media.gazetadopovo.com.br/2026/12/brent-petroleo.jpg"), false);
  });

  await test("oil pair (Gazeta do Povo 31/12): flagged as candidate, AI confirms same fact, only one shown", async () => {
    const a = {
      id: "oil-1",
      title: "Ameaça de nova ofensiva contra o Irã faz petróleo disparar e fechar 2026 com Brent a US$ 90,33",
      description: "Cotação disparou diante de tensão geopolítica no Oriente Médio.",
      source: "Gazeta do Povo",
      publishedAt: "2026-12-31T14:00:00Z",
      imageUrl: "https://media.gazetadopovo.com.br/file-a.jpg",
      imageHash: HASH_A,
      isManual: false,
    };
    const b = {
      id: "oil-2",
      title: "Brent fecha o ano em alta de 7,13%, a US$ 90,33, com temor de nova escalada entre EUA e Irã",
      description: "Petróleo subiu 7,13% com receio de ofensiva contra o Irã.",
      source: "Gazeta do Povo",
      publishedAt: "2026-12-31T14:15:00Z",
      imageUrl: "https://media.gazetadopovo.com.br/file-b.jpg",
      imageHash: HASH_A_NEAR,
      isManual: false,
    };
    const cand = areDedupeCandidates(a, b);
    assert.equal(cand.candidate, true);
    assert.equal(cand.samePhoto, true);
    const verdict = await confirmSameFactWithAI(a, b, {
      customCaller: async () => '{"sameFact":true,"reason":"Mesmo fechamento do Brent a US$ 90,33 por temor de escalada com o Irã."}',
    });
    assert.ok(verdict && verdict.sameFact === true);
    const { canonical, duplicate } = pickCanonicalArticle(a, b);
    assert.equal(canonical.id, "oil-1");
    assert.equal(duplicate.id, "oil-2");
  });

  await test("California bishops pair: flagged as candidate, AI confirms same fact, only one shown", async () => {
    const a = {
      id: "bispos-1",
      title: "Bispos da Califórnia retiram obrigatoriedade da missa dominical diante de tempestades",
      description: "Decisão vale para dioceses afetadas.",
      source: "Gazeta do Povo",
      publishedAt: "2026-12-31T10:00:00Z",
      imageUrl: "https://example.com/bispos-a.jpg",
      imageHash: null,
      isManual: false,
    };
    const b = {
      id: "bispos-2",
      title: "Bispos da Califórnia dispensam fiéis da missa de domingo por causa do mau tempo",
      description: "Fiéis ficam dispensados da obrigação.",
      source: "CNN Brasil",
      publishedAt: "2026-12-31T10:30:00Z",
      imageUrl: "https://example.com/bispos-b.jpg",
      imageHash: null,
      isManual: false,
    };
    const cand = areDedupeCandidates(a, b);
    assert.equal(cand.candidate, true);
    const verdict = await confirmSameFactWithAI(a, b, {
      customCaller: async () => '{"sameFact":true,"reason":"Mesma dispensa da missa dominical pelos bispos da Califórnia."}',
    });
    assert.ok(verdict && verdict.sameFact === true);
    const { canonical, duplicate } = pickCanonicalArticle(a, b);
    assert.equal(canonical.id, "bispos-1");
    assert.equal(duplicate.id, "bispos-2");
  });

  await test("Cruzeiro pair with same photo: BOTH stay live, placed on SEPARATE pages", async () => {
    const a = {
      id: "cruzeiro-1",
      title: "Retrospectiva Cruzeiro 2026: altos e baixos da temporada celeste",
      source: "GloboEsporte",
      publishedAt: "2026-12-31T12:00:00Z",
      imageUrl: "https://example.com/cruzeiro-1.jpg",
      imageHash: HASH_A,
    };
    const b = {
      id: "cruzeiro-2",
      title: "Torcida do Cruzeiro elege clássico mais marcante do ano",
      source: "GloboEsporte",
      publishedAt: "2026-12-31T11:00:00Z",
      imageUrl: "https://example.com/cruzeiro-2.jpg",
      imageHash: HASH_A_NEAR,
    };
    const filler1 = { id: "f1", title: "Notícia 1", source: "X", publishedAt: "2026-12-31T11:50:00Z", imageUrl: "https://example.com/f1.jpg", imageHash: HASH_B };
    const filler2 = { id: "f2", title: "Notícia 2", source: "X", publishedAt: "2026-12-31T11:40:00Z", imageUrl: "https://example.com/f2.jpg", imageHash: "c".repeat(64) };
    const verdict = await confirmSameFactWithAI(a, b, {
      customCaller: async () => '{"sameFact":false,"reason":"Assuntos distintos sobre o mesmo clube."}',
    });
    assert.ok(verdict && verdict.sameFact === false);

    const separated = separateSamePhotoCards([a, b, filler1, filler2], 2);
    assert.equal(separated.length, 4); // both kept!
    const page1 = separated.slice(0, 2).map((x) => x.id);
    const page2 = separated.slice(2, 4).map((x) => x.id);
    assert.ok(page1.includes("cruzeiro-1") && !page1.includes("cruzeiro-2"));
    assert.ok(page2.includes("cruzeiro-2"));
  });

  await test("same news across different sources: Redação NEVER hidden by external site", () => {
    const ext = { id: "rss-1", publishedAt: "2026-12-31T08:00:00Z", isManual: false };
    const redacao = { id: "orig-1", publishedAt: "2026-12-31T10:00:00Z", isManual: true };
    const { canonical, duplicate } = pickCanonicalArticle(ext, redacao);
    assert.equal(canonical.id, "orig-1");
    assert.equal(duplicate.id, "rss-1");
  });

  await test("AI offline / failure: fail-open, returns null so NOTHING is hidden", async () => {
    const a = { id: "x1", title: "Fato A", source: "S1", publishedAt: "2026-12-31T10:00:00Z" };
    const b = { id: "x2", title: "Fato B", source: "S2", publishedAt: "2026-12-31T10:05:00Z" };
    const verdict = await confirmSameFactWithAI(a, b, {
      customCaller: async () => null,
    });
    assert.equal(verdict, null);
  });

  await test("hold-before-publish: suspicious article is held, non-suspicious publishes immediately", () => {
    const existing = [{
      id: "ext-1",
      title: "Niterói convoca 55 professores temporários para contratação",
      source: "O São Gonçalo",
      publishedAt: "2026-12-31T15:00:00Z",
      imageUrl: "https://example.com/prof-1.jpg",
      imageHash: HASH_A,
      isManual: false,
    }];
    const suspicious = {
      id: "ext-2",
      title: "Niterói convoca novos professores temporários",
      source: "Enfoco",
      publishedAt: "2026-12-31T15:30:00Z",
      imageUrl: "https://example.com/prof-2.jpg",
      imageHash: HASH_A_NEAR,
      isManual: false,
    };
    const unrelated = {
      id: "ext-3",
      title: "Maracanã recebe show de verão em janeiro",
      source: "Veja Rio",
      publishedAt: "2026-12-31T15:40:00Z",
      imageUrl: "https://example.com/show.jpg",
      imageHash: HASH_B,
      isManual: false,
    };
    assert.equal(shouldHoldForDedupe(suspicious, existing), true);
    assert.equal(shouldHoldForDedupe(unrelated, existing), false);
  });

  await test("COR-Rio standard art series (SITE_rio2027-1/2/3.png) never share the same page", () => {
    const c1 = { id: "c1", imageUrl: "https://cor.rio/wp-content/uploads/2026/12/SITE_rio2027-1.png", imageHash: null };
    const c2 = { id: "c2", imageUrl: "https://cor.rio/wp-content/uploads/2026/12/SITE_rio2027-2.png", imageHash: null };
    const c3 = { id: "c3", imageUrl: "https://cor.rio/wp-content/uploads/2026/12/SITE_rio2027-3.png", imageHash: null };
    const f1 = { id: "f1", imageUrl: "https://example.com/other1.jpg", imageHash: HASH_B };
    const f2 = { id: "f2", imageUrl: "https://example.com/other2.jpg", imageHash: "c".repeat(64) };
    const separated = separateSamePhotoCards([c1, c2, c3, f1, f2], 2);
    const page1 = separated.slice(0, 2).map((x) => x.id);
    const page2 = separated.slice(2, 4).map((x) => x.id);
    assert.equal(page1.filter((id) => id.startsWith("c")).length, 1);
    assert.equal(page2.filter((id) => id.startsWith("c")).length, 1);
    assert.equal(separated.length, 5);
  });

  await test("batch dedupe sends up to 5 pairs in one call and handles partial JSON cleanly", async () => {
    assert.equal(DEDUPE_BATCH_SIZE, 5);
    const parsed = parseBatchVerdictJson(
      '```json\n{"results":[{"i":1,"sameFact":true,"reason":"mesmo fato"},{"i":2,"sameFact":false,"reason":"fato novo"},{"i":4,"sameFact":"sim","reason":"mesma decisao"},{"i":99,"sameFact":true,"reason":"fora"}]}\n```',
      5
    );
    assert.equal(parsed.size, 3);
    assert.equal(parsed.get(1)?.sameFact, true);
    assert.equal(parsed.get(2)?.sameFact, false);
    assert.equal(parsed.get(3), undefined); // missing pair stays fail-open
    assert.equal(parsed.get(4)?.sameFact, true);

    const calledProviders: string[] = [];
    const batchPairs = [1, 2, 3, 4, 5].map((n) => ({
      a: { id: `a${n}`, title: `Título A${n}`, source: "S1", publishedAt: "2027-01-02T10:00:00Z" },
      b: { id: `b${n}`, title: `Título B${n}`, source: "S2", publishedAt: "2027-01-02T10:10:00Z" },
    }));
    const res = await confirmSameFactBatchWithAI(batchPairs, {
      customCaller: async (provider, pairs) => {
        calledProviders.push(provider);
        assert.equal(pairs.length, 5);
        return JSON.stringify({
          results: pairs.map((_, idx) => ({ i: idx + 1, sameFact: idx % 2 === 0, reason: "teste" })),
        });
      },
    });
    assert.deepEqual(calledProviders, ["groq"]); // stops at first provider that answers!
    assert.equal(res.size, 5);
    assert.equal(res.get(1)?.sameFact, true);
    assert.equal(res.get(2)?.sameFact, false);
    assert.equal(res.get(1)?.provider, "Groq");
  });

  console.log(`\nALL ${passed} NEWS DEDUPE TESTS PASSED.`);
}

main();
