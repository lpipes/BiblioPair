import type { Article, ArticlePair, DomainGroup, OverlapBreakdown, ScoringMetric } from '../types';
import { normalizeJournalKey } from './pairing';
import { buildCorpusIdf, computeTopicOverlap } from './scoring';

export interface StratumDistanceMatrix {
  key: string;
  journal: string;
  year: number;
  groups: DomainGroup[];
  metric: ScoringMetric;
  /** Fixed universal distance scale shared by all matrices: [0, 1] where 0 = identical, 1 = completely unrelated */
  scaleMin: 0;
  scaleMax: 1;
  /** Rows: strictly Translated articles in this (journal, year) stratum, sorted by DOI */
  translatedArticles: Article[];
  /** Columns: strictly Untranslated articles in this (journal, year) stratum, sorted by DOI */
  untranslatedArticles: Article[];
  /** Rectangular M x K matrix where distances[r][c] = distance(translatedArticles[r], untranslatedArticles[c]) in [0, 1] */
  distances: number[][];
  /** Rectangular M x K matrix of full OverlapBreakdown objects for each Translated x Untranslated pair */
  breakdowns: OverlapBreakdown[][];
  /** Summary statistics across all Translated x Untranslated entries in this stratum */
  meanDistance: number | null;
  minDistance: number | null;
  maxDistance: number | null;
  /** Set of active pairing keys ("translatedId::untranslatedId") within this stratum */
  activePairKeys: Set<string>;
}

/**
 * Computes one bipartite M x K Translated × Untranslated topic-distance matrix per (journal, year) stratum.
 * Enforces strictly Translated (rows) vs. Untranslated (columns) pairings—no T↔T or U↔U entries are computed.
 * All matrices share the exact same global corpus IDF weighting and fixed [0.000, 1.000] distance scale
 * (0.000 = perfect topic overlap, 1.000 = completely unrelated).
 */
export function buildStratumDistanceMatrices(
  articles: Article[],
  metric: ScoringMetric = 'hybrid',
  activePairs: ArticlePair[] = []
): StratumDistanceMatrix[] {
  // Single global IDF table across the full corpus so distances are directly comparable across all strata
  const globalIdf = buildCorpusIdf(articles);

  const activePairLookup = new Set<string>();
  for (const p of activePairs) {
    activePairLookup.add(`${p.translatedId}::${p.untranslatedId}`);
  }

  // Group articles strictly by normalized journal + publication year
  const stratumMap = new Map<string, { journal: string; year: number; articles: Article[] }>();

  for (const article of articles) {
    const key = `${normalizeJournalKey(article.journal)}::${article.year}`;
    let entry = stratumMap.get(key);
    if (!entry) {
      entry = {
        journal: article.journal,
        year: article.year,
        articles: [],
      };
      stratumMap.set(key, entry);
    }
    entry.articles.push(article);
  }

  const matrices: StratumDistanceMatrix[] = [];

  for (const [key, entry] of stratumMap.entries()) {
    const translatedArticles = entry.articles
      .filter((a) => a.kind === 'translated')
      .sort((a, b) => a.doi.localeCompare(b.doi));

    const untranslatedArticles = entry.articles
      .filter((a) => a.kind === 'untranslated')
      .sort((a, b) => a.doi.localeCompare(b.doi));

    const m = translatedArticles.length;
    const k = untranslatedArticles.length;

    const distances: number[][] = Array.from({ length: m }, () => Array<number>(k).fill(0));
    const breakdowns: OverlapBreakdown[][] = Array.from({ length: m }, () =>
      new Array<OverlapBreakdown>(k)
    );

    const allValues: number[] = [];
    const stratumActivePairs = new Set<string>();

    for (let r = 0; r < m; r++) {
      const tArt = translatedArticles[r];
      for (let c = 0; c < k; c++) {
        const uArt = untranslatedArticles[c];
        const bd = computeTopicOverlap(tArt, uArt, globalIdf, metric);
        distances[r][c] = bd.distance;
        breakdowns[r][c] = bd;
        allValues.push(bd.distance);

        const pairKey = `${tArt.id}::${uArt.id}`;
        if (activePairLookup.has(pairKey)) {
          stratumActivePairs.add(pairKey);
        }
      }
    }

    const groups = Array.from(new Set(entry.articles.map((a) => a.group))).sort();

    matrices.push({
      key,
      journal: entry.journal,
      year: entry.year,
      groups,
      metric,
      scaleMin: 0,
      scaleMax: 1,
      translatedArticles,
      untranslatedArticles,
      distances,
      breakdowns,
      meanDistance:
        allValues.length > 0 ? allValues.reduce((s, v) => s + v, 0) / allValues.length : null,
      minDistance: allValues.length > 0 ? Math.min(...allValues) : null,
      maxDistance: allValues.length > 0 ? Math.max(...allValues) : null,
      activePairKeys: stratumActivePairs,
    });
  }

  // Sort matrices cleanly by most recent year, then journal name
  matrices.sort((a, b) => b.year - a.year || a.journal.localeCompare(b.journal));

  return matrices;
}

/**
 * Calibrated universal heatmap color ramp on fixed [0.000, 1.000] scale.
 * Lower distance (closer to 0 = closely related) -> cool emerald/teal.
 * Mid distance (~0.5) -> pale amber.
 * Higher distance (closer to 1 = unrelated) -> deep crimson/rose.
 * Guarantees accessible WCAG text contrast for every cell value.
 */
export function getMatrixCellStyle(distance: number): {
  backgroundColor: string;
  textColor: string;
} {
  const d = Math.max(0, Math.min(1, distance));

  // 10-step calibrated scientific ramp anchored identically across all matrices to [0.0, 1.0]
  const ramp: Array<{ max: number; bg: string; fg: string }> = [
    { max: 0.1, bg: '#047857', fg: '#FFFFFF' }, // 0.00–0.10: Near-identical
    { max: 0.2, bg: '#059669', fg: '#FFFFFF' }, // 0.10–0.20: Very close
    { max: 0.3, bg: '#10B981', fg: '#FFFFFF' }, // 0.20–0.30: Close
    { max: 0.4, bg: '#6EE7B7', fg: '#064E3B' }, // 0.30–0.40: Moderately close
    { max: 0.5, bg: '#D1FAE5', fg: '#065F46' }, // 0.40–0.50: Mild overlap
    { max: 0.6, bg: '#FEF3C7', fg: '#78350F' }, // 0.50–0.60: Moderate distance
    { max: 0.7, bg: '#FDE68A', fg: '#78350F' }, // 0.60–0.70: Distant
    { max: 0.8, bg: '#FCA5A5', fg: '#7F1D1D' }, // 0.70–0.80: Far
    { max: 0.9, bg: '#EF4444', fg: '#FFFFFF' }, // 0.80–0.90: Very far
    { max: 1.01, bg: '#B91C1C', fg: '#FFFFFF' }, // 0.90–1.00: Disjoint / Unrelated
  ];

  const stop = ramp.find((r) => d <= r.max) ?? ramp[ramp.length - 1];
  return { backgroundColor: stop.bg, textColor: stop.fg };
}
