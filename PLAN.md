# College Validator — Build Plan

## Project: findmycollege.com College Data Validator
**Spec file:** `college-validator-spec.md`
**Status:** IN PROGRESS

---

## Architecture

```
college-validator/
├── src/
│   ├── server.js        → Express app, API endpoints
│   ├── queue.js         → BullMQ + Redis worker
│   ├── scraper.js       → Playwright headless scrape
│   ├── extractor.js     → Cheerio HTML → structured fields
│   ├── scorer.js        → Weighted confidence score 0–100
│   ├── utils.js         → Shared helpers (DONE)
│   └── rules/
│       ├── index.js     → Runs all rule groups
│       ├── coreStats.js → Established year, campus, students, ratio (DONE)
│       ├── fees.js      → Fee presence, plausibility, consistency
│       ├── rankings.js  → NIRF, NAAC, ranking year
│       ├── placements.js→ Placement rate, packages
│       ├── courses.js   → Course list, duration, fees
│       ├── contact.js   → Phone, email, website, address
│       ├── images.js    → Hero + gallery HTTP + dimensions
│       └── content.js   → Description, highlights, accreditations
├── public/
│   └── index.html       → Full UI (dark/light, single+bulk tabs)
├── .env                 (DONE)
├── package.json         (DONE)
└── README.md
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | /api/validate/single | Synchronous: scrape + validate one URL |
| POST | /api/validate/bulk | Upload CSV, returns jobId |
| GET | /api/validate/bulk/:jobId | Poll progress/results |
| GET | /api/validate/bulk/:jobId/csv | Download results as CSV |

---

## Key Design Decisions

1. **No AI in validation** — pure deterministic rule engine
2. **Intra-page consistency checks are highest priority** — extract every occurrence of each field
3. **Next.js image proxy URLs must be decoded** before HTTP HEAD checks
4. **parseRupees handles all formats**: "₹2.53 Lakhs", "Rs 2,14,500", "₹73,402"
5. **Bulk mode**: sequential processing in single BullMQ job (not parallel) to avoid OOM
6. **Scoring formula**: weighted (critical=3, warning=2, info=1) × status score (pass=1.0, warn=0.5, fail=0.0)

---

## ALL FILES COMPLETE ✅

- [x] package.json
- [x] .env
- [x] src/utils.js
- [x] src/scorer.js
- [x] src/rules/coreStats.js
- [x] src/rules/fees.js
- [x] src/rules/rankings.js
- [x] src/rules/placements.js
- [x] src/rules/courses.js
- [x] src/rules/contact.js
- [x] src/rules/images.js
- [x] src/rules/content.js
- [x] src/rules/index.js
- [x] src/extractor.js
- [x] src/scraper.js
- [x] src/queue.js
- [x] src/server.js
- [x] public/index.html
- [x] README.md

---

## Frontend Design

- **Aesthetic**: Precision instrument / Data Observatory
- **Default**: Dark mode (#0f172a bg, #1e293b cards)
- **Light mode**: #f8fafc bg, #ffffff cards
- **Colors**: Green #22c55e (pass), Amber #f59e0b (warn), Red #ef4444 (fail), Blue #3b82f6 (accent)
- **Score Ring**: SVG animated stroke-dashoffset, grade in center
- **Tabs**: Single Check | Bulk Check
- **Tables**: Alternating rows, monospace values, pill badges for status

---

## Resume Instructions (if context expires)

1. Read this PLAN.md to understand current state
2. Check which files exist: `ls src/` and `ls src/rules/`
3. Continue from the first unchecked file in "Files Remaining"
4. The spec is in `college-validator-spec.md`
5. Run `npm install && npx playwright install chromium` after all files are written
