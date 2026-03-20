# College Data Validator — Claude Code Build Spec

## Project overview

Build a full-stack data validation tool for findmycollege.com. The tool scrapes live college pages, runs a deterministic rule engine against the extracted data, and returns a structured confidence score with field-level pass/warn/fail results. No AI is used in validation — all rules are pure logic.

There are two modes:
- **Single URL mode**: user pastes one college page URL, gets a result in ~15 seconds
- **Bulk mode**: user uploads a CSV of URLs, jobs are queued and processed, results are downloadable as CSV

---

## Tech stack

| Layer | Choice |
|---|---|
| Backend runtime | Node.js 20+ |
| Backend framework | Express.js |
| Job queue | BullMQ + Redis (use `ioredis`) |
| Scraper | Playwright (Chromium, headless) |
| Image validation | Native `fetch` with HTTP HEAD + `sharp` for dimensions |
| Frontend | Plain HTML + Vanilla JS (single `public/` folder served by Express) |
| Data store | None — results are returned in-memory for single, written to Redis for bulk |
| Config | `.env` file |

Do not use React, Next.js, or any frontend framework. Keep the frontend as a single `public/index.html` file with inline CSS and JS.

---

## Project structure

```
college-validator/
├── src/
│   ├── server.js              # Express app entry point
│   ├── queue.js               # BullMQ setup and worker registration
│   ├── scraper.js             # Playwright scrape → raw HTML + structured fields
│   ├── extractor.js           # Parse raw HTML → field JSON using selectors
│   ├── rules/
│   │   ├── index.js           # Runs all rule groups, returns results array
│   │   ├── coreStats.js       # Campus area, seats, faculty ratio, established year
│   │   ├── fees.js            # Fee plausibility + intra-page consistency
│   │   ├── rankings.js        # NIRF, NAAC, other rankings — range + consistency
│   │   ├── placements.js      # Placement rate, packages — consistency checks
│   │   ├── courses.js         # Course list completeness, duration, fees per course
│   │   ├── contact.js         # Phone, email, website, address format
│   │   ├── images.js          # Hero + gallery image HTTP + dimension checks
│   │   └── content.js         # Description length, highlights count, accreditations
│   ├── scorer.js              # Weighted confidence score 0–100
│   └── utils.js               # Shared helpers (parse rupees, parse ratio, etc.)
├── public/
│   └── index.html             # Full UI — single file, inline CSS + JS
├── .env
├── package.json
└── README.md
```

---

## Environment variables (.env)

```
PORT=3001
REDIS_URL=redis://localhost:6379
PLAYWRIGHT_TIMEOUT_MS=20000
IMAGE_CHECK_TIMEOUT_MS=8000
```

---

## API endpoints

### POST /api/validate/single
Request body:
```json
{ "url": "https://findmycollege.com/colleges/..." }
```
Response: full validation result object (see Result schema below). Synchronous — waits for scrape + validation to complete.

### POST /api/validate/bulk
Request body: `multipart/form-data` with a `file` field containing a CSV. CSV must have a column named `url`. Optionally a `label` column.
Response:
```json
{ "jobId": "bulk-1234567890" }
```
Starts a BullMQ job. Poll `/api/validate/bulk/:jobId` for progress.

### GET /api/validate/bulk/:jobId
Response while running:
```json
{ "status": "running", "progress": 14, "total": 200 }
```
Response when done:
```json
{ "status": "done", "results": [ ...array of result objects... ] }
```

### GET /api/validate/bulk/:jobId/csv
Streams the results as a downloadable CSV file. Columns: url, college_name, overall_score, critical_fails, warning_fails, [one column per field showing pass/warn/fail].

---

## Scraper (src/scraper.js)

Use Playwright with `chromium.launch({ headless: true })`. Set a timeout of `PLAYWRIGHT_TIMEOUT_MS`.

Load the URL, wait for `networkidle`, then extract the raw HTML with `page.content()`.

