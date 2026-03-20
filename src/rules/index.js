'use strict';

const { runCoreStats } = require('./coreStats');
const { runFees } = require('./fees');
const { runRankings } = require('./rankings');
const { runPlacements } = require('./placements');
const { runCourses } = require('./courses');
const { runContact } = require('./contact');
const { runImages } = require('./images');
const { runContent } = require('./content');

/**
 * Run all rule groups against extracted fields.
 * Returns a flat array of result objects.
 */
async function runAllRules(fields) {
  const syncResults = [
    ...runCoreStats(fields),
    ...runFees(fields),
    ...runRankings(fields),
    ...runPlacements(fields),
    ...runCourses(fields),
    ...runContact(fields),
    ...runContent(fields),
  ];

  // Images rule is async (HTTP checks)
  const imageResults = await runImages(fields);

  return [...syncResults, ...imageResults];
}

module.exports = { runAllRules };
