# Tech Stack

Detailed breakdown of every technology used in the College Validator, why it was chosen, and how it fits into the system.

---

## Runtime & Server

### Node.js 20+
The JavaScript runtime that powers the entire backend. Chosen because:
- Playwright (the scraper) has first-class Node.js support
- Async/await model maps naturally to the scrape → extract → validate → score pipeline
- Single language across backend and frontend (vanilla JS)
- Non-blocking I/O handles concurrent polling requests from multiple browser tabs without blocking the single-threaded event loop

### Express.js `^4.18.2`
Minimal HTTP framework. Handles four API routes and serves static files from `public/`.

| What it does in this project |
|------------------------------|
| `POST /api/validate/single` — accepts a URL, returns full validation result |
| `POST /api/validate/bulk` — accepts a CSV upload, returns a jobId |
| `GET /api/validate/bulk/:jobId` — returns job progress or completed results |
| `GET /api/validate/bulk/:jobId/csv` — streams results as a downloadable CSV |
| `express.static('public')` — serves `index.html` and any future static assets |

---

## Scraping Pipeline

### Playwright `^1.44.0`
Headless browser automation library. Launches a real Chromium instance to load college pages.

**Why Playwright instead of simple HTTP requests:**
The target site (findmycollege.com) is a Next.js application. While Next.js does server-side render most content, some elements (image galleries, dynamic tabs, lazy-loaded sections) require JavaScript execution. Playwright ensures we get the **fully rendered DOM** — exactly what a visitor sees.

**Key configuration:**
- `chromium.launch({ headless: true })` — no visible browser window
- `page.goto(url, { waitUntil: 'networkidle' })` — waits until the page stops making network requests
- `PLAYWRIGHT_TIMEOUT_MS=20000` — 20-second hard timeout per page
- Browser and page are closed after each scrape to free memory
- In bulk mode, URLs are processed **sequentially** (not in parallel) to prevent OOM from multiple Chromium instances

**What it extracts:**
```js
{
  html: string,        // Full rendered HTML for Cheerio to parse
  images: [{           // Extracted directly from the live DOM
    src, naturalWidth, naturalHeight, alt
  }],
  url: string,
  scrapedAt: ISO string
}
```

### Cheerio `^1.0.0`
jQuery-like HTML parser for Node.js. Receives the rendered HTML from Playwright and extracts structured data using CSS selectors and text matching.

**Why Cheerio instead of Playwright selectors directly:**
- Cheerio is ~100x faster for DOM traversal than sending commands to a live browser
- The HTML is already fully rendered by the time Cheerio touches it
- Simpler API for complex extractions (finding adjacent cells, text pattern matching)
- No browser process needed — pure string parsing

**Extraction strategy:**
- Semantic selectors preferred over CSS class names (Next.js hashes classes, so they change on every deploy)
- Text-based matching: find `<td>` containing "Established" → grab the next `<td>` for the value
- Image proximity: find `img[src*="distance.png"]` → grab adjacent text for location
- Multiple passes: extract the SAME field from different sections to enable intra-page consistency checks

---

## Validation Engine

### 8 Rule Modules (custom, no library)
Pure JavaScript functions. No AI, no ML — entirely deterministic.

| Module | Domain | Example rules |
|--------|--------|---------------|
| `coreStats.js` | Basic info | Established year range, campus area plausibility, student count consistency across sections |
| `fees.js` | Financials | Fee presence, ₹5K–₹50L range check, course card vs fee table consistency |
| `rankings.js` | Rankings | NIRF 1–1000 range, same category shown with different ranks, NAAC grade format |
| `placements.js` | Placements | Rate 0–100%, average/highest package cross-check, prose vs table vs FAQ consistency |
| `courses.js` | Courses | Presence, name length, duration 3–84 months, fee completeness ratio |
| `contact.js` | Contact | Indian phone format (10 digits), URL protocol, address PIN code, valid state name |
| `images.js` | Media | Hero image HTTP status + dimensions, gallery count, logo-in-gallery detection |
| `content.js` | Content | Description length, placeholder text ("lorem ipsum"), key highlights completeness |

**Every rule returns:**
```js
{
  field: "Total Students (consistency)",
  value: "1,121 vs 8,400",
  status: "fail",           // pass | warn | fail
  severity: "critical",     // critical | warning | info
  message: "Total students shown as 1,121 in one section and 8,400 in another."
}
```

### Scorer (custom, no library)
Weighted scoring formula:

```
weight    = { critical: 3, warning: 2, info: 1 }
statusVal = { pass: 1.0, warn: 0.5, fail: 0.0 }

score = (Σ weight[severity] × statusVal[status]) / (Σ weight[severity]) × 100
```

This means a single failing **critical** rule drags the score down 3x harder than a failing **info** rule. Grades: A (90+), B (75+), C (60+), D (45+), F (<45).

---

## Bulk Processing

### BullMQ `^5.7.0`
Production-grade job queue for Node.js. Manages the lifecycle of bulk validation jobs.

**Why a job queue instead of processing inline:**
A CSV with 200 URLs takes ~50 minutes to process (15s per URL). HTTP requests would timeout long before that. BullMQ decouples the submission from the processing:

