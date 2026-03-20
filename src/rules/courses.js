'use strict';

const { parseDurationToMonths } = require('../utils');

function runCourses(fields) {
  const results = [];
  const courses = fields.courses || [];

  // --- Courses present ---
  if (courses.length === 0) {
    results.push({
      field: 'Courses',
      value: null,
      status: 'fail',
      severity: 'critical',
      message: 'No courses found on the page.',
    });
    return results;
  }

  results.push({
    field: 'Courses Count',
    value: courses.length,
    status: 'pass',
    severity: 'critical',
    message: `${courses.length} course(s) found.`,
  });

  // --- Course names ---
  for (const course of courses) {
    const name = (course.name || '').trim();
    if (!name || name.length < 3) {
      results.push({
        field: 'Course Name',
        value: name || '(empty)',
        status: 'fail',
        severity: 'warning',
        message: `Course name "${name || '(empty)'}" is too short or missing.`,
      });
    }
  }

  // --- Course durations ---
  for (const course of courses) {
    const name = course.name || 'Unknown';
    if (!course.duration) continue;

    const months = parseDurationToMonths(course.duration);
    const raw = String(course.duration).trim();

    if (months === null) {
      // Check if it's a bare number with no unit
      if (/^\d+$/.test(raw)) {
        results.push({
          field: `Duration: ${name}`,
          value: raw,
          status: 'warn',
          severity: 'warning',
          message: `Course duration "${raw}" has no unit — should be "${raw} Months" or "${raw} Years".`,
        });
      } else {
        results.push({
          field: `Duration: ${name}`,
          value: raw,
          status: 'fail',
          severity: 'warning',
          message: `Course duration "${raw}" could not be parsed.`,
        });
      }
    } else if (months < 3) {
      results.push({
        field: `Duration: ${name}`,
        value: raw,
        status: 'fail',
        severity: 'warning',
        message: `Course duration of ${months} month(s) is implausibly short.`,
      });
    } else if (months > 84) {
      results.push({
        field: `Duration: ${name}`,
        value: raw,
        status: 'fail',
        severity: 'warning',
        message: `Course duration of ${months} months (${(months / 12).toFixed(1)} years) exceeds the maximum expected 7 years.`,
      });
    } else {
      results.push({
        field: `Duration: ${name}`,
        value: raw,
        status: 'pass',
        severity: 'warning',
        message: 'Looks good.',
      });
    }
  }

  // --- Course fees completeness ---
  const coursesWithoutFees = courses.filter(c => c.fees == null || c.fees === 0);
  const missingPct = courses.length > 0 ? (coursesWithoutFees.length / courses.length) * 100 : 0;

  if (missingPct > 30) {
    results.push({
      field: 'Course Fees Completeness',
      value: `${coursesWithoutFees.length}/${courses.length} missing fees`,
      status: 'warn',
      severity: 'warning',
      message: `${coursesWithoutFees.length} out of ${courses.length} courses have no fee information.`,
    });
  } else {
    results.push({
      field: 'Course Fees Completeness',
      value: `${courses.length - coursesWithoutFees.length}/${courses.length} have fees`,
      status: 'pass',
      severity: 'warning',
      message: 'Most courses have fee information.',
    });
  }

  return results;
}

module.exports = { runCourses };