Also collect images directly from the page:
```js
const images = await page.evaluate(() =>
  [...document.querySelectorAll('img')].map(i => ({
    src: i.src,
    naturalWidth: i.naturalWidth,
    naturalHeight: i.naturalHeight,
    alt: i.alt
  }))
);
```

Close the page and browser after extraction.

Return:
```js
{ html: string, images: array, url: string, scrapedAt: ISO timestamp }
```

---

## Extractor (src/extractor.js)

Use `cheerio` to parse the HTML. Extract every field into a structured JSON object.

The target site is a Next.js app. Data is rendered server-side so cheerio works fine — no need to re-run JS.

### Selector strategy

The page has a specific structure. Use the following extraction logic:

**College name**: `h1` — first `<h1>` on the page, strip HTML.

**Location / City / State**: Look for text near the location icon. The page renders `Chennai, Tamil Nadu` as plain text next to a location img. Extract the text node adjacent to `img[src*="distance.png"]`. Split on comma to get city and state.

**Established year**: Look inside the overview table — find `<td>` or `<th>` containing "Established" and take the adjacent value cell. Also appears in the key highlights table under "Establishment Year".

**Campus area**: Find cells containing "Campus Area" or "Campus Size" — extract numeric value + unit. Parse to a number (strip "acres", "Acres", "approximately", "~").

**Total students**: Find "Total Students" in the overview table. Note: may also appear as "Total Seat" in the quick-stats bar. Extract both occurrences and store as `totalStudentsOverview` and `totalStudentsStats` for consistency checking.

**Faculty members / ratio**: Find "Faculty Members" and "Faculty:Student Ratio" in the overview table.

**NIRF rank**: The page has a rankings section with multiple NIRF rows. Extract ALL NIRF rank values — there will be multiple (Engineering, Overall, Innovation, Management, Research). Store as an array: `[{ category: "Overall", rank: 1, year: 2024 }, ...]`. Use regex `/#(\d+)/` on the text content of ranking cards.

**NAAC grade**: Find "NAAC Grade" in key highlights table. Extract the grade letter (A++, A+, A, B++, etc.).

**Accreditations**: The accreditation badges show text like "All India Council for Technical Education (AICTE)". Extract all accreditation names as an array.

**Fees (per course)**: The courses section shows cards with "First Year Fees ₹X.XX Lakhs". Extract each course block as:
```js
{
  name: string,
  duration: string,  // e.g. "4 Years", "8 Months"
  fees: number|null, // in rupees, null if not shown
  ranking: string|null
}
```
Also extract the fee structure table rows (Course | Duration | Annual Fee | Eligibility) separately as `feeTableRows`.

**Placement data**: Extract from the placement section:
```js
{
  placementTable: [{ year, placementRate, highestPackage, averagePackage, medianPackage, companiesVisited }],
  heroPlacementRate: string|null,   // from any summary text e.g. "85%"
  heroAveragePackage: string|null,
  heroHighestPackage: string|null
}
```
Note: the page renders placement stats in both a table AND in a prose summary above it, AND in FAQ answers. Extract all occurrences.

**Contact**:
- Address: text near `img[src*="location_black.png"]`
- Phone: text near `img[src*="call_black.png"]`
- Website: text or href near `img[src*="language_black.png"]`

**Hero image**: `img[alt*="-image"]` or the first large image above the fold. Get its `src`. Strip the Next.js image proxy prefix: `/_next/image?url=` — decode the actual URL from the `url=` query param.

**Gallery images**: Images inside the gallery section (look for "Campus Gallery" heading). Extract their actual source URLs (decode from Next.js proxy).

**Description**: The "More About" section prose text. Extract all paragraph text, concatenated. Strip "READ MORE" suffix.

**Key highlights table**: The full table under "Key Highlights" heading. Store as key-value pairs.

**College type**: Look for "Type" in key highlights. Value will be something like "Government Autonomous Institute".

**Affiliated to**: "Affiliated To" in key highlights.

