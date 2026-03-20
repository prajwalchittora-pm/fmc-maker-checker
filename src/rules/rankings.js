'use strict';

const CURRENT_YEAR = new Date().getFullYear();
const PREMIUM_KEYWORDS = ['IIT', 'IIM', 'NIT', 'AIIMS'];
const VALID_NAAC_GRADES = ['A++', 'A+', 'A', 'B++', 'B+', 'B', 'C', 'D', 'F'];

function runRankings(fields) {
  const results = [];
  const nirfRanks = fields.nirfRanks || [];
  const naacGrade = fields.naacGrade;
  const collegeName = fields.collegeName || '';
  const isPremium = PREMIUM_KEYWORDS.some(kw => collegeName.toUpperCase().includes(kw));

  // --- NIRF rank plausibility ---
  for (const entry of nirfRanks) {
    const rank = entry.rank;
    const category = entry.category || 'Unknown';

    if (rank == null) {
      results.push({
        field: `NIRF Rank (${category})`,
        value: null,
        status: 'fail',
        severity: 'critical',
        message: `NIRF ${category} rank could not be parsed.`,
      });
    } else if (rank < 1 || rank > 1000) {
      results.push({
        field: `NIRF Rank (${category})`,
        value: rank,
        status: 'fail',
        severity: 'critical',
        message: `NIRF ${category} rank of ${rank} is invalid (must be between 1 and 1000).`,
      });
    } else if (isPremium && category === 'Overall' && rank > 500) {
      results.push({
        field: `NIRF Rank (${category})`,
        value: rank,
        status: 'warn',
        severity: 'critical',
        message: `NIRF Overall rank of #${rank} is unexpectedly low for a premium institution.`,
      });
    } else {
      results.push({
        field: `NIRF Rank (${category})`,
        value: `#${rank}${entry.year ? ` (${entry.year})` : ''}`,
        status: 'pass',
        severity: 'critical',
        message: 'Looks good.',
      });
    }
  }

  // --- NIRF intra-page consistency ---
  const byCategory = {};
  for (const entry of nirfRanks) {
    if (!entry.category) continue;
    if (!byCategory[entry.category]) byCategory[entry.category] = [];
    byCategory[entry.category].push(entry.rank);
  }

  for (const [category, ranks] of Object.entries(byCategory)) {
    const unique = [...new Set(ranks.filter(r => r != null))];
    if (unique.length > 1) {
      results.push({
        field: `NIRF Rank Consistency (${category})`,
        value: unique.map(r => `#${r}`).join(' vs '),
        status: 'fail',
        severity: 'critical',
        message: `NIRF ${category} rank shown as ${unique.map(r => `#${r}`).join(' and ')} on the same page — inconsistent.`,
      });
    } else if (unique.length === 1) {
      results.push({
        field: `NIRF Rank Consistency (${category})`,
        value: `#${unique[0]}`,
        status: 'pass',
        severity: 'critical',
        message: `NIRF ${category} rank is consistent across the page.`,
      });
    }
  }

  // If no NIRF ranks at all
  if (nirfRanks.length === 0) {
    results.push({
      field: 'NIRF Ranks',
      value: null,
      status: 'warn',
      severity: 'critical',
      message: 'No NIRF ranking data found on the page.',
    });
  }

  // --- NAAC grade valid value ---
  if (!naacGrade) {
    results.push({
      field: 'NAAC Grade',
      value: null,
      status: 'warn',
      severity: 'critical',
      message: 'NAAC grade is missing — not all colleges are accredited, but this should be verified.',
    });
  } else if (!VALID_NAAC_GRADES.includes(naacGrade.trim())) {
    results.push({
      field: 'NAAC Grade',
      value: naacGrade,
      status: 'fail',
      severity: 'critical',
      message: `NAAC grade "${naacGrade}" is not a recognised format. Expected: A++, A+, A, B++, B+, B, C, D, or F.`,
    });
  } else {
    results.push({
      field: 'NAAC Grade',
      value: naacGrade,
      status: 'pass',
      severity: 'critical',
      message: 'Looks good.',
    });
  }

  // --- Rankings year staleness ---
  const allRankings = [...nirfRanks, ...(fields.otherRankings || [])];
  for (const entry of allRankings) {
    if (entry.year && CURRENT_YEAR - entry.year > 3) {
      results.push({
        field: `Ranking Year (${entry.category || 'Unknown'})`,
        value: entry.year,
        status: 'warn',
        severity: 'info',
        message: `${entry.category || 'Ranking'} shown is from ${entry.year}, which is more than 3 years old.`,
      });
    }
  }

  return results;
}

module.exports = { runRankings };
