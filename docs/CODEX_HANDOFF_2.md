# MARS: second handoff for Codex (review follow-ups, close remaining findings)

**Read first:** `docs/CODEX_AUDIT_HANDOFF.md` (ground rules, rules R1–R16, file map) and `docs/AUDIT_REPORT.md` (your audit, plus the "Follow-up after live verification" section). Everything in section 1 of the first handoff still applies: read-only to eRegisters, a public repository with no real data or credentials, no deploying, no changing agreed rules, and no resistance or treatment-failure claims.

Repository `github.com/Isaac25-lgtm/MARS` · Live `https://mars-dashboard.omodingisaac123.workers.dev` · Date 3 December 2026.

---

## 1. Where things stand

| Item | State |
|---|---|
| PR #1 (`audit/codex`) | Open, CI green. It contains your audit fixes plus the follow-up commits below. **The live site runs `audit/codex` at `8a57a8a`.** |
| Your C1–C5, H2–H6 fixes | Kept as you wrote them. Verified live (Pader account, read-only). |
| Your H1 fix | **Replaced** (see 2.1). |
| M3, M4 | Fixed (see 2.2). |
| New feature | Line-list filter by test type (see 2.3). |
| Still open | M1, M2, M5, M6, L1, L2, rule questions |

**Branching:** if PR #1 has been merged when you start, branch from `main`. Otherwise branch from `audit/codex`. Name the branch `codex/followups` and open a PR against the branch you started from.

## 2. What changed after your audit, to review critically

### 2.1 H1 replaced: event counts use exact filters (commit `f17e86a`)
Your fix grouped event aggregates by the test-type and result data elements (as `dimension`). **Live eRegisters (DHIS2 2.43.3) answers that with HTTP 500** (`could not initialize proxy [org.hisp.dhis.option.OptionSet#…] - no Session`), so every summary count was unavailable. This is a server defect whenever an option-set data element is used as an aggregate *dimension*. It isn't related to row limits.

Replacement (`src/data/loader.ts`, counts block): one filtered query per test method and result, summed:

```
filter=<lab>.<testType>:EQ:<Malaria Test RDT | Malaria Test Microscopy Bs | Malaria DNA PCR>
  + nothing                              → tests (and rdt / bs / pcr)
  + <lab>.<result>:EQ:Positive           → pos  (and posRdt / posBs)
  + <lab>.<result>:LIKE:Positive –       → pos  (species options, en-dash in option codes)
  + <lab>.<result>:EQ:Negative           → neg  (and negRdt / negBs)
```

- Live totals (Pader, Jul–Nov): RDT 18,701 + 7, microscopy 4 + 870 = 19,582 positives, identical to the earlier broad match. Server counts match records within a few events (July: 6,243 vs 6,244).
- Gateway (`deploy/cloudflare/worker.js`, `labFilters`): `filter` is allowed only on the laboratory-stage event aggregate, only with these exact values, exactly one test-type filter and at most one result filter. The option-set dimensions are no longer accepted. The App Platform may comma-join array parameters, so both forms are handled.
- Tests: `test/audit-regressions.test.ts` (mock upstream returns 500 for option-set dimensions and answers filters, including an "Other: Positive" trap) and `test/loader-gateway.test.ts` (allowed and refused filter shapes).

**Review:** Is the `LIKE:Positive –` match exactly equivalent to `classifyResult` for every option in the live result option set (`jTg4VGQA2hn`: `Positive`, `Negative`, five `Malaria: Positive – …` species options, `Malaria: Indeterminate / Repeat required`, plus non-malaria options such as `Occult Blood: Negative`)? `classifyResult` also accepts a hyphen variant ("Positive - …"); event values are option **codes**, which use the en-dash, so the hyphen query was dropped. Confirm or challenge that. Also check the partition-on-409 fallback still threads the filters correctly.

### 2.2 M3 and M4 (commit `f17e86a`)
- `src/engine/periods.ts`: `kampalaDay()` (UTC+3, no daylight saving) drives `dataMonths()` and the loader's `today`. Check every remaining place that derives a date from the browser clock (`new Date()`, `toISOString()`, `toLocaleString`) and whether any disagree near midnight Kampala time.
- `customPeriod()` marks a range that reaches the current month as partial, "(to date)".
- `src/ui/Ask.tsx`: `NO_PERIOD` makes "last month" or "last quarter" answer "no data" when that period isn't loaded. Verify there's no other branch that silently substitutes a period.
- `src/ui/insights.ts`: "% of positive visits" (M4).

### 2.3 New feature: line-list filter by test type (commit `8a57a8a`)
Programme request: sieve clients between B/s (microscopy) and RDT, because microscopy clients are of most interest (an RDT can stay positive after cure).
- `src/ui/insights.ts`: `TestFilter` = `all | bs | bsRepeat | rdt`; `matchesTest()`; `testFilterCounts()` (distinct people).
  - `bs` = a slide positive at either visit of the pair.
  - `bsRepeat` = the second positive includes a slide.
  - `rdt` = every test in both encounters is an RDT. PCR counts as neither B/s nor RDT-only.