1. Upload CSV → API creates a job → returns `jobId` immediately
2. Worker picks up the job → processes URLs one-by-one → updates progress in Redis
3. Frontend polls `GET /api/validate/bulk/:jobId` every 2 seconds → shows live progress bar
4. When done, results are stored in the job's `returnvalue` in Redis

**Configuration:**
- Single queue named `validation`
- Sequential processing (1 URL at a time) to avoid OOM
- `attempts: 2` with `backoff: { type: 'fixed', delay: 3000 }` for transient failures
- Job data includes the full URL list; results accumulate inside the same job

### Redis (via ioredis `^5.3.2`)
In-memory data store. BullMQ's storage backend.

**What Redis stores:**
| Key type | Content |
|----------|---------|
| Job state | `waiting` → `active` → `completed` / `failed` |
| Job progress | `{ progress: 14, total: 200 }` — updated after each URL |
| Job data | The input URL list and labels |
| Job result | The complete results array (stored in `job.returnvalue`) |

**No other database is used.** Single-URL results are computed in-memory and returned directly. Only bulk results persist (in Redis, until the job is removed).

---

## File Handling

### multer `^1.4.5-lts.1`
Express middleware for handling `multipart/form-data` — specifically the CSV file upload in the bulk endpoint. Stores the uploaded file in memory (not disk) since CSVs are small.

### csv-parse `^5.5.6`
Streaming CSV parser. Reads the uploaded CSV and extracts `url` and optional `label` columns. Handles quoted fields, commas inside quotes, and BOM markers.

### csv-stringify `^6.4.6`
The inverse — converts the results array back into CSV format for the download endpoint. Columns: `url`, `college_name`, `overall_score`, `grade`, `critical_fails`, `warning_fails`, plus one column per validated field.

---

## Image Validation

### Sharp `^0.33.4`
High-performance image processing library (built on libvips). Used to validate image dimensions when browser-reported `naturalWidth`/`naturalHeight` aren't available.

**Also used for:**
- Detecting placeholder images (file size < 10KB)
- Checking minimum dimensions (hero: 400×200, gallery: 300×200)

**Image validation flow:**
1. Playwright captures `naturalWidth`/`naturalHeight` from the live DOM
2. For each image URL, the rules module does an HTTP HEAD request to check status and `Content-Length`
3. If dimensions weren't captured by Playwright, Sharp reads the image buffer to get dimensions
4. Next.js image proxy URLs (`/_next/image?url=...`) are decoded to the source URL before checking

---

## Configuration

### dotenv `^16.4.5`
Loads environment variables from `.env` into `process.env`.

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `3001` | Express server port |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection string |
| `PLAYWRIGHT_TIMEOUT_MS` | `20000` | Max time to load a college page |
| `IMAGE_CHECK_TIMEOUT_MS` | `8000` | Max time for each image HTTP HEAD check |

---

## Frontend

### Vanilla HTML + CSS + JS
Single `public/index.html` file. No framework, no build step, no bundler.

**Design system:** Claude-inspired (Anthropic's claude.ai)
- Dark mode default with warm charcoal (`#2b2a27`), terracotta accent (`#d97757`)
- Light mode with warm cream (`#f5f5f0`)
- System font stack: `-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif`
- Animated SVG score ring with cubic-bezier easing
- Responsive CSS Grid/Flexbox — works on mobile
- No external CSS frameworks, no Google Fonts, no CDN dependencies

**Why no React/Vue/Svelte:**
The UI has exactly two views (single check + bulk check) with no routing, no shared state beyond one page load, and no component reuse. A framework would add build complexity and bundle size for zero benefit.

---

## Deployment

### Docker
The `Dockerfile` uses `node:20-slim` as base, installs Chromium system dependencies, runs `npm ci --omit=dev`, installs Playwright Chromium, and copies the app code.

### Railway (recommended)
- Docker-based deployment from GitHub
- Built-in Redis plugin (one click)
- Handles Chromium dependencies via Docker
- No serverless timeout limits — long-running bulk jobs work fine

**Why not Vercel/Netlify:**
| Limitation | Impact |
|------------|--------|
| Serverless function size limit (50MB) | Chromium binary alone is ~280MB |
| Execution timeout (10s free / 60s pro) | Single URL scrape takes 15–20s |
| No persistent Redis | BullMQ job queue requires Redis |
| No long-running processes | Bulk jobs can run for 50+ minutes |

---

## Utility Functions (custom)

Shared helpers in `src/utils.js` — no external libraries:

| Function | Input → Output |
|----------|----------------|
| `parseRupees(str)` | `"₹2.53 Lakhs"` → `253000` |
| `parseLPA(str)` | `"₹12 LPA"` → `12.0` |
| `parseDurationToMonths(str)` | `"4 Years"` → `48` |
| `parseRatio(str)` | `"20.3:1"` → `20.3` |
| `parseRank(str)` | `"#12"` → `12` |
| `extractNumber(str)` | `"617 acres"` → `617` |
| `decodeNextImageUrl(src)` | Strips `/_next/image?url=` proxy prefix |
| `percentDiff(a, b)` | Returns absolute % difference between two numbers |
