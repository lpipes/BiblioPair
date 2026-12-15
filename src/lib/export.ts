import type { Article, ArticlePair } from '../types';
import type { StratumDistanceMatrix } from './matrix';

function csvEscape(value: string | number | boolean | undefined): string {
  const str = value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildPairingsCsv(pairs: ArticlePair[], articles: Article[]): string {
  const articleMap = new Map(articles.map((a) => [a.id, a]));
  const headers = [
    'group',
    'journal',
    'year',
    'translated_doi',
    'translated_title',
    'translated_original_language',
    'untranslated_doi',
    'untranslated_title',
    'pair_rank',
    'pairing_mode',
    'overlap_distance_active',
    'hybrid_distance',
    'lexical_tfidf_distance',
    'concept_distance',
    'jsd_distance',
    'jaccard_distance',
    'shared_topic_terms',
  ];

  const rows = pairs.map((p) => {
    const t = articleMap.get(p.translatedId);
    const u = articleMap.get(p.untranslatedId);
    return [
      p.group,
      p.journal,
      p.year,
      t?.doi ?? '',
      t?.title ?? '',
      t?.originalLanguage ?? '',
      u?.doi ?? '',
      u?.title ?? '',
      p.rank,
      p.isManual ? 'manual' : 'auto',
      p.breakdown.distance.toFixed(4),
      p.breakdown.hybridDistance.toFixed(4),
      p.breakdown.lexicalDistance.toFixed(4),
      p.breakdown.conceptDistance.toFixed(4),
      p.breakdown.jsdDistance.toFixed(4),
      p.breakdown.jaccardDistance.toFixed(4),
      p.breakdown.sharedTerms.join('; '),
    ]
      .map(csvEscape)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Exports a single (journal, year) stratum as a rectangular M x K Translated (rows) x Untranslated (columns)
 * distance matrix CSV on the fixed [0.0000, 1.0000] scale.
 */
export function buildSingleMatrixCsv(matrix: StratumDistanceMatrix): string {
  const colHeaders = matrix.untranslatedArticles.map((u) => `${u.doi} [U]`);
  const header = ['translated_doi \\ untranslated_doi', ...colHeaders].map(csvEscape).join(',');
  const rows = matrix.translatedArticles.map((t, r) =>
    [`${t.doi} [T]`, ...matrix.distances[r].map((d) => d.toFixed(4))]
      .map(csvEscape)
      .join(',')
  );
  return [header, ...rows].join('\n');
}

/**
 * Exports all (journal, year) Translated x Untranslated pairwise distance matrices in tidy long-form CSV
 * on the shared [0, 1] scale (strictly T x U pairs only; zero T x T or U x U pairs).
 */
export function buildAllMatricesLongCsv(matrices: StratumDistanceMatrix[]): string {
  const headers = [
    'journal',
    'year',
    'metric',
    'distance_scale_min',
    'distance_scale_max',
    'translated_doi',
    'translated_group',
    'untranslated_doi',
    'untranslated_group',
    'is_active_pairing',
    'distance',
    'hybrid_distance',
    'lexical_distance',
    'concept_distance',
    'jsd_distance',
    'jaccard_distance',
  ];

  const rows: string[] = [];
  for (const m of matrices) {
    for (let r = 0; r < m.translatedArticles.length; r++) {
      const t = m.translatedArticles[r];
      for (let c = 0; c < m.untranslatedArticles.length; c++) {
        const u = m.untranslatedArticles[c];
        const bd = m.breakdowns[r][c];
        const isActive = m.activePairKeys.has(`${t.id}::${u.id}`);
        rows.push(
          [
            m.journal,
            m.year,
            m.metric,
            m.scaleMin.toFixed(1),
            m.scaleMax.toFixed(1),
            t.doi,
            t.group,
            u.doi,
            u.group,
            isActive,
            bd.distance.toFixed(4),
            bd.hybridDistance.toFixed(4),
            bd.lexicalDistance.toFixed(4),
            bd.conceptDistance.toFixed(4),
            bd.jsdDistance.toFixed(4),
            bd.jaccardDistance.toFixed(4),
          ]
            .map(csvEscape)
            .join(',')
        );
      }
    }
  }

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Exports all (journal, year) Translated x Untranslated matrices as a structured JSON bundle on the unified [0, 1] scale.
 */
export function buildAllMatricesJson(matrices: StratumDistanceMatrix[]): string {
  const payload = {
    pairingPolicy: 'translated_x_untranslated_only',
    scale: { min: 0, max: 1, interpretation: '0.000 = perfect topic overlap, 1.000 = no topic overlap' },
    metric: matrices[0]?.metric ?? 'hybrid',
    stratumCount: matrices.length,
    matrices: matrices.map((m) => ({
      journal: m.journal,
      year: m.year,
      groups: m.groups,
      translatedRows: m.translatedArticles.map((a) => ({
        doi: a.doi,
        group: a.group,
        title: a.title,
      })),
      untranslatedColumns: m.untranslatedArticles.map((a) => ({
        doi: a.doi,
        group: a.group,
        title: a.title,
      })),
      matrix: m.distances.map((row) => row.map((d) => Number(d.toFixed(4)))),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildTemplateCsv(): string {
  return [
    'doi,group,type,journal,year,original_language,title,abstract,topics',
    '10.1111/cobi.14012,Biodiversity,translated,Conservation Biology,2023,Spanish,"Riparian corridor restoration for Neotropical amphibians","Forest fragmentation threatens Neotropical amphibian diversity along agricultural watersheds. We evaluated riparian buffer restoration across 34 Andean streams and found higher species richness and occupancy in wider native corridors.","Amphibian conservation; Riparian corridors; Habitat fragmentation"',
    '10.1111/cobi.14088,Biodiversity,untranslated,Conservation Biology,2023,,"Buffer width effects on amphibian richness in agricultural streams","Agricultural expansion fragments stream habitats and reduces amphibian diversity. Monitoring 42 watershed corridors showed that native riparian buffers significantly increase amphibian species richness and breeding occupancy.","Amphibian conservation; Riparian corridors; Watershed ecology"',
  ].join('\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
