'use strict';

const { percentDiff } = require('../utils');

function runPlacements(fields) {
  const results = [];
  const placement = fields.placement || {};
  const table = placement.placementTable || [];

  // Collect all placement rate values across table + hero + FAQ
  const allRates = [];
  for (const row of table) {
    if (row.placementRate != null) allRates.push(row.placementRate);
  }
  if (placement.heroPlacementRate != null) allRates.push(placement.heroPlacementRate);
  if (Array.isArray(placement.faqRates)) allRates.push(...placement.faqRates);

  // Collect all average package values
  const allAvgPackages = [];
  for (const row of table) {
    if (row.averagePackage != null) allAvgPackages.push(row.averagePackage);
  }
  if (placement.heroAveragePackage != null) allAvgPackages.push(placement.heroAveragePackage);
  if (Array.isArray(placement.faqAveragePackages)) allAvgPackages.push(...placement.faqAveragePackages);

  // --- Placement rate plausibility ---
  if (allRates.length === 0) {
    results.push({
      field: 'Placement Rate',
      value: null,
      status: 'warn',
      severity: 'warning',
      message: 'No placement rate data found on the page.',
    });
  } else {
    let hasInvalid = false;
    let hasHundred = false;

    for (const rate of allRates) {
      if (rate > 100 || rate < 0) {
        hasInvalid = true;
        results.push({
          field: 'Placement Rate',
          value: `${rate}%`,
          status: 'fail',
          severity: 'warning',
          message: `Placement rate of ${rate}% is invalid (must be 0–100%).`,
        });
      } else if (rate === 100) {
        hasHundred = true;
      }
    }

    if (!hasInvalid) {
      if (hasHundred) {
        results.push({
          field: 'Placement Rate',
          value: '100%',
          status: 'warn',
          severity: 'warning',
          message: 'Placement rate of 100% is uncommon and likely rounded or incorrect.',
        });
      } else {
        results.push({
          field: 'Placement Rate',
          value: allRates.map(r => `${r}%`).join(', '),
          status: 'pass',
          severity: 'warning',
          message: 'Looks good.',
        });
      }
    }
  }

  // --- Placement rate intra-page consistency ---
  if (allRates.length >= 2) {
    const min = Math.min(...allRates);
    const max = Math.max(...allRates);
    if (max - min > 10) {
      results.push({
        field: 'Placement Rate (Consistency)',
        value: allRates.map(r => `${r}%`).join(' vs '),
        status: 'fail',
        severity: 'critical',
        message: `Placement rate shown as ${min}% in one section and ${max}% in another — values differ by ${(max - min).toFixed(0)} percentage points.`,
      });
    } else {
      results.push({
        field: 'Placement Rate (Consistency)',
        value: allRates.map(r => `${r}%`).join(', '),
        status: 'pass',
        severity: 'critical',
        message: 'Placement rates are consistent across page sections.',
      });
    }
  }

  // --- Average package plausibility ---
  if (allAvgPackages.length === 0) {
    results.push({
      field: 'Average Package',
      value: null,
      status: 'warn',
      severity: 'warning',
      message: 'No average package data found.',
    });
  } else {
    let hasInvalid = false;
    for (const pkg of allAvgPackages) {
      if (pkg < 1 || pkg > 200) {
        hasInvalid = true;
        results.push({
          field: 'Average Package',
          value: `₹${pkg} LPA`,
          status: 'fail',
          severity: 'warning',
          message: `Average package of ₹${pkg} LPA is implausibly ${pkg > 200 ? 'high' : 'low'}.`,
        });
      }
    }
    if (!hasInvalid) {
      results.push({
        field: 'Average Package',
        value: allAvgPackages.map(p => `₹${p} LPA`).join(', '),
        status: 'pass',
        severity: 'warning',
        message: 'Looks good.',
      });
    }
  }

  // --- Average package intra-page consistency ---
  if (allAvgPackages.length >= 2) {
    const min = Math.min(...allAvgPackages);
    const max = Math.max(...allAvgPackages);
    if (max / min > 2) {
      results.push({
        field: 'Average Package (Consistency)',
        value: allAvgPackages.map(p => `₹${p} LPA`).join(' vs '),
        status: 'fail',
        severity: 'critical',
        message: `Average package shown as ₹${min} LPA in one section and ₹${max} LPA in another — values differ by more than 2×.`,
      });
    } else {
      results.push({
        field: 'Average Package (Consistency)',
        value: allAvgPackages.map(p => `₹${p} LPA`).join(', '),
        status: 'pass',
        severity: 'critical',
        message: 'Average package values are consistent across page sections.',
      });
    }
  }

  // --- Highest package plausibility ---
  const allHighest = [];
  for (const row of table) {
    if (row.highestPackage != null) allHighest.push(row.highestPackage);
  }
  if (placement.heroHighestPackage != null) allHighest.push(placement.heroHighestPackage);

  if (allHighest.length > 0 && allAvgPackages.length > 0) {
    const maxHighest = Math.max(...allHighest);
    const maxAvg = Math.max(...allAvgPackages);
    if (maxHighest < maxAvg) {
      results.push({
        field: 'Highest Package',
        value: `₹${maxHighest} LPA`,
        status: 'fail',
        severity: 'warning',
        message: `Highest package (₹${maxHighest} LPA) cannot be less than average package (₹${maxAvg} LPA).`,
      });
    } else {
      results.push({
        field: 'Highest Package',
        value: `₹${maxHighest} LPA`,
        status: 'pass',
        severity: 'warning',
        message: 'Looks good.',
      });
    }
  }

  return results;
}

module.exports = { runPlacements };
