# MARS: third handoff for Codex (audit the repeat-positive features of 4 December 2026)

**Read first:** `docs/CODEX_AUDIT_HANDOFF.md` (ground rules, rules R1–R16, file map), `docs/CODEX_HANDOFF_2.md` (section 5, live eRegisters constraints) and `docs/AUDIT_REPORT.md`. The ground rules still apply:
- eRegisters is read-only to you;
- the repository is public, so it must hold no real data and no credentials;
- do not deploy;
- do not change agreed rules;
- MARS makes no resistance or treatment-failure claims.

Repository `github.com/Isaac25-lgtm/Malaria-Antimalarial-Resistance-Surveillance` (renamed from `Isaac25-lgtm/MARS`; the old URL redirects). Live site: `https://mars-dashboard.omodingisaac123.workers.dev`. Date: 4 December 2026.

---

## 1. Where things stand

| Item | State |
|---|---|
| `main` | Rounds 1 and 2 merged (PR #1, PR #2 at `8a700ab`). The live site runs this. |
| Branch `feature/repeat-deep-dive` | **The work to audit.** Built by Claude on the owner's request and checked against live Pader data through the local gateway. Not deployed. |
| Tests | 140 passing (`npm test`), typecheck clean, golden test extended (see 2.6) |
| Still open from earlier rounds | M2 (ID reconciliation), rule questions R2–R4, R8, R12, and B/s default |

**Branching:** branch from `feature/repeat-deep-dive` and name it `codex/round3`. Open a PR against `feature/repeat-deep-dive`.

## 2. What was built (review each critically)

The owner's requests (4 Dec):
- the repeat rate by the drug given at the first positive;
- an evidence order for repeats, B/s first;
- species labels;
- a pulsing alert on the Overview;
- the map in the first row, coloured red, yellow or green;
- a deep dive on each repeat patient.

The owner's standing requirement is that every account (district, region, national) sees exactly its own scope, with the higher-level Place filters appearing for wider accounts.

### 2.1 Drug at the earlier positive (`src/engine/engine.ts`)
- `drugGroup()` (line 58): `al` = AL and not DHA-PPQ, `dha` = DHA-PPQ and not AL, `other` = any other antimalarial or both ACTs, `none` = nothing recorded. It works on the medicine groups of the encounter (`Encounter.meds`, from `medicineGroup`).
- `drugOutcomes(uid, per)` (line 391): positive encounters under `uid` in `per`, grouped by drug.
  - An encounter "repeats" if it is the **first** half of a repeat pair (`this.followed`, filled at line 288).
  - It is counted **where and when the drug was given** (the first visit), unlike "positive again", which is counted at the second positive.
  - Encounters less than 28 days before `ds.today` are excluded from both numerator and denominator and reported as `pending`.
  - It returns null without full patient coverage.
- UI: `src/ui/pages/Repeats.tsx`, section "By the drug given at the earlier positive" (table, monthly line chart, AL and DHA-PPQ by sub-county). Percentages from fewer than 30 visits are grey (display only).
- Findings sentence: `src/ui/insights.ts` line 125.

**Review:**
- Attribution difference vs `repeatsIn` (first visit vs second). Is it stated everywhere a reader sees the number (screen, export note, findings)?
- `ds.today` is the load day in Kampala. When data come partly from the encrypted cache plus an incremental sync, is `today` still the current day? Could stale `today` mis-classify `pending`?
- Chains: A(day 0) → B(day 3, gap < 7, not a repeat) → C(day 20, repeat of B). A is **not** "followed", B is. Correct under the consecutive-encounter rule (R3), but A's drug then never gets credit for the recurrence. Write this up as a **rule question** with options. Do not change it.
- Per-month and per-sub-county calls each run `encountersIn` again. Check the cost on a national account with several districts loaded (compare with your L1 indexing).

### 2.2 Evidence order (`src/engine/engine.ts` lines 67–91)
```
4  species (repeat visit, else earlier visit) recorded and neither P. falciparum nor "Mixed infection"
5  else: no positive slide at the repeat (RDT or PCR only; includes "slide taken but negative")
3  else: no ACT (AL, DHA-PPQ, "Other ACTs") recorded at the earlier visit
1  else: species P. falciparum
2  else: species not recorded or mixed
```
- It is an ordering for follow-up, explicitly not a threshold.
- `slidePositiveAtRepeat` = positive slide at the repeat, any species.
- `slideAtRepeat` = a slide taken at the repeat, any result (uses `allMethods`).

**Review:**
- Precedence: a P. malariae species seen at the *earlier* visit makes an RDT repeat tier 4. Is "species at repeat, else earlier" the right choice, or should a recorded species at the earlier visit not override an RDT-only repeat?
- "Mixed infection" is treated as possibly falciparum (tier 2, not 1). Confirm the wording on screen matches.
- PCR-positive repeat → tier 5 ("not confirmed by slide"). PCR also detects residual DNA, but check the label is not misleading.
- `hadACT` includes "Other ACTs" (artesunate-amodiaquine, artesunate-pyronaridine, artemisinin-piperaquine, arterolane-piperaquine). Confirm against `src/config/antimalarials.json`.
- Every screen, export and findings sentence must use these helpers, never a re-implementation. Grep for any other `includes('bs')` logic that could disagree.

### 2.3 Medicine groups changed (`src/config/eregisters.ts` line 58)
Before, any name containing "piperaquine" was labelled DHA-PPQ, which wrongly included artemisinin-piperaquine and arterolane-piperaquine. Now:
- only `dihydroartemisinin` counts as DHA-PPQ;
- other combinations containing `/` with artesunate or piperaquine are "Other ACTs" (was "Artesunate combinations");
- atovaquone-proguanil falls to "Other antimalarial".

**Review:** every code in `antimalarials.json` maps to the intended group (add a table-driven test over all 50 codes), and nothing else relied on the old label "Artesunate combinations".

### 2.4 Overview alert and map (`src/ui/insights.ts` `repeatAlert` line 68; `src/ui/pages/Overview.tsx` `RepeatAlertPanel`; `src/ui/maps.tsx` `ragOf` line 31)
- **Alert:**
  - Shows people positive again, times, positive-slide repeats, strongest-tier count, and places one level below the selection (`subunits`). It pulses while the count is above zero; CSS disables the animation under `prefers-reduced-motion`.
  - For wide accounts it states "from patient records loaded for N of M districts".
- **Map colours for "Patients positive again":**
  - green = 0;
  - places with at least one are sorted, and the top half (`ceil(n/2)`, ties included) is red, the rest yellow;
  - grey = null (no patient records).
  
  The owner asked for red, yellow and green. Because there are no approved thresholds, the colours are relative, and the legend says so. Other map measures keep the neutral scale. Circles on the red/yellow/green map are facilities with at least one repeat, sized by count.
- The Overview map shows "Patients positive again" when the selection has any patient coverage, otherwise positivity. The Map page defaults the same way.

**Review:**
- `repeatAlert` for a **facility** selection (`subunits` of a level-6 unit), for an account rooted below district (`patientRoots`, where `districtOf` is null and `districts` may be 0), and for a national account with 0, 1 and several districts loaded. Write tests with synthetic hierarchies.
- `ragOf` edge cases: all equal non-zero values (all red), one place (red), many zeros. Is "top half" stable and sensible when most places have 1? Propose an alternative if not, but **do not change it without the owner**.
- `role="status" aria-live="polite"` on a panel that re-renders on every state change. Does it spam screen readers? Fix if so.
- `metricValue(..., 'suspected')` per facility calls `eng.patients()` per facility per render. Measure on a full district.

### 2.5 Patient deep dive (`src/ui/pages/Journeys.tsx`)
- `buildVisits` (line 57) now keeps **every** visit with any diagnosis, test, medicine or other lab test (before: malaria-related only), and reads extra fields listed in `DETAIL` (`src/config/eregisters.ts` line 83):
  - visit: age at visit, weight, temperature, symptoms, patient type, referral, transfer, emergency, outcome, nutrition, admission ward and dates, IPD status, discharge diagnosis, transfusion;
  - lab: specimen rejected;
  - medicine: dose, frequency, duration.
  
  These were verified on live records (data element IDs and value formats, 4 Dec). They come only from the single-patient journey request and are **never cached**.
- Other laboratory tests are listed by name. Results are hidden for names matching `HIDDEN_RESULTS` (line 106: `hiv|syphilis|hepatitis|hbsag|vdrl|tpha|rpr`).
- `DeepDive` (line 335) has four cards:
  - why the patient is listed (evidence, dates, gap, tests, species);
  - treatment at the earlier positive (dose, quantity prescribed and given, reason not dispensed, full-course check);
  - the facility at the time (HMIS 105 AL and RDT stock-out days that month, facility positivity that month, other people positive again there that month);
  - about the patient (age, weight, visit and facility counts, admitted).
- **Full-course check** (`alTablets` line 117, `dhaDailyMg` line 122, `courseCheck` line 131):
  - Tablets only. Parses the artemisinin-part strength from the product name, multiplies by quantity given, and compares with the WHO weight bands:
    - AL 20/120: 6, 12, 18 or 24 tablets for under 15, 15–24, 25–34 and 35 kg or more;
    - DHA-PPQ daily DHA: 20, 30, 40, 60, 80, 120, 160 or 200 mg for 5–8, 8–11, 11–17, 17–25, 25–36, 36–60, 60–80 and 80 kg or more, times 3 days.
  - Shown only when weight and quantity are recorded.
- The journeys list is sorted by the strongest evidence of any pair of that person, then newest.

**Review (privacy first):**
- `HIDDEN_RESULTS` completeness. Enumerate the live test-type option set `DE0kLNH5YyE` (read-only metadata call) and list every test whose result is sensitive (for example HCV, HIV viral load, CD4, HIV DNA PCR, hepatitis C, gonorrhoea or chlamydia). Extend the pattern from the real option names, with a test.
- Diagnoses are now shown in full and may include HIV-related or mental-health diagnoses. Recommend whether to restrict diagnoses to an allowlist or a denylist in anonymous mode. List the live diagnosis options (`uwpxzu38rbR`) that would be sensitive, and **ask the owner**; do not decide.
- Confirm the journey response carries no person attributes (names, NIN, phone) in anonymous mode, and that nothing from `DETAIL` reaches the cache, exports or Ask MARS.
- **Dosing correctness:** check the weight bands against the WHO Guidelines for malaria. Check the meaning of "TX-Quantity of essential medicine/health supply given": tablets, or packs or blisters? On one live record, dose 1 × frequency 1 × 3 days = prescribed 3 = given 3, which suggests tablets, but verify on more records (read-only, aggregates only in the report). Check that the strength regex covers every tablet name in `antimalarials.json`; a table-driven test is preferred. Check behaviour when `weight` is entered in grams or is implausible (for example 0.5 or 300).
- "Age at visit" values look like `10.005` or `21.014`; the meaning is unknown, so it is shown as whole years (`Math.floor`). Investigate the format (years.months? years.days?) and report.
- Visit date and facility for a visit with no Parent Event (`visitKey` fallback) when other stages are linked.

### 2.6 Python reference and golden (`validation/mars_reference.py`)
- The fixture gained species on positive slides. They are drawn with a separate seed, so the rest of the fixture is unchanged.
- The reference adds evidence tiers (`tier`, line 148), slide-at-repeat, `pending`, and drug outcomes per scope and period. `drug_kind` (line 92) groups by name from `antimalarials.json`.
- The golden test asserts all of them for 36 place-and-period combinations.

**Review:** independence. `drug_kind` reads the same JSON and mirrors the TypeScript name rules, so a wrong name rule would be wrong in both. Suggest a check that does not share the rule, for example hand-labelled expected groups for the fixture's three codes, or for all 50.

### 2.7 Exports (`src/export/model.ts`)
- The repeat table now has an Evidence column (sorted strongest first), Species, and "(slide negative)" in "Test at repeat".
- A new table, "Positive again, by the drug given at the earlier positive", has a note on attribution and pending visits.
- The evidence order is explained in the report notes.

**Review:** the 11-column table in PowerPoint, Word and Excel (font size, truncation, page width). Ask MARS facts now include the new findings sentences; check they still pass the fact-reference checks in `src/ai/`.

## 3. What Claude verified live (Pader account, read-only, local gateway, 4 Dec)
- **Every page** loads with 0 page errors.
- **Alert:** 69 people positive again (71 times), places listed, pulse active.
- **Evidence tiers:** 0, 0, 0, 3, 68. All three slide-related repeats are *P. malariae*. A positive slide at the repeat occurred 2 times; a slide was taken at 2 of 71 return visits.
- **Drugs (follow-up ended):** AL 30 of 8,197 (0.4%); DHA-PPQ 14 of 3,235 (0.4%); other 1 of 208; none 18 of 5,920.
- **Deep dive:** one patient shows dose 1 × once a day × 3 days, prescribed 3, given 3 tablets of DHA-PPQ 20/160 at 13 kg, flagged as less than a full course (60 of 120 mg).
- **Not verified:**
  - a regional or national account (none available);
  - identified mode;
  - "Open in eRegisters";
  - exports opened in PowerPoint, Word or Excel after the change (only built);
  - CI on this branch.

## 4. Rule questions (list options and consequences; do not decide)
1. **Chains** (2.1): should a positive visit followed by a non-repeat positive within 7 days, then another positive within 28 days, count as "followed" for its drug?
2. **Drug attribution:** visit-level (current) or person-level (the first positive of a person in the period)?
3. **Map colours:** relative top half and rest (current), or fixed cut-offs once the programme approves them? What should a place with 1 repeat be?
4. **Diagnoses in the deep dive** under anonymous mode: show all (current), an allowlist, or a denylist?
5. Still open from Round 2: R2–R4 canonical date, R8, R12, and the B/s default filter.

## 5. How to verify
```bash
npm ci && npm run typecheck && npm test          # 140 passing on feature/repeat-deep-dive
python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json /tmp/golden.json && diff <(python -m json.tool /tmp/golden.json) <(python -m json.tool test/fixtures-synthetic/golden.json)
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone
# live, only if the owner provides credentials as environment variables (read-only; aggregates only):
MARS_LIVE_USER=... MARS_LIVE_PASS=... npx vitest run test/live.test.ts
```
If you change anything in the loader, gateway or engine rules and cannot run the live test, say so explicitly in the PR.

## Deliverables
1. Append to `docs/AUDIT_REPORT.md` a section **"Round 3"** covering:
   - findings on 2.1–2.7, each with severity, `file:line`, reproduction and fix;
   - the privacy items in 2.5, with the live option lists summarised (names of test types and diagnoses only, no patient data);
   - the rule questions in section 4, with options.
2. Fixes with a failing test first, minimal changes. Do not change agreed rules or the evidence order without the owner.
3. Typecheck, tests and build green. State which live checks ran.
4. A PR from `codex/round3` against `feature/repeat-deep-dive` summarising what was fixed, what needs the owner's decision, and what could not be verified.