- Shared state `st.testFilter` (`src/ui/store.tsx`), dropdown `TestFilterSelect` (`src/ui/common.tsx`), used by `Repeats.tsx` (table) and `Journeys.tsx` (list).
- Exports (`src/export/model.ts`): columns "Test at first positive", "Test at repeat", "Microscopy (B/s) client".
- Live Pader: all 66 · B/s 3 · B/s at repeat 2 · RDT only 63.

**Review:**
- Behaviour when a person has several pairs with different tests (the journeys list includes the person if any pair matches; the "times" count uses only the matching pairs).
- The selected journey when the filter removes it.
- Counts (people) vs table rows (pairs) wording.
- Whether "RDT only" should exclude PCR (it does: PCR is neither).
- Add a test for a mixed-pair person.

## 3. Remaining findings to work on

Use your original IDs. For each, fix it if you can do so without a rule decision. Otherwise write the options for the owner in the report.

| ID | What to do |
|---|---|
| **M1** | Make the journey timeline use the engine's encounter dates and repeat decisions (`Engine.encounters`, `repeats`, `sameDay`) instead of recomputing them, and mark same-day separate visits explicitly. The canonical date for an encounter that spans dates is a **rule question** (see 4). Implement one rule consistently, behind a single helper, and state which. |
| **M2** | Cardinality-only reconciliation. Evaluate whether eRegisters can return event IDs cheaply (`fields=event`, paged) for an ID-set reconciliation after an incremental sync, and what it costs at Pader scale (about 61,000 lab and 22,000 medicine events). Recommend; implement only if cost is acceptable. |
| **M5** | Facility "using eRegisters" status relies on analytics visit counts, which lag by days. Label it as such in the UI, or derive "active" from live records where patient records are loaded (live records already exist for lab events). |
| **M6** | `patients` flag and identified mode across differently scoped accounts. No staging instance is available: write the permission matrix as tests with synthetic `me` payloads (data-view only, capture only, search only, facility-only, multi-district, national) and make the logic explicit. |
| **L1** | Pre-index encounters, repeats and medicines by facility and month, so per-facility tables don't rescan everything. Keep results identical: the golden test must still pass. |
| **L2** | Update GitHub Actions to versions that run on Node 24 (the Node 20 runner deprecation warning), and add a synthetic browser smoke test if it can run in CI without credentials. |

## 4. Rule questions (do not decide; list options and consequences)

1. **R2–R4:** when one Parent Event spans dates or facilities: the earliest malaria test, the earliest positive test, or the visit's own date and facility?
2. **R8:** a valid stock-out value with no HMIS 105 submission indicator: accept as reported for that commodity?
3. **R12:** how data-view, capture and Tracker-search scopes combine for facility-only and mixed-role accounts.
4. **New (2.3):** should B/s status consider only the repeat visit by default (`bsRepeat`) rather than either visit (`bs`)? It's currently user-selectable, defaulting to "All clients".

## 5. Live constraints learned on eRegisters (2 Dec 2026). Code must respect these

- **Never use an option-set data element as an analytics `dimension`** on DHIS2 2.43.3: HTTP 500. Use exact `filter`s.
- A filter value containing `:` breaks DHIS2 filter syntax. The species option codes contain `:`, hence the `LIKE:Positive –` match.
- Event values are option **codes**. Result codes use an en-dash (`Malaria: Positive – Plasmodium falciparum`); names use a hyphen.
- Medicines are stored as product codes (`M04A03501A730E` = artemether/lumefantrine 20/120), resolved via option set `Fm205YyFeRg`.
- Analytics tables can lag by days (`system/info.lastAnalyticsTableSuccess`, sometimes missing). Tracker events are live, and totals change mid-pull during working hours.
- `analytics/events/aggregate` responses are capped (10,000 rows); your 409 partition fallback stays.
- In Pader no person has malaria tests at more than one facility (a registration-practice question, not a bug).

## 6. How to verify

```bash
npm ci && npm run typecheck && npm test          # 101 tests on audit/codex at 8a57a8a
python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json /tmp/golden.json
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone
# live, only if the owner provides credentials as environment variables (read-only; aggregates only):
MARS_LIVE_USER=... MARS_LIVE_PASS=... npx vitest run test/live.test.ts                    # district mode: expect 0 failed requests, 0 warnings
MARS_LIVE_WIDE=1 MARS_LIVE_USER=... MARS_LIVE_PASS=... npx vitest run test/live.test.ts   # wide mode: summary counts only
```

If you change anything in the loader or gateway and cannot run the live test, say so explicitly in the PR. The H1 regression happened exactly that way.

## Deliverables

1. Append to `docs/AUDIT_REPORT.md` a section **"Round 2"**:
   - review findings on 2.1–2.3, with severity, `file:line`, reproduction and fix;
   - the status of M1, M2, M5, M6, L1, L2;
   - the rule questions with options.
2. Fixes with a failing test first, minimal changes.
3. Typecheck, tests and build green. State which live checks ran.
4. A PR from `codex/followups` summarising what was fixed, what needs the owner's decision, and what could not be verified.
