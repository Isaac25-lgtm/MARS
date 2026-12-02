<div align="center">

# MARS · Malaria Antimalarial Resistance Surveillance

### Ministry of Health Uganda · proof of concept

**MARS reads eRegisters live and shows, for every place a user's account can see: malaria testing (RDT and microscopy), patients who test positive again 7–28 days after an earlier positive, each such patient's journey, antimalarial treatment and stock, data quality and maps. It never changes anything in eRegisters.**

</div>

---

## What it shows

| Page | For programme staff |
|---|---|
| **Overview** | Malaria tests, positive tests, people who tested positive, people positive again within 7–28 days, antimalarial recorded, AL stock-outs; monthly trends, places to look at, key findings, map |
| **Testing** | Tests by RDT and microscopy, positivity by month, every sub-county or facility |
| **Positive again** | Patients who tested positive again 7–28 days after an earlier positive: how many, where, days apart, which test, and whether an antimalarial was recorded at the earlier visit |
| **Patient journeys** | Every visit, malaria test and medicine of each such patient, in date order, with an **Open in eRegisters** link |
| **Treatment & stock** | Antimalarial recorded on positive visits, which antimalarials, given less than prescribed, HMIS 105 stock-out days |
| **Map** | Sub-counties (inside a district) or districts, facilities as circles |
| **Data quality** | Facilities using eRegisters by month, tests with no result, same-day repeat visits, people seen at more than one facility, impossible stock values |
| **Report** | Key findings; Word, PowerPoint and Excel downloads from **⬇ Export** |
| **Ask MARS** | Questions about the figures in plain language, with a link to the right page |

> **Testing positive again means this needs a look, not that the medicine has failed.** A repeat positive can also be a new infection, a missed dose, or an RDT that stays positive after cure. Only formal testing (efficacy studies, molecular markers, laboratory investigation) can confirm resistance. MARS never claims it.

## Rules (agreed 2 December 2026)

- **Malaria positive** = a malaria test type (RDT, microscopy, PCR) **and** a positive result. The result list in eRegisters is shared with HIV, syphilis and other tests, and most malaria positives are the plain "Positive" option. This rule reproduces HMIS 105 confirmed malaria within 0.2% every month (Pader, July–November 2026).
- Tests recorded under the same clinic visit (an RDT and a slide together) are **one** positive visit.
- **Positive again** = consecutive positive visits of one person **7–28 days** apart (exploratory until the programme approves a definition), counted where and when the second positive happened.
- Separate visits by one person on the same day are a **data issue** (possible double entry), never a repeat.
- **Positivity** counts only tests with a result. A test with no result after 7 days is a data issue, never a negative.
- **Treated** = an antimalarial entered on the same visit as the positive test. "Not recorded" is never "not treated". Medicine **batches are not recorded** in eRegisters, so failing batches cannot be traced from MARS.
- Stock comes from HMIS 105. Facilities that did not report are "not reported", never "in stock". Impossible values (more stock-out days than the month has) are excluded and listed.
- Patients appear with **anonymous IDs** (`MARS-XXXXXXXX`). Names appear only when identified display is switched on for MoH hosting.

## How it loads

| What | When | Pader (51 facilities, Jul–Nov 2026) |
|---|---|---|
| Facilities, summary counts, HMIS 105 stock | every sign-in, any scope (national too) | about 12 s |
| Patient records: malaria tests + antimalarial medicines | at sign-in for accounts with 1–2 districts; when a district is opened for wider accounts | about 70 s the first time, about 10 s afterwards |
| One patient's journey | when opened | under 1 s |

- Every paged download is **audited**: the records received must equal the server's total; otherwise it is retried once and any remaining gap is shown, never hidden.
- **Cache:** patient records are kept in the browser, **encrypted** (AES-GCM, key not exportable), with only the fields MARS uses (no names, NIN or phone numbers). It is wiped at sign-out, when another account signs in, and after 14 days unused, and never written when "shared computer" is ticked at sign-in. Later loads fetch only new and corrected records (`updatedAfter`); a total that no longer matches (for example a deleted record) triggers a full reload.
- Each account sees exactly its own eRegisters scope. A Pader district account sees Pader only; a national eRegisters account would see the whole country (summary counts and maps nationally, patient-level analysis per district).

