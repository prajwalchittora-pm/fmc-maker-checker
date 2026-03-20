'use strict';

const { Queue, Worker } = require('bullmq');
const IORedis = require('ioredis');
const { scrapeWithFallback } = require('./scraper');
const { extract } = require('./extractor');
const { runAllRules } = require('./rules/index');
const { score } = require('./scorer');

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

let connection;
let validationQueue;
let worker;

function getConnection() {
  if (!connection) {
    connection = new IORedis(REDIS_URL, {
      maxRetriesPerRequest: null, // required by BullMQ
    });
  }
  return connection;
}

function getQueue() {
  if (!validationQueue) {
    validationQueue = new Queue('validation', {
      connection: getConnection(),
    });
  }
  return validationQueue;
}

/**
 * Process a single URL through the full pipeline.
 * Returns a result object.
 */
async function processUrl(url, label) {
  const scraped = await scrapeWithFallback(url);

  // If scrape failed
  if (scraped.error || !scraped.html) {
    const failResult = {
      field: 'Page Load',
      value: url,
      status: 'fail',
      severity: 'critical',
      message: `Page could not be loaded within timeout: ${scraped.error || 'No HTML returned'}.`,
    };
    return {
      url,
      label: label || null,
      collegeName: null,
      scrapedAt: scraped.scrapedAt,
      overallScore: 0,
      grade: 'F',
      criticalFails: 1,
      warningFails: 0,
      passCount: 0,
      totalFields: 1,
      results: [failResult],
    };
  }

  const fields = extract(scraped.html, scraped.images, url);
  const ruleResults = await runAllRules(fields);
  const scored = score(ruleResults);

  return {
    url,
    label: label || null,
    collegeName: fields.collegeName,
    scrapedAt: scraped.scrapedAt,
    ...scored,
  };
}

/**
 * Start the BullMQ worker.
 */
function startWorker() {
  worker = new Worker(
    'validation',
    async (job) => {
      const { urls, labels } = job.data;
      const results = [];

      for (let i = 0; i < urls.length; i++) {
        const url = urls[i];
        const label = labels ? labels[i] : null;

        try {
          const result = await processUrl(url, label);
          results.push(result);
        } catch (err) {
          results.push({
            url,
            label,
            collegeName: null,
            scrapedAt: new Date().toISOString(),
            overallScore: 0,
            grade: 'F',
            criticalFails: 1,
            warningFails: 0,
            passCount: 0,
            totalFields: 1,
            results: [{
              field: 'Page Load',
              value: url,
              status: 'fail',
              severity: 'critical',
              message: `Unexpected error: ${err.message}`,
            }],
          });
        }

        // Update progress
        await job.updateProgress(i + 1);
      }

      return results;
    },
    {
      connection: getConnection(),
      concurrency: 1, // process one job at a time (Playwright is memory-heavy)
    }
  );

  worker.on('failed', (job, err) => {
    console.error(`Job ${job?.id} failed:`, err.message);
  });

  worker.on('completed', (job) => {
    console.log(`Job ${job.id} completed.`);
  });

  return worker;
}

/**
 * Enqueue a bulk validation job.
 * Returns the job ID.
 */
async function enqueueBulkJob(urls, labels) {
  const queue = getQueue();
  const jobId = `bulk-${Date.now()}`;

  const job = await queue.add(
    'bulk-validate',
    { urls, labels, total: urls.length },
    {
      jobId,
      attempts: 2,
      backoff: { type: 'fixed', delay: 3000 },
    }
  );

  return job.id;
}

/**
 * Get job status and progress.
 */
async function getJobStatus(jobId) {
  const queue = getQueue();
  const job = await queue.getJob(jobId);

  if (!job) return { status: 'not_found' };

  const state = await job.getState();
  const progress = job.progress;
  const total = job.data.total || job.data.urls?.length || 0;

  if (state === 'completed') {
    return {
      status: 'done',
      results: job.returnvalue || [],
    };
  }

  if (state === 'failed') {
    return {
      status: 'failed',
      error: job.failedReason || 'Unknown error',
    };
  }

  return {
    status: 'running',
    progress: typeof progress === 'number' ? progress : 0,
    total,
  };
}

module.exports = {
  getQueue,
  getJobStatus,
  enqueueBulkJob,
  startWorker,
  processUrl,
};
