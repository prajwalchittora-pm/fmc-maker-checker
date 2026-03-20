'use strict';

/**
 * Parse rupee strings into integer rupees.
 * Handles: "₹2.53 Lakhs", "Rs 2,14,500", "₹73,402", "₹14,000", "2.53 lakhs"
 */
function parseRupees(str) {
  if (str === null || str === undefined) return null;
  const s = String(str).trim();
  if (!s) return null;

  // Remove currency symbols and whitespace
  let clean = s.replace(/[₹Rs.\s]/gi, '').replace(/,/g, '');

  // Check for lakhs
  const lakhMatch = clean.match(/([\d.]+)\s*[Ll]akhs?/i) || s.match(/([\d.]+)\s*[Ll]akhs?/i);
  if (lakhMatch) {
    const val = parseFloat(lakhMatch[1]);
    return isNaN(val) ? null : Math.round(val * 100000);
  }

  // Check for crores
  const croreMatch = s.match(/([\d.]+)\s*[Cc]rores?/i);
  if (croreMatch) {
    const val = parseFloat(croreMatch[1]);
    return isNaN(val) ? null : Math.round(val * 10000000);
  }

  // Plain number (commas already removed)
  const plain = clean.replace(/[^\d.]/g, '');
  if (!plain) return null;
  const val = parseFloat(plain);
  return isNaN(val) ? null : Math.round(val);
}

/**
 * Parse LPA strings to float.
 * Handles: "₹12 LPA", "Rs 22 LPA", "53.2 LPA", "12 lpa"
 */
function parseLPA(str) {
  if (str === null || str === undefined) return null;
  const s = String(str).trim();
  const match = s.match(/([\d.]+)\s*LPA/i);
  if (!match) return null;
  const val = parseFloat(match[1]);
  return isNaN(val) ? null : val;
}

/**
 * Parse duration string to months.
 * "4 Years" → 48, "8 Months" → 8, "2 years" → 24
 */
function parseDurationToMonths(str) {
  if (!str) return null;
  const s = String(str).trim();

  const yearsMatch = s.match(/([\d.]+)\s*[Yy]ear/);
  if (yearsMatch) {
    const val = parseFloat(yearsMatch[1]);
    return isNaN(val) ? null : Math.round(val * 12);
  }

  const monthsMatch = s.match(/([\d.]+)\s*[Mm]onth/);
  if (monthsMatch) {
    const val = parseFloat(monthsMatch[1]);
    return isNaN(val) ? null : Math.round(val);
  }

  return null;
}

/**
 * Parse ratio string to students-per-faculty float.
 * "20.3:1" → 20.3, "1:15" → 15 (students per faculty)
 */
function parseRatio(str) {
  if (!str) return null;
  const s = String(str).trim();
  const match = s.match(/([\d.]+)\s*:\s*([\d.]+)/);
  if (!match) return null;

  const a = parseFloat(match[1]);
  const b = parseFloat(match[2]);
  if (isNaN(a) || isNaN(b) || b === 0) return null;

  // Normalise to students-per-faculty: larger number is likely students
  if (a >= b) {
    // e.g. "20:1" → faculty:student inverted, or already students:faculty
    // If b === 1, students per faculty = a
    return a / b;
  } else {
    // e.g. "1:15" → 1 faculty per 15 students
    return b / a;
  }
}

/**
 * Parse rank strings to integer.
 * "#1" → 1, "1st" → 1, "12" → 12
 */
function parseRank(str) {
  if (!str) return null;
  const s = String(str).trim();
  const match = s.match(/\d+/);
  if (!match) return null;
  const val = parseInt(match[0], 10);
  return isNaN(val) ? null : val;
}

/**
 * Strip non-numeric chars (except decimal) and return float.
 * "617 acres" → 617, "~630" → 630
 */
function extractNumber(str) {
  if (!str) return null;
  const s = String(str).trim();
  const match = s.match(/[\d.]+/);
  if (!match) return null;
  const val = parseFloat(match[0]);
  return isNaN(val) ? null : val;
}

/**
 * Decode Next.js image proxy URLs.
 * "/_next/image?url=ENCODED_URL&..." → decoded actual URL
 */
function decodeNextImageUrl(src) {
  if (!src) return src;
  if (src.includes('/_next/image')) {
    try {
      const urlObj = new URL(src, 'https://placeholder.com');
      const encoded = urlObj.searchParams.get('url');
      if (encoded) return decodeURIComponent(encoded);
    } catch {
      // fall through
    }
  }
  return src;
}

/**
 * Absolute percentage difference between two numbers.
 */
function percentDiff(a, b) {
  if (a === 0 && b === 0) return 0;
  return Math.abs(a - b) / ((Math.abs(a) + Math.abs(b)) / 2) * 100;
}

module.exports = {
  parseRupees,
  parseLPA,
  parseDurationToMonths,
  parseRatio,
  parseRank,
  extractNumber,
  decodeNextImageUrl,
  percentDiff,
};