**Approved by**: "Approved By" in key highlights.

**Courses offered count**: Count the number of course cards rendered.

---

## Rule engine (src/rules/index.js)

Run all rule groups against the extracted fields object. Each rule group returns an array of result objects.

Each result object shape:
```js
{
  field: string,          // human-readable field name
  value: any,             // the extracted value(s)
  status: 'pass' | 'warn' | 'fail',
  severity: 'critical' | 'warning' | 'info',
  message: string         // plain English, one sentence, explains what's wrong (or "Looks good" if pass)
}
```

Collect all results from all rule groups into one flat array. Pass to scorer.

---

## Rule definitions

### src/rules/coreStats.js

**Established year**
- severity: info
- fail if: missing or empty
- fail if: value < 1800 or value > current year
- warn if: value > 2023 (very recently established, likely placeholder)
- message examples: "Established year 2089 is in the future.", "Established year missing."

**Campus area**
- severity: warning
- fail if: missing
- fail if: parsed number === 0
- fail if: value < 1 (acres)
- fail if: value > 10000 (acres)
- warn if: value < 5 (very small, likely wrong unit — e.g. sq km instead of acres)
- message: "Campus area of 0.5 acres is implausibly small for a college."

**Total students (plausibility)**
- severity: critical
- fail if: missing
- fail if: value < 50
- fail if: value > 100000
- message: "Total students value of 3 is implausibly low."

**Total students (intra-page consistency)**
- severity: critical
- Only run if BOTH `totalStudentsOverview` and `totalStudentsStats` were extracted
- fail if: the two values differ by more than 20%
- message: "Total students shown as 1,121 in one section and 8,400 in another — values are inconsistent."

**Faculty:student ratio**
- severity: warning
- fail if: missing or not in ratio format
- Parse ratio string like "20.3:1" or "1:15" — normalise to students-per-faculty
- fail if: students-per-faculty < 1 or > 200
- warn if: students-per-faculty > 100 (likely inverted or wrong)
- message: "Faculty:student ratio of 500:1 is implausible."

**College type**
- severity: info
- warn if: missing
- warn if: value is not one of: Government, Private, Deemed, Autonomous, Government Autonomous, Private Unaided, Deemed to be University

### src/rules/fees.js

**Course fees — presence**
- severity: critical
- fail if: no courses have a fee value at all (all null)
- warn if: some courses have fees and some don't (partial)
- message: "No fee information found for any course."

**Course fees — plausibility (per course)**
- severity: critical
- For each course that has a fee:
  - fail if: fee < 5000 (₹5,000)
  - fail if: fee > 5000000 (₹50,00,000)
  - warn if: fee < 15000 and college type is Private (suspiciously low)
  - warn if: fee > 3000000 and college type is Government
- message: "B.Tech annual fee of ₹200 is implausibly low. Minimum expected: ₹5,000."

**Fee consistency — course card vs fee table**
- severity: warning
- For each course that appears in BOTH the course card AND the fee table, compare fees
- fail if: the two values differ by more than 15%
- message: "B.Tech fee shows ₹2,53,000 in the course card but ₹2,14,500 in the fee table — inconsistent."

### src/rules/rankings.js

**NIRF rank — plausibility**
- severity: critical
- For each NIRF rank entry:
  - fail if: rank < 1 or rank > 1000
  - warn if: rank > 500 and category is "Overall" for a college that appears to be a premium institution (has "IIT", "IIM", "NIT", "AIIMS" in name)
- message: "NIRF Overall rank of 0 is invalid."

**NIRF rank — intra-page consistency**
- severity: critical
- If the same NIRF category appears more than once with different values:
  - fail if: values differ
- message: "NIRF Engineering rank shown as both #1 and #12 on the same page."

**NAAC grade — valid value**
- severity: critical
- fail if: present but not one of: A++, A+, A, B++, B+, B, C, D, F
- warn if: missing entirely (not all colleges are accredited, so warn not fail)
- message: "NAAC grade 'Grade B NAAC' is not a recognised format. Expected: A++, A+, A, etc."

