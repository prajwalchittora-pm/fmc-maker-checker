# College Data Validator

A full-stack data validation tool for findmycollege.com. Scrapes live college pages, runs a deterministic rule engine, and returns a structured confidence score with field-level pass/warn/fail results.

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Install Playwright Chromium browser
npx playwright install chromium

# 3. Start Redis (Docker is easiest)
docker run -d -p 6379:6379 redis

# 4. Copy env file
cp .env .env.local  # edit if needed (ports, Redis URL)

# 5. Start the server
node src/server.js
```

Open http://localhost:3001

---

## Usage

### Single Mode
Paste any `findmycollege.com` college URL → click **Run Check** → get results in ~15–20s.

### Bulk Mode
Upload a CSV with a `url` column (optional `label` column) → click **Start Bulk Validation** → watch progress → download results as CSV when done.

**CSV format:**
```csv
url,label
https://findmycollege.com/colleges/iit-madras...,IIT Madras
https://findmycollege.com/colleges/iit-bombay...,IIT Bombay
```

---

## API

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/validate/single` | Validate one URL (body: `{ url }`) |
| POST | `/api/validate/bulk` | Upload CSV, returns `{ jobId }` |
| GET | `/api/validate/bulk/:jobId` | Poll progress / get results |
| GET | `/api/validate/bulk/:jobId/csv` | Download results as CSV |

---

## Scoring

- **Critical** rules weight 3×, **Warning** 2×, **Info** 1×
- Each field scores: pass=1.0, warn=0.5, fail=0.0
- Overall score = weighted average × 100 (0–100)
- Grades: A (90+), B (75+), C (60+), D (45+), F (<45)

---

## Rule Categories

| Category | Rules |
|----------|-------|
| Core Stats | Established year, campus area, total students, faculty ratio, college type |
| Fees | Fee presence, plausibility per course, card vs table consistency |
| Rankings | NIRF rank plausibility, intra-page consistency, NAAC grade, stale data |
| Placements | Rate plausibility & consistency, avg/highest package checks |
| Courses | Course presence, name, duration, fees completeness |
| Contact | Phone format, website URL, address, state validation |
| Images | Hero image HTTP + dimensions, gallery presence, logo detection |
| Content | Description length/placeholder, key highlights, accreditations |

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | HTTP server port |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection URL |
| `PLAYWRIGHT_TIMEOUT_MS` | `20000` | Page load timeout |
| `IMAGE_CHECK_TIMEOUT_MS` | `8000` | Image HTTP check timeout |
