'use strict';

const SEVERITY_WEIGHTS = {
  critical: 3,
  warning: 2,
  info: 1,
};

const STATUS_SCORES = {
  pass: 1.0,
  warn: 0.5,
  fail: 0.0,
};

function getGrade(score) {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 45) return 'D';
  return 'F';
}

function score(results) {
  if (!results || results.length === 0) {
    return {
      overallScore: 0,
      grade: 'F',
      criticalFails: 0,
      warningFails: 0,
      passCount: 0,
      totalFields: 0,
      results: [],
    };
  }

  let weightedScore = 0;
  let maxPossible = 0;
  let criticalFails = 0;
  let warningFails = 0;
  let passCount = 0;

  for (const r of results) {
    const weight = SEVERITY_WEIGHTS[r.severity] ?? 1;
    const statusScore = STATUS_SCORES[r.status] ?? 0;

    weightedScore += weight * statusScore;
    maxPossible += weight;

    if (r.status === 'fail' && r.severity === 'critical') criticalFails++;
    if (r.status === 'fail' || r.status === 'warn') {
      if (r.severity === 'warning' || r.severity === 'critical') warningFails++;
    }
    if (r.status === 'pass') passCount++;
  }

  const overallScore = maxPossible > 0
    ? Math.round((weightedScore / maxPossible) * 100)
    : 0;

  // Sort: fails first, warns second, passes last
  const sortOrder = { fail: 0, warn: 1, pass: 2 };
  const sorted = [...results].sort((a, b) => {
    const statusDiff = (sortOrder[a.status] ?? 3) - (sortOrder[b.status] ?? 3);
    if (statusDiff !== 0) return statusDiff;
    // Within same status, sort critical before warning before info
    const sevOrder = { critical: 0, warning: 1, info: 2 };
    return (sevOrder[a.severity] ?? 3) - (sevOrder[b.severity] ?? 3);
  });

  return {
    overallScore,
    grade: getGrade(overallScore),
    criticalFails,
    warningFails,
    passCount,
    totalFields: results.length,
    results: sorted,
  };
}

module.exports = { score };