**Rankings year**
- severity: info
- warn if: any ranking year is more than 3 years before current year (stale data)
- message: "QS ranking shown is from 2019, which is more than 3 years old."

### src/rules/placements.js

**Placement rate — plausibility**
- severity: warning
- fail if: any placement rate value > 100% or < 0%
- warn if: any value is exactly 100% (uncommon, likely rounded/incorrect)
- message: "Placement rate of 120% is invalid."

**Placement rate — intra-page consistency**
- severity: critical
- Collect all placement rate values found across: table, prose summary, FAQ answers
- fail if: any two values differ by more than 10 percentage points
- message: "Placement rate shown as 85% in one section and 100% in the FAQ — values differ by 15 points."

**Average package — plausibility**
- severity: warning
- Parse all LPA values (₹ X LPA or Rs X LPA) to a number
- fail if: any value < 1 LPA or > 200 LPA
- message: "Average package of ₹500 LPA is implausibly high."

**Average package — intra-page consistency**
- severity: critical
- Collect all average package values found on the page
- fail if: max value / min value > 2 (i.e. values differ by more than 2x)
- message: "Average package shown as ₹12 LPA in placement table but ₹53 LPA in FAQ — values are inconsistent."

**Highest package — plausibility**
- severity: warning
- fail if: highest < average package (logically impossible)
- message: "Highest package (₹10 LPA) cannot be less than average package (₹12 LPA)."

### src/rules/courses.js

**Courses present**
- severity: critical
- fail if: zero courses extracted
- message: "No courses found on the page."

**Course name**
- severity: warning
- For each course: fail if name is empty or fewer than 3 characters

**Course duration**
- severity: warning
- For each course that has a duration:
  - Parse to number + unit. Accepted units: Years, Months
  - Convert to months for comparison
  - fail if: duration < 3 months
  - fail if: duration > 84 months (7 years)
  - warn if: duration is a round number with no unit (e.g. just "4")
- message: "Course duration '8' has no unit — should be '8 Months' or '8 Years'."

**Course fees completeness**
- severity: warning
- warn if: more than 30% of courses have no fee listed
- message: "6 out of 11 courses have no fee information."

### src/rules/contact.js

**Phone number**
- severity: info
- warn if: missing
- Strip all non-digits. After stripping country code (91) and leading 0:
  - fail if: length != 10
  - fail if: starts with 0, 1, or 2 (invalid Indian mobile/landline prefix after stripping)
- message: "Phone number '044-225' has only 7 digits after formatting."

**Website URL**
- severity: info
- warn if: missing
- fail if: does not start with http:// or https://
- fail if: does not contain a dot
- message: "Website URL 'iitm.ac' is missing the protocol (https://)."

**Address**
- severity: info
- warn if: missing
- warn if: length < 20 characters (too short to be a real address)
- warn if: no PIN code found (6-digit number) in the address string
- message: "Address is missing a 6-digit PIN code."

**State**
- severity: info
- warn if: extracted state is not in the list of 28 Indian states + 8 UTs
- Valid values: Andhra Pradesh, Arunachal Pradesh, Assam, Bihar, Chhattisgarh, Goa, Gujarat, Haryana, Himachal Pradesh, Jharkhand, Karnataka, Kerala, Madhya Pradesh, Maharashtra, Manipur, Meghalaya, Mizoram, Nagaland, Odisha, Punjab, Rajasthan, Sikkim, Tamil Nadu, Telangana, Tripura, Uttar Pradesh, Uttarakhand, West Bengal, Andaman and Nicobar Islands, Chandigarh, Dadra and Nagar Haveli and Daman and Diu, Delhi, Jammu and Kashmir, Ladakh, Lakshadweep, Puducherry
- message: "State 'TN' is not a recognised Indian state name."

### src/rules/images.js

