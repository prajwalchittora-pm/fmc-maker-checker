# College Data Validator

A full-stack data validation tool for [findmycollege.com](https://findmycollege.com). Scrapes live college pages using a headless browser, runs a deterministic rule engine (no AI) against 8 validation domains, and returns a weighted confidence score with field-level pass/warn/fail results.

Built for the content team to catch data inconsistencies, missing fields, broken images, and implausible values before they go live.

---

## What It Does

Paste a college URL → the system scrapes the page → extracts every data field → checks 40+ validation rules → returns a 0–100 score with a detailed breakdown.

**Two modes:**

| Mode | How it works | Response time |
|------|-------------|---------------|
| **Single Check** | Paste one URL, get instant results | ~15 seconds |
| **Bulk Check** | Upload a CSV of URLs, track live progress, download results | ~15s per URL |

---

## System Architecture

```
                                ┌──────────────────────────────────────────┐
                                │              Browser (UI)                │
                                │  ┌────────────┐    ┌─────────────────┐   │
                                │  │ Single Tab │    │   Bulk Tab      │   │
                                │  │            │    │                 │   │
                                │  │ URL Input  │    │ CSV Upload      │   │
                                │  │ Score Ring │    │ Progress Bar    │   │
                                │  │ Results    │    │ Results Table   │   │
                                │  └─────┬──────┘    └────────┬────────┘   │
                                │        │                    │            │
                                └────────┼────────────────────┼────────────┘
                                         │                    │
                        POST /validate   │                    │ POST /validate/bulk
                        /single          │                    │ GET  /validate/bulk/:id
                                         │                    │ GET  /validate/bulk/:id/csv
                                         ▼                    ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│                           Express Server (port 3001)                          │
│                                                                                │
│   ┌─────────────────────────────────────────────────────────────────────────┐   │
│   │                         Validation Pipeline                             │   │
│   │                                                                         │   │
│   │   ┌───────────┐    ┌────────────┐    ┌───────────┐    ┌──────────┐     │   │
│   │   │  Scraper   │───▶│ Extractor  │───▶│   Rules   │───▶│  Scorer  │     │   │
│   │   │ Playwright │    │  Cheerio   │    │ 8 modules │    │ Weighted │     │   │
│   │   │ + Chromium │    │  HTML→JSON │    │ 40+ rules │    │  0–100   │     │   │
│   │   └───────────┘    └────────────┘    └───────────┘    └──────────┘     │   │
│   │                                                                         │   │
│   └─────────────────────────────────────────────────────────────────────────┘   │
│                                                                                │
│   ┌──────────────────────────────┐                                             │
│   │     BullMQ Worker            │◄──── Picks up bulk jobs from Redis          │
│   │  (sequential processing)     │      Processes URLs one-by-one              │
│   │  Runs same pipeline above ^  │      Updates progress after each URL        │
│   └──────────────┬───────────────┘                                             │
│                  │                                                              │
└──────────────────┼──────────────────────────────────────────────────────────────┘
                   │
                   ▼
          ┌─────────────────┐
          │      Redis      │
          │                 │
          │  Job state      │
          │  Job progress   │
          │  Job results    │
          └─────────────────┘
```

---

## Data Flow

### Single URL Check

```
1. User enters URL in browser
2. Browser sends POST /api/validate/single { url }
3. Server launches Playwright Chromium
4. Chromium loads the page, waits for networkidle
5. Playwright extracts rendered HTML + image metadata from the live DOM
6. Cheerio parses the HTML → extracts structured fields
   (fees, rankings, placements, courses, contact, images, content)
7. 8 rule modules validate every field:
   - Plausibility checks  (is this value within a sane range?)
   - Presence checks      (is this field populated at all?)
   - Format checks        (does this match the expected pattern?)
   - Consistency checks   (does the same field show different values in different sections?)
8. Scorer computes weighted 0–100 score + A–F grade
9. Full result JSON returned to browser
10. UI renders animated score ring + collapsible results grouped by severity
```

### Bulk CSV Check

```
1. User uploads a CSV file (must contain a `url` column)
2. Server parses CSV with csv-parse, extracts URL list
3. Server creates a BullMQ job containing all URLs → returns { jobId }
4. Browser polls GET /api/validate/bulk/:jobId every 2 seconds
5. BullMQ worker processes URLs sequentially (one at a time):
   - For each URL: scrape → extract → validate → score
   - After each URL: update job progress in Redis
6. Browser shows live progress bar from poll responses
7. When all URLs are processed, job status becomes "done"
8. Browser renders summary table with scores, grades, and fail counts
9. User clicks "Download CSV" → GET /api/validate/bulk/:jobId/csv
   → Server streams results as a downloadable CSV file
```

---

## Validation Rules

### What Gets Checked (40+ rules across 8 domains)

| Domain | Critical Rules | Warning Rules | Info Rules |
|--------|---------------|---------------|------------|
| **Core Stats** | Student count plausibility (50–100K), student count consistency across sections | Campus area range (1–10K acres), faculty ratio plausibility | Established year range, college type |
| **Fees** | Fee presence across courses, fee plausibility (₹5K–₹50L per course) | Course card vs fee table consistency, private college low-fee warning | — |
| **Rankings** | NIRF rank range (1–1000), same category showing different ranks | — | Ranking year staleness (>3 years old) |
| **Placements** | Placement rate consistency (prose vs table vs FAQ), average package consistency | Rate plausibility (0–100%), package plausibility (1–200 LPA), highest < average check | — |
| **Courses** | Course list presence | Course name length, duration range (3–84 months), fee completeness (>70%) | — |
| **Contact** | — | — | Phone format (10 digits), URL protocol, address PIN code, valid Indian state |
| **Images** | Hero image presence, hero image HTTP status, hero image dimensions | Gallery count (min 3), gallery HTTP status, gallery dimensions, logo-in-gallery detection | Logo presence |
| **Content** | Description presence, placeholder text detection | Description length (min 100 chars), key highlights presence and count, required highlight fields | College name length |

### The Most Important Rules: Intra-Page Consistency

The highest-priority rules check whether the **same data point shows different values in different sections** of the page. Real examples from production:

| Field | Section A | Section B | Problem |
|-------|-----------|-----------|---------|
| Total Students | 1,121 (overview table) | 8,400 (stats bar) | 7.5x difference |
| B.Tech Fee | ₹2,53,000 (course card) | ₹2,14,500 (fee table) | 18% mismatch |
| Placement Rate | 85% (table) | 100% (FAQ) | 15 point difference |
| Average Package | ₹12 LPA (table) | ₹53 LPA (FAQ) | 4.4x difference |

These inconsistencies are **critical severity** because they directly mislead prospective students.

---

## Scoring System

```
Severity weights:    critical = 3,  warning = 2,  info = 1
Status values:       pass = 1.0,    warn = 0.5,   fail = 0.0

                     Σ (weight × status_value)
Overall Score  =  ────────────────────────────── × 100
                       Σ (weight)
```

| Grade | Score Range | Meaning |
|-------|------------|---------|
| **A** | 90–100 | Excellent — all critical fields pass, minor warnings at most |
| **B** | 75–89 | Good — no critical failures, some warnings |
| **C** | 60–74 | Fair — a few issues need attention |
| **D** | 45–59 | Poor — significant data quality problems |
| **F** | 0–44 | Failing — critical data inconsistencies or missing fields |

A single failing **critical** rule weighs 3x more than a failing **info** rule. A page with 5 passing info fields and 2 failing critical fields will score poorly — not the other way around.

---

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Runtime** | Node.js 20+ | Server-side JavaScript runtime |
| **Server** | Express.js | HTTP API + static file serving |
| **Scraper** | Playwright + Chromium | Headless browser to render JS-heavy pages |
| **Parser** | Cheerio | Fast HTML → structured JSON extraction |
| **Job Queue** | BullMQ | Manages bulk validation jobs with progress tracking |
| **Data Store** | Redis (via ioredis) | Job state, progress, and results storage |
| **File Upload** | multer | CSV file upload handling |
| **CSV** | csv-parse / csv-stringify | Read uploaded CSVs, generate downloadable CSVs |
| **Image** | Sharp | Image dimension validation |
| **Config** | dotenv | Environment variable management |
| **Frontend** | Vanilla HTML/CSS/JS | Single-file UI, Claude-inspired design system |
| **Container** | Docker | Packages app + Chromium for deployment |

For detailed explanations of each technology and why it was chosen, see [TECH_STACK.md](TECH_STACK.md).

---

## Project Structure

```
college-validator/
├── src/
│   ├── server.js           Express app + API endpoints
│   ├── scraper.js          Playwright: URL → rendered HTML + images
│   ├── extractor.js        Cheerio: HTML → structured field JSON
│   ├── scorer.js           Weighted confidence score 0–100 + grade
│   ├── queue.js            BullMQ queue + worker for bulk jobs
│   ├── utils.js            Shared helpers (parseRupees, parseLPA, etc.)
│   └── rules/
│       ├── index.js        Runs all rule groups, returns flat results array
│       ├── coreStats.js    Established year, campus, students, ratio
│       ├── fees.js         Fee presence, plausibility, card vs table consistency
│       ├── rankings.js     NIRF range, duplicates, NAAC format, staleness
│       ├── placements.js   Rate/package plausibility + cross-section consistency
│       ├── courses.js      Course list, duration, name, fee completeness
│       ├── contact.js      Phone, email, website, address, state
│       ├── images.js       Hero/gallery HTTP status, dimensions, logo detection
│       └── content.js      Description, highlights, accreditations
├── public/
│   └── index.html          Full UI — inline CSS + JS, no build step
├── .env                    Environment configuration
├── Dockerfile              Production container (node:20-slim + Chromium)
├── .dockerignore
├── .gitignore
├── package.json
├── TECH_STACK.md            Detailed technology breakdown
└── college-validator-spec.md   Original build specification
```

---

## API Reference

### `POST /api/validate/single`

Validates a single college page URL synchronously.

**Request:**
```json
{ "url": "https://findmycollege.com/colleges/iit-madras-chennai-tamil-nadu" }
```

**Response:**
```json
{
  "url": "https://findmycollege.com/colleges/iit-madras...",
  "collegeName": "Indian Institute of Technology Madras",
  "scrapedAt": "2026-03-20T10:30:00.000Z",
  "overallScore": 72,
  "grade": "C",
  "criticalFails": 3,
  "warningFails": 5,
  "passCount": 28,
  "totalFields": 36,
  "results": [
    {
      "field": "Total Students (consistency)",
      "value": "1,121 vs 8,400",
      "status": "fail",
      "severity": "critical",
      "message": "Total students shown as 1,121 in one section and 8,400 in another."
    }
  ]
}
```

### `POST /api/validate/bulk`

Uploads a CSV and starts a bulk validation job.

**Request:** `multipart/form-data` with a `file` field containing a `.csv` file.

CSV must have a `url` column. Optional `label` column.

```csv
url,label
https://findmycollege.com/colleges/iit-madras...,IIT Madras
https://findmycollege.com/colleges/iit-bombay...,IIT Bombay
```

**Response:**
```json
{ "jobId": "bulk-1710921600000" }
```

### `GET /api/validate/bulk/:jobId`

Poll job status and progress.

**While running:**
```json
{ "status": "running", "progress": 14, "total": 200 }
```

**When complete:**
```json
{
  "status": "done",
  "results": [ ...array of result objects (same schema as single)... ]
}
```

### `GET /api/validate/bulk/:jobId/csv`

Downloads the completed results as a CSV file. Columns include `url`, `college_name`, `overall_score`, `grade`, `critical_fails`, `warning_fails`, and one column per validated field showing its status.

---

## Infrastructure & Deployment

### Requirements

| Component | Minimum | Purpose |
|-----------|---------|---------|
| **Node.js** | v20+ | Runtime |
| **Redis** | v6+ | Job queue storage (BullMQ backend) |
| **Chromium** | Latest (via Playwright) | Page rendering |
| **RAM** | 1 GB+ | Chromium consumes ~300–500MB per instance |
| **Docker** | v20+ | For containerized deployment |

### Why This Stack Needs a Real Server (Not Serverless)

| Serverless Limitation | Impact on This Project |
|----------------------|------------------------|
| Function size limit (50MB) | Chromium binary is ~280MB |
| Execution timeout (10–60s) | Single scrape takes 15–20s; bulk jobs take hours |
| No persistent processes | BullMQ worker must run continuously |
| No built-in Redis | Job queue requires persistent Redis |
| Cold starts | Chromium launch adds 5–10s on cold start |

### Recommended: Railway

Railway supports Docker deployments with a built-in Redis plugin. The included `Dockerfile` handles all Chromium system dependencies.

**Deploy steps:**
1. Push to GitHub
2. Connect repo to Railway
3. Add Redis plugin (one click)
4. Set environment variables
5. Generate a public domain

### Docker Build

```bash
docker build -t college-validator .
docker run -d -p 3001:3001 \
  -e REDIS_URL=redis://your-redis:6379 \
  -e PORT=3001 \
  college-validator
```

---

## Local Development

```bash
# Install dependencies
npm install

# Install Chromium for Playwright
npx playwright install chromium

# Start Redis (Docker is easiest — runs in background, auto-restarts)
docker run -d --restart=always -p 6379:6379 --name college-redis redis

# Start the server
node src/server.js

# Or with file watching for development
npm run dev
```

Open **http://localhost:3001**

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | HTTP server port |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection string |
| `PLAYWRIGHT_TIMEOUT_MS` | `20000` | Max time to load a college page (ms) |
| `IMAGE_CHECK_TIMEOUT_MS` | `8000` | Max time for each image HTTP HEAD check (ms) |

---

## Design Decisions

1. **No AI in validation.** Every rule is deterministic — given the same HTML, the output is always identical. This makes results reproducible, debuggable, and explainable.

2. **Intra-page consistency is the top priority.** The most valuable checks aren't "is this field present?" but "does the same field show different values in different sections?" These are the bugs that mislead students.

3. **Sequential bulk processing.** Chromium uses ~300–500MB per instance. Processing 10 URLs in parallel would need 3–5GB of RAM and likely OOM on a standard server. Sequential processing is slower but reliable.

4. **Single-file frontend.** Two views, no routing, no shared state. A framework would add build complexity for zero benefit.

5. **Semantic selectors over CSS classes.** The target site is Next.js — CSS class names are hashed and change on every deploy. Rules use text content, adjacent elements, and attribute patterns instead.

6. **Next.js image proxy decoding.** All images on the target site are served through `/_next/image?url=ENCODED_URL`. The validator decodes the actual source URL before running HTTP checks.

7. **Weighted scoring, not averaging.** A critical fail weighs 3x more than an info fail. A page can't score well by padding info-level passes while having broken critical fields.