## Architecture (same design as the MNCAH dashboard)

```mermaid
flowchart LR
  U[Programme staff<br/>browser or phone] -->|eRegisters username + password| G[MARS site<br/>app + read-only gateway]
  G -->|reads only, the user's own session| E[(eRegisters · DHIS2 2.43)]
  G --> A[App in the browser]
  A --> L[Loader<br/>audited, scoped]
  L --> C[(Encrypted cache)]
  L --> EN[Calculation engine]
  EN --> V[Pages · maps · journeys · Ask MARS]
  EN --> X[Word · PowerPoint · Excel]
```

| Layer | Technology |
|---|---|
| Application | DHIS2 App Platform, React 18, TypeScript |
| Gateway and hosting | Cloudflare Worker (`deploy/cloudflare/worker.js`): serves the app, forwards only the reads MARS uses, refuses every write except sign-in. Can also be installed inside eRegisters (`build/bundle/mars-*.zip`). |
| Ask MARS (optional) | DeepSeek through the gateway (secret `DEEPSEEK_API_KEY`). Only verified aggregate facts are sent; numbers it writes itself, and any claim of resistance or treatment failure, are rejected. Without the key, Ask MARS answers from the dashboard's own figures. |
| Validation | Python reference calculation (`validation/mars_reference.py`) and golden tests |

### Switches (Cloudflare variables, `wrangler.jsonc`)

| Variable | Default | Effect |
|---|---|---|
| `MARS_IDENTIFIED` | `0` | `1` = show patient names and phone numbers on journeys, for accounts eRegisters allows to see them (MoH hosting only). The gateway refuses person records while this is `0`. |
| `MARS_HMIS_CHECK` | `0` | `1` = show the HMIS 105 comparison on the Data quality page |

### Identifiers

Every eRegisters identifier MARS uses is in `src/config/eregisters.ts` (verified against the live server, 2 Dec 2026). The **Open in eRegisters** link uses the standard DHIS2 Capture address until the eRegisters team confirms the deep-link format of its own app; it is one template in that file.

## Development

```bash
npm ci
npm run typecheck && npm test
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone
python deploy/cloudflare/stage.py
cd deploy/cloudflare && npm install && npx wrangler dev --local      # http://127.0.0.1:8787
npx wrangler deploy                                                  # when hosting is ready
```

Live check against eRegisters (read-only, prints aggregate figures and timings only):

```bash
MARS_LIVE_USER=... MARS_LIVE_PASS=... npx vitest run test/live.test.ts
```

```
src/
  config/      eRegisters identifiers and the result rule
  data/        loader (audited, scoped), parsers, encrypted cache
  engine/      calculation engine and periods (pure, tested)
  ui/          shell, pages, maps, Ask MARS, findings
  export/      report model and Word / PowerPoint / Excel writers
  ai/          AI client and the checks on AI text
deploy/        hosted build: read-only gateway and sign-in page
validation/    Python reference calculation
test/          unit, golden (synthetic data only), loader, gateway, live (opt-in)
```

## Known limitations

- eRegisters data start in **July 2026**; earlier months exist only as aggregates in eHMIS.
- In Pader, **no patient had malaria tests at more than one facility** (July–November 2026). Either patients do not move, or returning patients are registered as new people at each facility; in the second case MARS cannot follow patients across facilities until facility staff search for existing records (and their eRegisters search scope allows it).
- **Batches** are not recorded, and a recorded medicine does not show it was taken.
- No population denominators, so no incidence per population.
- eRegisters' summary counts are only as recent as its last analytics run (shown in the sidebar); patient-level figures are live.
- National patient-level analysis is per district; catching a patient positive in one district and again in another needs a server process (later phase).
- No investigation or referral workflow yet (MARS is read-only).

<sub>Ministry of Health Uganda · BSD-3-Clause · built on the MNCAH & EPI dashboard design.</sub>