This rule group is async. Use `Promise.allSettled` to check all images concurrently with a timeout of `IMAGE_CHECK_TIMEOUT_MS`.

**Hero image — presence**
- severity: critical
- fail if: no hero image URL extracted
- message: "No hero image found on the page."

**Hero image — HTTP status**
- severity: critical
- Do a `fetch(url, { method: 'HEAD' })` with a timeout
- fail if: response status >= 400
- message: "Hero image URL returns HTTP 404."

**Hero image — dimensions**
- severity: critical
- If naturalWidth and naturalHeight were captured from the browser:
  - fail if: width < 400 or height < 200
  - warn if: width < 800 or height < 400
- message: "Hero image is only 120×80px — too small, will appear pixelated."

**Hero image — file size (optional)**
- severity: warning
- Check `Content-Length` header from HEAD request
- warn if: Content-Length < 10240 (10KB) — likely a placeholder or broken image
- message: "Hero image is only 2KB — likely a placeholder or corrupted file."

**Gallery images — presence**
- severity: warning
- warn if: fewer than 3 gallery images found
- message: "Only 1 gallery image found. Recommend at least 3."

**Gallery images — HTTP status**
- severity: warning
- For each gallery image: fail if HTTP status >= 400
- message: "Gallery image 3 returns HTTP 404."

**Gallery images — dimensions**
- severity: warning
- warn if: any gallery image is smaller than 300×200px
- message: "Gallery image 2 is only 100×100px — too small."

**Logo image**
- severity: info
- warn if: no logo image found (look for img with alt containing "logo")
- message: "No college logo image found."

**Images that are logos used as photos**
- severity: warning
- If any gallery image alt text contains "logo" or "logo-image" — it is likely the logo mistakenly added to the gallery
- warn in that case
- message: "Gallery image 2 appears to be the college logo, not a campus photo."

### src/rules/content.js

**Description — presence**
- severity: critical
- fail if: description is empty or missing
- message: "College description is empty."

**Description — length**
- severity: warning
- fail if: length < 100 characters
- warn if: length < 300 characters
- message: "Description is only 45 characters — too short for meaningful content or SEO."

**Description — placeholder text**
- severity: critical
- fail if: description contains any of: "lorem ipsum", "placeholder", "coming soon", "to be updated", "n/a", "tbd"
- message: "Description contains placeholder text 'Coming soon'."

**Key highlights — presence**
- severity: warning
- fail if: highlights table is empty or missing
- message: "Key highlights section is missing."

**Key highlights — count**
- severity: warning
- warn if: fewer than 5 key highlight rows
- message: "Only 2 key highlights found. Recommend at least 5."

**Key highlights — required fields**
- severity: warning
- warn if any of these are missing from highlights: Establishment Year, Campus Size, Type, NAAC Grade, Website
- message: "Key highlights is missing 'NAAC Grade'."

**Accreditations — presence**
- severity: warning
- warn if: no accreditations found
- message: "No accreditations or approvals found on the page."

**College name — length**
- severity: info
- fail if: college name is empty
- fail if: college name < 5 characters
- warn if: college name > 200 characters
- message: "College name is empty."

---

## Scorer (src/scorer.js)

Input: array of result objects from all rule groups.

Severity weights:
- critical: 3
- warning: 2
- info: 1

Status scores:
- pass: 1.0
- warn: 0.5
- fail: 0.0

Formula:
```
weightedScore = sum(weight[severity] × statusScore[status]) for all results
maxPossible   = sum(weight[severity]) for all results
overallScore  = round((weightedScore / maxPossible) × 100)
```

Also compute:
- `criticalFails`: count of results with severity=critical and status=fail
- `warningFails`: count of results with severity=warning and status=fail OR warn
- `passCount`: count of status=pass
- `totalFields`: total result count

Return:
```js
{
  overallScore: number,       // 0–100
  grade: string,              // A (90+), B (75+), C (60+), D (45+), F (<45)
  criticalFails: number,
  warningFails: number,
  passCount: number,
  totalFields: number,
  results: array              // the full results array, sorted: fails first, warns second, passes last
}
```

