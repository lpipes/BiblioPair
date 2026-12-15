import test from 'node:test';
import assert from 'node:assert/strict';
import type { Article } from '../types';
import { SEED_ARTICLES } from '../data/seedData';
import { generatePairings } from './pairing';
import { buildStratumDistanceMatrices } from './matrix';
import { buildAllMatricesLongCsv, buildSingleMatrixCsv } from './export';

test('builds one bipartite Translated x Untranslated matrix per (journal, year) stratum on unified [0, 1] scale', () => {
  const pairingResult = generatePairings(SEED_ARTICLES, { metric: 'hybrid' });
  const matrices = buildStratumDistanceMatrices(SEED_ARTICLES, 'hybrid', pairingResult.pairs);

  // Seed data has 6 distinct (journal, year) strata, each with 2 Translated rows x 2 Untranslated columns
  assert.equal(matrices.length, 6);

  for (const m of matrices) {
    assert.equal(m.scaleMin, 0);
    assert.equal(m.scaleMax, 1);
    assert.equal(m.translatedArticles.length, 2);
    assert.equal(m.untranslatedArticles.length, 2);
    assert.equal(m.distances.length, 2);

    for (let r = 0; r < m.translatedArticles.length; r++) {
      assert.equal(m.translatedArticles[r].kind, 'translated');
      assert.equal(m.translatedArticles[r].journal, m.journal);
      assert.equal(m.translatedArticles[r].year, m.year);
      assert.equal(m.distances[r].length, 2);

      for (let c = 0; c < m.untranslatedArticles.length; c++) {
        assert.equal(m.untranslatedArticles[c].kind, 'untranslated');
        assert.equal(m.untranslatedArticles[c].journal, m.journal);
        assert.equal(m.untranslatedArticles[c].year, m.year);
        const d = m.distances[r][c];
        assert.ok(d >= 0 && d <= 1, `Distance out of [0, 1] scale: ${d}`);
      }
    }
  }
});

test('never allows identical Translated x Translated articles to enter the matrix or become the top pairing', () => {
  const t1: Article = {
    id: 't1',
    doi: '10.1111/cobi.9001',
    title: 'Identical Andean frog study',
    abstract: 'Native riparian corridors preserve frog species richness in Andean mountain watersheds.',
    journal: 'Conservation Biology',
    year: 2025,
    group: 'Biodiversity',
    kind: 'translated',
    topics: [{ name: 'Amphibian conservation', score: 0.95 }],
    source: 'manual',
  };
  const t2: Article = {
    ...t1,
    id: 't2',
    doi: '10.1111/cobi.9002',
    // Identical text & topics -> would have distance 0.000 if T x T were allowed
  };
  const u1: Article = {
    id: 'u1',
    doi: '10.1111/cobi.9003',
    title: 'Stream corridors and frog biodiversity',
    abstract: 'Watershed forest buffers sustain amphibian biodiversity across montane streams.',
    journal: 'Conservation Biology',
    year: 2025,
    group: 'Biodiversity',
    kind: 'untranslated',
    topics: [{ name: 'Amphibian conservation', score: 0.9 }],
    source: 'manual',
  };

  const pairingResult = generatePairings([t1, t2, u1], {
    metric: 'hybrid',
    manualLinks: [{ translatedId: 't1', untranslatedId: 't2' }], // Attempt invalid T-to-T link
  });

  // Must strictly reject T-to-T pairing; both T1 and T2 pair with U1
  assert.equal(pairingResult.pairs.length, 2);
  assert.equal(pairingResult.pairs.every((p) => p.untranslatedId === 'u1'), true);

  const matrices = buildStratumDistanceMatrices([t1, t2, u1], 'hybrid', pairingResult.pairs);
  assert.equal(matrices.length, 1);
  // 2 Translated rows x 1 Untranslated column -> zero T x T cells!
  assert.equal(matrices[0].translatedArticles.length, 2);
  assert.equal(matrices[0].untranslatedArticles.length, 1);
  assert.equal(matrices[0].distances.length, 2);
  assert.equal(matrices[0].distances[0].length, 1);
  assert.ok(matrices[0].distances[0][0] > 0, 'Distance should be T1 vs U1, never 0.000 T1 vs T2');
});

test('exports rectangular T x U matrix CSV and long-form T x U CSV cleanly', () => {
  const pairingResult = generatePairings(SEED_ARTICLES, { metric: 'hybrid' });
  const matrices = buildStratumDistanceMatrices(SEED_ARTICLES, 'hybrid', pairingResult.pairs);

  const singleCsv = buildSingleMatrixCsv(matrices[0]);
  const singleLines = singleCsv.split('\n');
  // 1 header row + 2 Translated rows
  assert.equal(singleLines.length, 3);
  assert.ok(singleLines[0].includes('[U]'));
  assert.ok(!singleLines[0].includes('[T]'));
  assert.ok(singleLines[1].includes('[T]'));

  const longCsv = buildAllMatricesLongCsv(matrices);
  const longLines = longCsv.split('\n');
  // 1 header + 6 strata * (2 Translated * 2 Untranslated = 4 pairs each) = 25 rows
  assert.equal(longLines.length, 1 + 6 * 4);
  assert.ok(longLines[0].includes('translated_doi,translated_group,untranslated_doi'));
});
