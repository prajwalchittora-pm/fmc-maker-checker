'use strict';

require('dotenv').config();

const express = require('express');
const path = require('path');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const { stringify } = require('csv-stringify/sync');

const { processUrl, enqueueBulkJob, getJobStatus, startWorker } = require('./queue');

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// ===== MIDDLEWARE =====
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// ===== ROUTES =====

/**
 * POST /api/validate/single
 * Synchronous: scrape + validate one URL
 */
app.post('/api/validate/single', async (req, res) => {
  const { url } = req.body;

  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'Missing or invalid "url" field.' });
  }

  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return res.status(400).json({ error: 'URL must start with http:// or https://' });
  }

  try {
    const result = await processUrl(url, null);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Validation failed.' });
  }
});

/**
 * POST /api/validate/bulk
 * Upload CSV, enqueue BullMQ job, return jobId
 */
app.post('/api/validate/bulk', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded. Send a .csv file in the "file" field.' });
  }

  let records;
  try {
    records = parse(req.file.buffer.toString('utf-8'), {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });
  } catch (err) {
    return res.status(400).json({ error: `CSV parse error: ${err.message}` });
  }

  if (!records.length) {
    return res.status(400).json({ error: 'CSV file is empty.' });
  }

  const firstRow = records[0];
  if (!('url' in firstRow)) {
    return res.status(400).json({ error: 'CSV must have a column named "url".' });
  }

  const urls = records.map(r => (r.url || '').trim()).filter(Boolean);
  const labels = records.map(r => r.label || null);

  if (urls.length === 0) {
    return res.status(400).json({ error: 'No valid URLs found in CSV.' });
  }

  try {
    const jobId = await enqueueBulkJob(urls, labels);
    res.json({ jobId, total: urls.length });
  } catch (err) {
    res.status(500).json({ error: `Failed to enqueue job: ${err.message}` });
  }
});

/**
 * GET /api/validate/bulk/:jobId
 * Poll job progress or get results
 */
app.get('/api/validate/bulk/:jobId', async (req, res) => {
  const { jobId } = req.params;

  try {
    const status = await getJobStatus(jobId);
    if (status.status === 'not_found') {
      return res.status(404).json({ error: 'Job not found.' });
    }
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/validate/bulk/:jobId/csv
 * Stream results as downloadable CSV
 */
app.get('/api/validate/bulk/:jobId/csv', async (req, res) => {
  const { jobId } = req.params;

  try {
    const status = await getJobStatus(jobId);
    if (status.status === 'not_found') {
      return res.status(404).json({ error: 'Job not found.' });
    }
    if (status.status !== 'done') {
      return res.status(400).json({ error: 'Job is not yet complete.' });
    }

    const results = status.results || [];

    // Collect all unique field names for columns
    const fieldNames = new Set();
    for (const r of results) {
      for (const item of r.results || []) {
        fieldNames.add(item.field);
      }
    }

    // Build CSV rows
    const rows = results.map(r => {
      const base = {
        url: r.url,
        label: r.label || '',
        college_name: r.collegeName || '',
        overall_score: r.overallScore,
        grade: r.grade,
        critical_fails: r.criticalFails,
        warning_fails: r.warningFails,
        pass_count: r.passCount,
        total_fields: r.totalFields,
        scraped_at: r.scrapedAt,
      };

      // Add per-field status columns
      const fieldMap = {};
      for (const item of r.results || []) {
        fieldMap[item.field] = item.status;
      }
      for (const name of fieldNames) {
        base[`field_${name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`] = fieldMap[name] || '';
      }

      return base;
    });

    const csv = stringify(rows, { header: true });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="validation-${jobId}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===== ERROR HANDLER =====
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error.' });
});

// ===== START =====
const PORT = parseInt(process.env.PORT || '3001', 10);

app.listen(PORT, () => {
  console.log(`College Validator running on http://localhost:${PORT}`);
  // Start BullMQ worker
  startWorker();
  console.log('BullMQ worker started.');
});

module.exports = app;