---

## Utils (src/utils.js)

Implement these shared helpers:

**parseRupees(str)**: converts "₹2.53 Lakhs", "Rs 2,14,500", "2.53 lakhs", "214500" → integer in rupees. Return null if unparseable.

**parseLPA(str)**: converts "₹12 LPA", "Rs 22 LPA", "53.2 LPA" → float. Return null if unparseable.

**parseDurationToMonths(str)**: converts "4 Years" → 48, "8 Months" → 8, "2 years" → 24. Return null if unparseable.

**parseRatio(str)**: converts "20.3:1" → 20.3 (students per faculty), "1:15" → 0.067. Detect which side is larger to infer direction. Return the students-per-faculty float.

**parseRank(str)**: converts "#1", "1st", "1", "#12" → integer. Return null if unparseable.

**extractNumber(str)**: strips all non-numeric characters (except decimal point) and returns a float. e.g. "617 acres" → 617, "~630" → 630.

**decodeNextImageUrl(src)**: if src starts with `/_next/image?url=`, decode the `url` query parameter and return the actual image URL. Otherwise return src as-is.

**percentDiff(a, b)**: returns absolute percentage difference between two numbers: `Math.abs(a - b) / ((a + b) / 2) * 100`.

---

## Queue (src/queue.js)

Use BullMQ. Create one queue named `validation`.

