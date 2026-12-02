# MARS: code integrity audit handoff (for Codex)

**Your task:** audit this repository with a fine-tooth comb for correctness, data integrity, privacy and security, and robustness. **Report first, fix second.** Produce a findings report before changing code, then fix only on a branch, with tests, as described in [Deliverables](#deliverables).

Repository: `github.com/Isaac25-lgtm/MARS` (branch `main`) · Live: `https://mars-dashboard.omodingisaac123.workers.dev` (Cloudflare Worker `mars-dashboard`) · Handoff date: 2 December 2026.

---

## 1. Ground rules (non-negotiable)

1. **eRegisters is read-only.** Never add, test or run any write to `https://eregisters.health.go.ug` (no POST/PUT/PATCH/DELETE except `POST /api/auth/login`).
2. **No real data in the repository.** The repo is **public**. Never commit eRegisters extracts, patient IDs, names, screenshots of patient pages, or credentials. Tests use synthetic data only (`test/fixtures-synthetic/`).
3. **Credentials** for the live check come from the owner as environment variables (`MARS_LIVE_USER`, `MARS_LIVE_PASS`). Never write them to a file, log or commit. If you don't have them, skip live checks and say so.
4. **Do not deploy** (`wrangler deploy`) and do not change Cloudflare variables or secrets. The owner deploys.
5. **Do not change the agreed rules** in section 3 to make a finding go away. If you believe a rule is wrong, report it as a *rule question* for the owner.
6. **Scientific boundary:** nothing may state or imply that resistance, treatment failure or recrudescence is confirmed, or call an area a "hotspot". A repeat positive "needs a look". Treat any wording that crosses this line as a finding.
7. Work on a branch (`audit/codex`), never directly on `main`. Open a pull request with the report.

## 2. What MARS is

MARS (Malaria Antimalarial Resistance Surveillance) is a Ministry of Health Uganda proof of concept. It reads **eRegisters** (DHIS2 2.43.3, the national electronic patient registers) live with each user's own eRegisters session, and shows malaria testing, patients who test positive again 7–28 days after an earlier positive, patient journeys, treatment and stock, data quality, maps, exports and an assistant ("Ask MARS"). It copies the design of the owner's MNCAH dashboard (`github.com/Isaac25-lgtm/MNCAH-DASHBOARD`).

```
Browser ── eRegisters login ──► Cloudflare Worker (deploy/cloudflare/worker.js)
                                 ├─ serves the static app (DHIS2 App Platform build)
                                 ├─ read-only allowlisted proxy to eregisters.health.go.ug, as the user
                                 └─ /ai/* → DeepSeek (only if DEEPSEEK_API_KEY is set; not set today)
App: loader (src/data) ─► engine (src/engine, pure) ─► pages, maps, exports, Ask MARS (src/ui, src/export)
```

### File map

| Area | Files | What to know |
|---|---|---|
| eRegisters IDs and result rule | `src/config/eregisters.ts`, `src/config/antimalarials.json` | Every UID MARS uses; `classifyResult()`; antimalarial product codes (38) |
| Loading | `src/data/loader.ts` | Tier 1: server counts (event analytics), HMIS 105 stock, org units. Tier 2: patient records per district (`tracker/events`), audited paging, cache use, journeys |
| Parsing | `src/data/transform.ts` | Raw events → `Test` / `Med`; analytics rows → tables; `anonId()` |
| Cache | `src/data/cache.ts` | AES-GCM, non-extractable key in IndexedDB, per-owner, 14-day expiry, shared-computer opt-out |
| Engine | `src/engine/engine.ts`, `periods.ts`, `types.ts` | All figures: testing, encounters, repeats, same-day issues, treatment, stock, facility status |
| State and shell | `src/ui/store.tsx`, `src/ui/Layout.tsx`, `src/App.tsx` | Selection, page routing, on-demand district loading ("wide" mode), config switches |
| Pages | `src/ui/pages/*.tsx` | Overview, Testing, Repeats (Positive again), Journeys, Treatment, MapPage, DataQuality, Report |
| Findings and Ask MARS | `src/ui/insights.ts`, `src/ui/Ask.tsx`, `src/ai/*` | Plain-English facts; AI text verification (`factReferences.ts`) |
| Exports | `src/export/model.ts`, `docx.ts`, `pptx.ts`, `xlsx.ts`, `ExportMenu.tsx` | One report model; writers reused from MNCAH |
| Maps | `src/ui/maps.tsx`, `src/assets/geometry.json` | District polygons from MNCAH; sub-county polygons and facility points from eRegisters |
| Gateway | `deploy/cloudflare/worker.js`, `wrangler.jsonc`, `signin.html`, `stage.py` | Allowlists, switches, AI routes, sign-in page |
| Tests | `test/*.test.ts`, `validation/mars_reference.py` | 85 tests; golden test against an independent Python reference; live test is opt-in |

## 3. Agreed rules (the specification to audit against)

| # | Rule | Where it should be implemented |
|---|---|---|
| R1 | Malaria positive = malaria **test type** (RDT, microscopy B/s, PCR) **and** a positive result. Plain `Positive` and any `Malaria: Positive – <species>` (en-dash or hyphen) count. `Negative` = negative; `Malaria: Indeterminate…` = indeterminate; blank = not recorded; anything else = unmapped. | `classifyResult`, `toTest` |
| R2 | Tests recorded under the same clinic visit (Parent Event) are **one** positive encounter. | `Engine.index` |
| R3 | "Positive again" = **consecutive** positive encounters of one person **7–28 days** apart inclusive; counted at the facility and in the month of the **second** positive. | `Engine.index`, `repeatsIn` |
| R4 | Two or more **separate visits** with malaria tests by one person on the same day = data issue, never a repeat. | `Engine.index` (`sameDay`) |
| R5 | Positivity = positive ÷ (positive + negative). Blanks are never negatives. | `Engine.testing` |
| R6 | A blank result is a data issue only when older than 7 days. | `BLANK_GRACE_DAYS` |
| R7 | Treated = an antimalarial recorded on the **same visit** (Parent Event) as the positive encounter. "Not recorded" is never "not treated". | `Engine.index`, `patients` |
| R8 | Stock: HMIS 105. A facility that did not report is "not reported", never "in stock". Days out of stock above the days in that month, or negative values, are excluded and listed. Empty "days out of stock" on a submitted report = 0 (DHIS2 does not store zeros). | `loadDataset` stock block |
| R9 | Missing data is never zero. A failed load shows "—" with a warning; a facility with no records that month is "no data". | loader, engine, pages, maps |
| R10 | Data start July 2026 (`FIRST_MONTH = 202607`). | `periods.ts`, loader |
| R11 | Patients are shown as anonymous IDs (`MARS-XXXXXXXX`). Names only when `MARS_IDENTIFIED=1` **and** the gateway allows `tracker/trackedEntities/{uid}`. Exports and Ask MARS never contain names. | `anonId`, Journeys, worker |
| R12 | Scope follows the signed-in account (data-view org units). Accounts with ≤ 2 districts load patient records at start-up; wider accounts load them per district on demand. | `loadUserScope`, `loadDataset`, store |
| R13 | Every paged pull is audited: distinct records must equal the server total; one retry; otherwise a visible warning. | `pullEvents`, `loadDistrictRecords` |
| R14 | Cache: minimal fields only, encrypted, owner-bound, wiped at sign-out, on another account, after 14 days unused; never written on a "shared computer" sign-in. Incremental load uses `updatedAfter` with a one-day overlap; totals that no longer match trigger a full reload. | `cache.ts`, `loadDistrictRecords`, `SignOut`, `signin.html` |
| R15 | Gateway: only the reads MARS uses; every write except sign-in refused; person records only in identified mode; no line-level analytics; events cannot be widened (`attributes`, `relationships`, `*`, `:all`, …). | `worker.js` |
| R16 | AI: only verified aggregate facts leave the browser; quantitative lines must be fact references; model-written numbers and resistance/failure claims are rejected. | `worker.js`, `factReferences.ts`, `Ask.tsx`, `AiList.tsx` |

## 4. Audit checklist

Go through each item, cite `file:line`, and record a finding only if you can show the problem with an input and an outcome.

### 4.1 Engine (`src/engine/engine.ts`)
- [ ] R1–R7 behave exactly as specified, including edge cases: gap exactly 7 and 28; three positives within 28 days (two pairs?); a positive whose Parent Event is missing (each test becomes its own encounter; check the same-day logic for these); RDT positive and slide negative on the same visit; the earliest test of an encounter defining its date and facility.
- [ ] `testing()` mixing patient-record facilities and server-count facilities: no double counting; `source` is correct; behaviour when a district's records failed to load.
- [ ] `facilities()`, `subunits()` and `districtOf()` with the eRegisters hierarchy (level 4 "DLG" between district and sub-county; the multi-root `__mine__` unit at level 0); facilities that appear in records but not in `units`.
- [ ] `status()` uses server visit counts even for facilities with patient records (counts can be days old). Is "no data" ever shown for a facility that has live records?
- [ ] `multiFacilityPeople()` correctness and cost (it iterates over all people per call).
- [ ] Date handling: `daysBetween()` (UTC), `monthOf()`, `dataMonths()` (uses the browser's local date), timestamps with and without time zones from eRegisters. Off-by-one at month ends?
- [ ] Rounding: `r1`/`pct` and the half-up behaviour vs the Python reference.
- [ ] Performance with about 60,000 tests and 22,000 medicines (Pader), and with 10× that: repeated `filter()` passes in `repeatsIn`, `encountersIn` and `medsIn` per render.

### 4.2 Loading (`src/data/loader.ts`, `transform.ts`)
- [ ] `pullEvents`: the total comes from page 1 only; the order is `occurredAt:asc,event:asc`. Can records be skipped silently when data are entered mid-pull? Is one retry enough? Is the warning always shown when incomplete?
- [ ] Filters: `filter=<de>:in:<values>` with values containing spaces; URL length with 38 medicine codes; codes containing `:` (none today, but check `classifyResult` and any filter for option codes with `:` — see the analytics `LIKE:Positive` workaround).
- [ ] Event-analytics counts: the `LIKE:Positive` filter on the result also matches other "…Positive…" options. Could it count non-malaria results when combined with the malaria test-type filter? Verify against `classifyResult`.
- [ ] Date bounds: `occurredAfter=2026-07-01`, `occurredBefore=<tomorrow>`. Inclusive or exclusive on DHIS2 2.43? Are events on the last day lost?
- [ ] Incremental cache path: an updated event whose test type changed away from malaria is removed (`toTest` → null → delete). Deleted events are detected only through the total check. Is the one-day `updatedAfter` overlap enough across time zones? What happens if the cache is from a previous month range?
- [ ] HMIS 105 stock: the "zeros not stored" inference (R8); facilities with values but no `ACTUAL_REPORTS`; the impossible-value rule.
- [ ] `loadUserScope`: the `patients` flag logic (programme data read and a non-empty search scope) and its fallbacks.
- [ ] Error handling: an aborted signal, intermittent 5xx (seen in testing: one counts block failed once with all requests reporting 200), and `system/info` sometimes lacking `lastAnalyticsTableSuccess`.

### 4.3 Cache and privacy (`src/data/cache.ts`, `Layout.tsx` `SignOut`, `signin.html`)
- [ ] What exactly is stored (it should be the minimal fields: event IDs, eRegisters person UIDs, facility, date, test type, result, visit link, medicine code and quantities). Is anything else persisted (localStorage, sessionStorage, service worker caches from the DHIS2 PWA build)?
- [ ] Owner binding, 14-day expiry, wipe at sign-out (and what happens if the tab is closed without signing out).
- [ ] "Shared computer" flag lifecycle (set at sign-in, removed at sign-out).
- [ ] `anonId()`: collisions, stability, and whether it can be reversed (it is a hash of the eRegisters UID; the journey page also links to eRegisters by UID by design).

### 4.4 Gateway (`deploy/cloudflare/worker.js`)
- [ ] Try to reach person details with names switched off: path variants (`/api/43/…`, trailing slashes, encoded characters, `..`, double slashes, case), query parameters (`fields`, `paging`, `skipPaging`, `filter`, `trackedEntity`, `includeDeleted`), other endpoints under allowed prefixes (`/api/me/…`, `/api/organisationUnits/…`, `/api/programs/…`, `/api/system/…`, `/api/dataStore/…`, `/api/options/…`).
- [ ] **Fixed just before handoff:** line-level analytics (`analytics/events/query`, `enrollments`, `trackedEntities`, `rawData`) and wildcard event fields (`*`, `:all`, `:owner`) were reachable. They are now refused (tests in `test/loader-gateway.test.ts`). Confirm nothing similar remains.
- [ ] Writes: everything except `POST /api/auth/login` must be 403, including `OPTIONS` tricks and method overrides (`X-HTTP-Method-Override`).
- [ ] Cookies: `Domain` stripping, sign-out clearing, redirect rewriting (open-redirect via `Location`).
- [ ] `/mars/config` and `/ai/*`: rate limiting (in-memory per isolate), `signedIn` check, body size limits, `caseLike`/`redact` coverage (anonymous IDs `MARS-…`, NIN-like values, phone numbers, dates).

### 4.5 UI correctness (`src/ui`)
- [ ] Every page with: a facility selected; a sub-county; the district; the current partial month; a quarter; a custom range with no data; a district account and a wide (national) account (`forceWide` exists in the live test; the in-browser on-demand district load has **not** been exercised).
- [ ] Numbers on screen equal the engine's (and the exports'), with no stale `useMemo` after a district load.
- [ ] Journeys: building visits from events (Parent Event grouping), medicine name resolution (`options` lookup), the same-day flag, identified mode (untested against live data), and the Open in eRegisters link (unconfirmed URL format).
- [ ] Maps: `metricValue` null rules ("no data" vs 0), class breaks with few or tied values, facility points without coordinates.
- [ ] Testing page parent comparison (a crash here was fixed: a district account does not load its region).
- [ ] Ask MARS: rule matching (place and period parsing, e.g. "last month" when the current month is partial), the resistance answer, the AI fallback path.
- [ ] Wording: no prohibited claims anywhere in the UI, exports or prompts (rule 6).

### 4.6 Tests, build and CI
- [ ] Are the golden test and the Python reference truly independent? Do they share any logic that could hide a common bug?
- [ ] Gaps: no React component tests, no test of wide mode, no test of identified mode, no export content test.
- [ ] CI: Node 20 deprecation warning in GitHub Actions; `npm ci`, typecheck, tests, build all pass today.

## 5. How to run

```bash
npm ci
npm run typecheck && npm test                     # 85 tests, synthetic data only
python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json /tmp/golden.json   # regenerate and diff
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone
python deploy/cloudflare/stage.py
cd deploy/cloudflare && npm install && npx wrangler dev --local     # http://127.0.0.1:8787 (restart after re-staging)

# optional, only with owner-provided credentials (read-only; prints aggregates and timings only):
MARS_LIVE_USER=... MARS_LIVE_PASS=... npx vitest run test/live.test.ts
MARS_LIVE_WIDE=1 MARS_LIVE_USER=... MARS_LIVE_PASS=... npx vitest run test/live.test.ts   # national-style loading path
```

The available live account is district-scoped (Pader, 51 facilities). It also holds write and user-management rights on eRegisters, which is one more reason never to send a write.

## 6. Known facts and known limitations (do not report these as new)

- Live Pader figures (2 Dec 2026): about 60,800 malaria tests, 21,370 positive, 66 people positive again within 7–28 days, antimalarial recorded for 69.8% of positive visits. Positives reconcile with HMIS 105 within 0.2% per month (July–November 2026).
- 0 people had malaria tests at more than one facility in Pader. This is a data/registration question for MoH, not a code bug, unless you find the engine miscounts it.
- A facility entered 33,480 AL stock-out days; MARS excludes and lists it (R8).
- eRegisters analytics tables can lag by days (summary counts); patient records are live.
- Facilities enter data during the day, so a load can be slightly incomplete and say so (R13).
- Not yet built: investigation/referral workflow, national cross-district repeat detection, residence-level maps, age/sex breakdowns.

## Deliverables

1. **`docs/AUDIT_REPORT.md`** on branch `audit/codex`. One table of findings, ranked by severity:
   - **Critical**: wrong figures shown as right, patient data exposed, writes possible.
   - **High**: data silently lost or miscounted under realistic conditions.
   - **Medium**: wrong in edge cases, misleading wording, missing safeguard.
   - **Low**: maintainability, performance, cosmetic.

   Each finding needs: ID, severity, `file:line`, the rule (R#) or area, how to reproduce (input → observed vs expected), and the proposed fix. Mark anything you could not verify as *unverified*. List rule questions separately.
2. **Fixes** for Critical and High findings, each with a failing test first, then the fix. Keep changes minimal; don't refactor for taste.
3. `npm run typecheck && npm test` green, and `npx d2-app-scripts build --standalone` succeeds.
4. A pull request to `main` summarising the findings fixed, the findings left for the owner, and what you could not test.
