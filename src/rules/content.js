'use strict';

const PLACEHOLDER_PATTERNS = [
  'lorem ipsum', 'placeholder', 'coming soon', 'to be updated', 'tbd',
];

const REQUIRED_HIGHLIGHTS = [
  'Establishment Year', 'Campus Size', 'Type', 'NAAC Grade', 'Website',
];

function runContent(fields) {
  const results = [];
  const description = fields.description || '';
  const highlights = fields.keyHighlights || {};
  const highlightKeys = Object.keys(highlights);
  const accreditations = fields.accreditations || [];
  const collegeName = fields.collegeName || '';

  // --- College name ---
  if (!collegeName) {
    results.push({
      field: 'College Name',
      value: null,
      status: 'fail',
      severity: 'info',
      message: 'College name is empty.',
    });
  } else if (collegeName.length < 5) {
    results.push({
      field: 'College Name',
      value: collegeName,
      status: 'fail',
      severity: 'info',
      message: `College name "${collegeName}" is too short (less than 5 characters).`,
    });
  } else if (collegeName.length > 200) {
    results.push({
      field: 'College Name',
      value: collegeName.substring(0, 50) + '…',
      status: 'warn',
      severity: 'info',
      message: 'College name is unusually long (over 200 characters) — may contain extra text.',
    });
  } else {
    results.push({
      field: 'College Name',
      value: collegeName,
      status: 'pass',
      severity: 'info',
      message: 'Looks good.',
    });
  }

  // --- Description presence ---
  if (!description || description.trim().length === 0) {
    results.push({
      field: 'Description',
      value: null,
      status: 'fail',
      severity: 'critical',
      message: 'College description is empty.',
    });
    return results; // no point checking further
  }

  // --- Description placeholder text ---
  const descLower = description.toLowerCase();
  const foundPlaceholder = PLACEHOLDER_PATTERNS.find(p => descLower.includes(p));
  if (foundPlaceholder) {
    results.push({
      field: 'Description (Placeholder)',
      value: foundPlaceholder,
      status: 'fail',
      severity: 'critical',
      message: `Description contains placeholder text "${foundPlaceholder}".`,
    });
  } else {
    results.push({
      field: 'Description (Placeholder)',
      value: null,
      status: 'pass',
      severity: 'critical',
      message: 'No placeholder text detected.',
    });
  }

  // --- Description length ---
  const descLen = description.trim().length;
  if (descLen < 100) {
    results.push({
      field: 'Description (Length)',
      value: `${descLen} chars`,
      status: 'fail',
      severity: 'warning',
      message: `Description is only ${descLen} characters — too short for meaningful content or SEO.`,
    });
  } else if (descLen < 300) {
    results.push({
      field: 'Description (Length)',
      value: `${descLen} chars`,
      status: 'warn',
      severity: 'warning',
      message: `Description is ${descLen} characters — recommended minimum is 300 characters.`,
    });
  } else {
    results.push({
      field: 'Description (Length)',
      value: `${descLen} chars`,
      status: 'pass',
      severity: 'warning',
      message: 'Description length looks good.',
    });
  }

  // --- Key highlights presence ---
  if (highlightKeys.length === 0) {
    results.push({
      field: 'Key Highlights',
      value: null,
      status: 'fail',
      severity: 'warning',
      message: 'Key highlights section is missing.',
    });
  } else if (highlightKeys.length < 5) {
    results.push({
      field: 'Key Highlights (Count)',
      value: highlightKeys.length,
      status: 'warn',
      severity: 'warning',
      message: `Only ${highlightKeys.length} key highlights found. Recommend at least 5.`,
    });
  } else {
    results.push({
      field: 'Key Highlights (Count)',
      value: highlightKeys.length,
      status: 'pass',
      severity: 'warning',
      message: `${highlightKeys.length} key highlights found.`,
    });
  }

  // --- Key highlights required fields ---
  for (const required of REQUIRED_HIGHLIGHTS) {
    const found = highlightKeys.some(k =>
      k.toLowerCase().includes(required.toLowerCase())
    );
    if (!found) {
      results.push({
        field: `Key Highlights: ${required}`,
        value: null,
        status: 'warn',
        severity: 'warning',
        message: `Key highlights is missing "${required}".`,
      });
    } else {
      results.push({
        field: `Key Highlights: ${required}`,
        value: highlights[highlightKeys.find(k => k.toLowerCase().includes(required.toLowerCase()))],
        status: 'pass',
        severity: 'warning',
        message: `Key highlight "${required}" found.`,
      });
    }
  }

  // --- Accreditations ---
  if (accreditations.length === 0) {
    results.push({
      field: 'Accreditations',
      value: null,
      status: 'warn',
      severity: 'warning',
      message: 'No accreditations or approvals found on the page.',
    });
  } else {
    results.push({
      field: 'Accreditations',
      value: accreditations.join(', '),
      status: 'pass',
      severity: 'warning',
      message: `${accreditations.length} accreditation(s) found.`,
    });
  }

  return results;
}

module.exports = { runContent };