Worker processes one URL at a time per job (for bulk, the job contains all URLs but processes them sequentially with progress updates — don't spawn one job per URL to avoid Redis overhead on large lists).

Worker logic:
```
for each url in job.data.urls:
  scrape url
  extract fields
  run rules
  run scorer
  push result to job.data.results
  update job progress
```

Store completed results in the job itself (accessible via `job.returnvalue`). BullMQ keeps jobs in Redis until explicitly removed.

Set job options: `attempts: 2`, `backoff: { type: 'fixed', delay: 3000 }`.

---

## Frontend (public/index.html)

Single HTML file. No build step. Served statically by Express.

### Layout

Two tabs at the top: **Single check** and **Bulk check**.

### Single check tab

- URL input field (full width)
- "Run check" button
- Loading state: spinner with step labels ("Scraping page…", "Extracting fields…", "Running rules…", "Scoring…")
- Results section (hidden until complete):
  - Score ring (SVG, animated on load) showing 0–100 with colour: green ≥75, amber 45–74, red <45
  - Grade badge (A/B/C/D/F)
  - Summary row: X passed, Y warnings, Z critical fails
  - Field results table:
    - Columns: Field | Value | Status | Severity | Message
    - Sorted: fails first, warns second, passes last
    - Status uses colour-coded pills: red=fail, amber=warn, green=pass
    - Severity shown as a small tag: critical / warning / info
    - Rows are collapsible groups by severity (Critical issues, Warnings, Passed)
  - Timestamp and URL shown at top of results

### Bulk check tab

- File upload input — accepts `.csv` only
- "Start bulk validation" button
- Progress bar (updates via polling `/api/validate/bulk/:jobId` every 2 seconds)
- Progress label: "Processing 14 of 200 URLs…"
- When complete: summary table showing all URLs with their score and critical fail count
- "Download CSV" button that hits `/api/validate/bulk/:jobId/csv`

### Design

- Clean, minimal, professional
- Dark sidebar or top nav showing the two tabs
- Font: system-ui or similar — no Google Fonts dependency
- Colour palette: white background, #1a1a2e dark nav, green #22c55e pass, amber #f59e0b warn, red #ef4444 fail, blue #3b82f6 accent
- Mobile-responsive using CSS grid/flex
- No external CSS frameworks

---

## Express server (src/server.js)

```js
app.use(express.json())
app.use(express.static('public'))

app.post('/api/validate/single', async (req, res) => {
  // validate URL param
  // scrape → extract → rules → score
  // return result
})

app.post('/api/validate/bulk', upload.single('file'), async (req, res) => {
  // parse CSV
  // create BullMQ job
  // return { jobId }
})

app.get('/api/validate/bulk/:jobId', async (req, res) => {
  // get job from queue
  // return progress or results
})

app.get('/api/validate/bulk/:jobId/csv', async (req, res) => {
  // stream CSV of results
})
```

Use `multer` for file upload. Use `csv-parse` to parse CSV. Use `json2csv` or manual CSV string builder for the download endpoint.

Add basic error handling middleware. Return `{ error: string }` with appropriate HTTP status on failures.

---

## Result schema (full)

```js
{
  url: string,
  collegeName: string,
  scrapedAt: string,           // ISO timestamp
  overallScore: number,        // 0–100
  grade: string,               // A/B/C/D/F
  criticalFails: number,
  warningFails: number,
  passCount: number,
  totalFields: number,
  results: [
    {
      field: string,
      value: any,
      status: 'pass' | 'warn' | 'fail',
      severity: 'critical' | 'warning' | 'info',
      message: string
    }
  ]
}
```

---

## package.json dependencies

```json
{
  "dependencies": {
    "express": "^4.18.2",
    "playwright": "^1.44.0",
    "cheerio": "^1.0.0",
    "bullmq": "^5.7.0",
    "ioredis": "^5.3.2",
    "multer": "^1.4.5",
    "csv-parse": "^5.5.6",
    "sharp": "^0.33.4",
    "dotenv": "^16.4.5"
  }
}
```

Run `npx playwright install chromium` after `npm install`.

---

## README.md content

```
# College Data Validator

## Setup

1. Install dependencies: npm install
2. Install Playwright browser: npx playwright install chromium
3. Start Redis: redis-server (or use Docker: docker run -p 6379:6379 redis)
4. Copy .env.example to .env
5. Start server: node src/server.js

## Usage

Open http://localhost:3001

Single mode: paste any findmycollege.com college URL and click Run check.
Bulk mode: upload a CSV with a `url` column. Download results when complete.

## CSV format for bulk

url,label
https://findmycollege.com/colleges/iit-madras...,IIT Madras
https://findmycollege.com/colleges/iit-bombay...,IIT Bombay
```

---

## Important implementation notes for Claude Code

1. **Intra-page consistency checks are the highest-priority rules**. The IIT Madras page shows total students as 1,121 in one place and 8,400 in another. Fees appear as ₹2.53L in the course card and ₹2,14,500 in the table. Placement rate is 85%, 95%, and 100% in three different places. These are the bugs that matter most — always extract every occurrence of a field, not just the first one.

2. **Next.js image proxy URLs must be decoded**. All images on the site are served via `/_next/image?url=ENCODED_URL&w=...&q=...`. When validating images, decode the actual URL from the `url` query parameter before doing HTTP HEAD checks — otherwise you're checking the CDN proxy, not the source.

3. **Parse rupees carefully**. The site uses multiple formats: "₹2.53 Lakhs", "Rs 2,14,500", "₹73,402", "₹14,000". The parseRupees utility must handle all of these. 1 Lakh = 100,000.

4. **Do not hardcode selectors too tightly**. The site is Next.js — class names may be hashed and change on deploy. Prefer semantic selectors: heading text content, nearby text patterns, table structure, alt text on images.

5. **Playwright timeout handling**: wrap the scrape in a try/catch. If scrape times out or fails, return a result with `overallScore: 0` and a single fail result: `{ field: "Page load", status: "fail", severity: "critical", message: "Page could not be loaded within timeout." }`.

6. **Bulk mode concurrency**: process URLs sequentially within a single job (not in parallel). The Playwright browser is memory-heavy — launching multiple instances simultaneously on a single server will cause OOM errors.

7. **The scoring is weighted, not averaged**. A page with 5 passing info fields and 2 failing critical fields should score poorly, not well. Ensure the weight formula is applied correctly.
