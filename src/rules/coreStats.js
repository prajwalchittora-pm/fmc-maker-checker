'use strict';

const { percentDiff } = require('../utils');

const CURRENT_YEAR = new Date().getFullYear();

function runCoreStats(fields) {
  const results = [];

  // --- Established year ---
  const year = fields.establishedYear;
  if (!year) {
    results.push({
      field: 'Established Year',
      value: null,
      status: 'fail',
      severity: 'info',
      message: 'Established year is missing.',
    });
  } else if (year < 1800 || year > CURRENT_YEAR) {
    results.push({
      field: 'Established Year',
      value: year,
      status: 'fail',
      severity: 'info',
      message: `Established year ${year} is ${year > CURRENT_YEAR ? 'in the future' : 'implausibly old'}.`,
    });
  } else if (year > 2023) {
    results.push({
      field: 'Established Year',
      value: year,
      status: 'warn',
      severity: 'info',
      message: `Established year ${year} is very recent — likely a placeholder or newly listed.`,
    });
  } else {
    results.push({
      field: 'Established Year',
      value: year,
      status: 'pass',
      severity: 'info',
      message: 'Looks good.',
    });
  }

  // --- Campus area ---
  const area = fields.campusArea;
  if (!area && area !== 0) {
    results.push({
      field: 'Campus Area',
      value: null,
      status: 'fail',
      severity: 'warning',
      message: 'Campus area is missing.',
    });
  } else if (area === 0 || area < 1) {
    results.push({
      field: 'Campus Area',
      value: area,
      status: 'fail',
      severity: 'warning',
      message: `Campus area of ${area} acres is implausibly small for a college.`,
    });
  } else if (area > 10000) {
    results.push({
      field: 'Campus Area',
      value: area,
      status: 'fail',
      severity: 'warning',
      message: `Campus area of ${area} acres is implausibly large.`,
    });
  } else if (area < 5) {
    results.push({
      field: 'Campus Area',
      value: area,
      status: 'warn',
      severity: 'warning',
      message: `Campus area of ${area} acres is very small — may be in wrong unit (e.g. sq km instead of acres).`,
    });
  } else {
    results.push({
      field: 'Campus Area',
      value: `${area} acres`,
      status: 'pass',
      severity: 'warning',
      message: 'Looks good.',
    });
  }

  // --- Total students plausibility ---
  const totalStudents = fields.totalStudentsOverview ?? fields.totalStudentsStats;
  if (!totalStudents && totalStudents !== 0) {
    results.push({
      field: 'Total Students',
      value: null,
      status: 'fail',
      severity: 'critical',
      message: 'Total students count is missing.',
    });
  } else if (totalStudents < 50) {
    results.push({
      field: 'Total Students',
      value: totalStudents,
      status: 'fail',
      severity: 'critical',
      message: `Total students value of ${totalStudents} is implausibly low.`,
    });
  } else if (totalStudents > 100000) {
    results.push({
      field: 'Total Students',
      value: totalStudents,
      status: 'fail',
      severity: 'critical',
      message: `Total students value of ${totalStudents.toLocaleString()} is implausibly high.`,
    });
  } else {
    results.push({
      field: 'Total Students',
      value: totalStudents.toLocaleString(),
      status: 'pass',
      severity: 'critical',
      message: 'Looks good.',
    });
  }

  // --- Total students intra-page consistency ---
  const overview = fields.totalStudentsOverview;
  const stats = fields.totalStudentsStats;
  if (overview != null && stats != null) {
    const diff = percentDiff(overview, stats);
    if (diff > 20) {
      results.push({
        field: 'Total Students (Consistency)',
        value: `${overview.toLocaleString()} vs ${stats.toLocaleString()}`,
        status: 'fail',
        severity: 'critical',
        message: `Total students shown as ${overview.toLocaleString()} in one section and ${stats.toLocaleString()} in another — values are inconsistent (${diff.toFixed(0)}% difference).`,
      });
    } else {
      results.push({
        field: 'Total Students (Consistency)',
        value: `${overview.toLocaleString()} vs ${stats.toLocaleString()}`,
        status: 'pass',
        severity: 'critical',
        message: 'Total students count is consistent across page sections.',
      });
    }
  }

  // --- Faculty:student ratio ---
  const ratio = fields.facultyStudentRatio;
  if (!ratio && ratio !== 0) {
    results.push({
      field: 'Faculty:Student Ratio',
      value: null,
      status: 'fail',
      severity: 'warning',
      message: 'Faculty:student ratio is missing or not in a recognised format.',
    });
  } else if (ratio < 1 || ratio > 200) {
    results.push({
      field: 'Faculty:Student Ratio',
      value: ratio,
      status: 'fail',
      severity: 'warning',
      message: `Faculty:student ratio of ${ratio}:1 is implausible.`,
    });
  } else if (ratio > 100) {
    results.push({
      field: 'Faculty:Student Ratio',
      value: ratio,
      status: 'warn',
      severity: 'warning',
      message: `Faculty:student ratio of ${ratio}:1 is very high — may be inverted or incorrect.`,
    });
  } else {
    results.push({
      field: 'Faculty:Student Ratio',
      value: `${ratio}:1`,
      status: 'pass',
      severity: 'warning',
      message: 'Looks good.',
    });
  }

  // --- College type ---
  const validTypes = [
    'Government', 'Private', 'Deemed', 'Autonomous', 'Government Autonomous',
    'Private Unaided', 'Deemed to be University',
  ];
  const collegeType = fields.collegeType;
  if (!collegeType) {
    results.push({
      field: 'College Type',
      value: null,
      status: 'warn',
      severity: 'info',
      message: 'College type is missing from key highlights.',
    });
  } else if (!validTypes.some(t => collegeType.toLowerCase().includes(t.toLowerCase()))) {
    results.push({
      field: 'College Type',
      value: collegeType,
      status: 'warn',
      severity: 'info',
      message: `College type "${collegeType}" is not a recognised standard type.`,
    });
  } else {
    results.push({
      field: 'College Type',
      value: collegeType,
      status: 'pass',
      severity: 'info',
      message: 'Looks good.',
    });
  }

  return results;
}

module.exports = { runCoreStats };
