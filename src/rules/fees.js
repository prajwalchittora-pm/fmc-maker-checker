'use strict';

const { percentDiff } = require('../utils');

function runFees(fields) {
  const results = [];
  const courses = fields.courses || [];
  const feeTableRows = fields.feeTableRows || [];
  const collegeType = (fields.collegeType || '').toLowerCase();
  const isPrivate = collegeType.includes('private');
  const isGovernment = collegeType.includes('government');

  // --- Course fees presence ---
  const coursesWithFees = courses.filter(c => c.fees != null && c.fees > 0);
  const coursesWithoutFees = courses.filter(c => c.fees == null || c.fees === 0);

  if (courses.length === 0) {
    // handled by courses rule
  } else if (coursesWithFees.length === 0) {
    results.push({
      field: 'Course Fees (Presence)',
      value: null,
      status: 'fail',
      severity: 'critical',
      message: 'No fee information found for any course.',
    });
  } else if (coursesWithoutFees.length > 0) {
    results.push({
      field: 'Course Fees (Presence)',
      value: `${coursesWithFees.length}/${courses.length} courses have fees`,
      status: 'warn',
      severity: 'critical',
      message: `${coursesWithoutFees.length} of ${courses.length} courses are missing fee information.`,
    });
  } else {
    results.push({
      field: 'Course Fees (Presence)',
      value: `All ${courses.length} courses have fees`,
      status: 'pass',
      severity: 'critical',
      message: 'Looks good.',
    });
  }

  // --- Course fees plausibility (per course) ---
  for (const course of coursesWithFees) {
    const fee = course.fees;
    const name = course.name || 'Unknown course';

    if (fee < 5000) {
      results.push({
        field: `Fee: ${name}`,
        value: `₹${fee.toLocaleString()}`,
        status: 'fail',
        severity: 'critical',
        message: `${name} annual fee of ₹${fee.toLocaleString()} is implausibly low. Minimum expected: ₹5,000.`,
      });
    } else if (fee > 5000000) {
      results.push({
        field: `Fee: ${name}`,
        value: `₹${fee.toLocaleString()}`,
        status: 'fail',
        severity: 'critical',
        message: `${name} annual fee of ₹${fee.toLocaleString()} is implausibly high (above ₹50,00,000).`,
      });
    } else if (isPrivate && fee < 15000) {
      results.push({
        field: `Fee: ${name}`,
        value: `₹${fee.toLocaleString()}`,
        status: 'warn',
        severity: 'critical',
        message: `${name} fee of ₹${fee.toLocaleString()} is suspiciously low for a private college.`,
      });
    } else if (isGovernment && fee > 3000000) {
      results.push({
        field: `Fee: ${name}`,
        value: `₹${fee.toLocaleString()}`,
        status: 'warn',
        severity: 'critical',
        message: `${name} fee of ₹${fee.toLocaleString()} is unusually high for a government college.`,
      });
    } else {
      results.push({
        field: `Fee: ${name}`,
        value: `₹${fee.toLocaleString()}`,
        status: 'pass',
        severity: 'critical',
        message: 'Looks good.',
      });
    }
  }

  // --- Fee consistency: course card vs fee table ---
  for (const course of coursesWithFees) {
    const name = (course.name || '').toLowerCase().trim();
    const tableRow = feeTableRows.find(r =>
      r.name && r.name.toLowerCase().trim().includes(name.substring(0, Math.min(name.length, 20)))
    );

    if (tableRow && tableRow.fee != null) {
      const diff = percentDiff(course.fees, tableRow.fee);
      if (diff > 15) {
        results.push({
          field: `Fee Consistency: ${course.name}`,
          value: `₹${course.fees.toLocaleString()} vs ₹${tableRow.fee.toLocaleString()}`,
          status: 'fail',
          severity: 'warning',
          message: `${course.name} fee shows ₹${course.fees.toLocaleString()} in the course card but ₹${tableRow.fee.toLocaleString()} in the fee table — inconsistent (${diff.toFixed(0)}% difference).`,
        });
      } else {
        results.push({
          field: `Fee Consistency: ${course.name}`,
          value: `₹${course.fees.toLocaleString()} vs ₹${tableRow.fee.toLocaleString()}`,
          status: 'pass',
          severity: 'warning',
          message: 'Course card and fee table values are consistent.',
        });
      }
    }
  }

  return results;
}

module.exports = { runFees };
