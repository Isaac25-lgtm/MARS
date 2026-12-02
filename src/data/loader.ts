// Live loading from eRegisters, read-only, with the signed-in user's own permissions (through the same-origin gateway).
//  Tier 1 (every account, national included): server-side counts of malaria tests and results per facility and month,
//    facility list and locations, HMIS 105 stock. Fast whatever the scope.
//  Tier 2 (patient records): malaria tests and antimalarial medicines, one district at a time. Loaded at start-up for
//    accounts that see one or two districts; for wider accounts, when a district is opened.
// Every paged pull is audited (distinct records = the server's total, otherwise retried once and reported), because
// facilities enter data during the day and pages can shift while they are read.
import { DE, FIRST_MONTH, HMIS105, MALARIA_TESTS, ANTIMALARIALS, PROGRAM, STAGES, STOCK } from '../config/eregisters'
import { dataMonths } from '../engine/periods'
import type { CountTable, Dataset, Med, ServerCounts, StockKey, Test } from '../engine/types'
import type { PatientCache } from './cache'
import { buildUnits, toCounts, toDxTable, toMed, toTest, type AnalyticsGrid, type RawEvent } from './transform'

export interface DataEngineLike {
    query: (q: Record<string, { resource: string; id?: string; params?: Record<string, unknown> }>, opts?: { signal?: AbortSignal }) => Promise<any>
}
export type Progress = (done: number, total: number, label: string) => void

export interface UserScope {
    username: string
    displayName: string
    roots: { id: string; name: string; level: number }[]
    /** the account may open individual records (tracker search scope + programme data access) */
    patients: boolean
}

/** Accounts that see at most this many districts load patient records at start-up. */
export const STARTUP_PATIENT_DISTRICTS = 2
const PAGE = 1000
const PARALLEL = 4

const get = async (eng: DataEngineLike, resource: string, params: Record<string, unknown>, signal?: AbortSignal) =>
    (await eng.query({ r: { resource, params } }, { signal })).r
/** one retry for a single page or count: most failures are transient */
const get2 = async (eng: DataEngineLike, resource: string, params: Record<string, unknown>, signal?: AbortSignal) => {
    try {
        return await get(eng, resource, params, signal)
    } catch (e) {
        if (signal?.aborted) throw e
        return await get(eng, resource, params, signal)
    }
}

export async function loadUserScope(eng: DataEngineLike, signal?: AbortSignal): Promise<UserScope> {
    const me = await get(eng, 'me', {
        fields: 'username,displayName,organisationUnits[id,displayName,level,path],dataViewOrganisationUnits[id,displayName,level,path],teiSearchOrganisationUnits[id]',
    }, signal)
    const raw: any[] = (me.dataViewOrganisationUnits?.length ? me.dataViewOrganisationUnits : me.organisationUnits) || []
    const roots = raw
        .filter((o) => !raw.some((p) => p.id !== o.id && String(o.path).includes(`/${p.id}/`)))
        .map((o) => ({ id: o.id, name: String(o.displayName).trim(), level: o.level }))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
    let programRead = false
    try {
        const p = await get(eng, `programs/${PROGRAM}`, { fields: 'access[data[read]]' }, signal)
        programRead = !!p?.access?.data?.read
    } catch {
        /* no access to the programme: patient records are not available */
    }
    return { username: me.username, displayName: me.displayName, roots, patients: programRead && (me.teiSearchOrganisationUnits?.length || me.organisationUnits?.length) > 0 }
}

async function pool<T>(tasks: (() => Promise<T>)[], size: number): Promise<T[]> {
    const out: T[] = new Array(tasks.length)
    let next = 0
    await Promise.all(Array.from({ length: Math.min(size, tasks.length) }, async () => {
        while (next < tasks.length) {
            const i = next++
            out[i] = await tasks[i]()
        }
    }))
    return out
}

export interface PullResult {
    rows: RawEvent[]
    total: number
    complete: boolean
}

/** Audited, parallel paged pull of tracker events. */
export async function pullEvents(eng: DataEngineLike, params: Record<string, unknown>, signal?: AbortSignal, onPage?: (done: number, total: number) => void): Promise<PullResult> {
    let last: PullResult = { rows: [], total: 0, complete: false }
    for (let attempt = 0; attempt < 2; attempt++) {
        const base = { ...params, pageSize: PAGE, totalPages: true, order: 'occurredAt:asc,event:asc' }
        const first = await get2(eng, 'tracker/events', { ...base, page: 1 }, signal)
        const total: number = first?.pager?.total ?? first?.total ?? 0
        const pages: number = first?.pager?.pageCount ?? Math.max(1, Math.ceil(total / PAGE))
        const list = (r: any): RawEvent[] => r?.instances ?? r?.events ?? []
        const rows = [...list(first)]
        let done = 1
        onPage?.(done, pages)
        const rest = await pool(
            Array.from({ length: Math.max(0, pages - 1) }, (_, i) => async () => {
                const r = list(await get2(eng, 'tracker/events', { ...base, page: i + 2 }, signal))
                onPage?.(++done, pages)
                return r
            }),
            PARALLEL
        )
        rest.forEach((r) => rows.push(...r))
        const byId = new Map(rows.map((e) => [e.event, e]))
        last = { rows: [...byId.values()], total, complete: byId.size === total }
        if (last.complete) return last
    }
    return last
}

const evFields = 'event,trackedEntity,orgUnit,occurredAt,dataValues[dataElement,value]'
const iso = (d: Date) => d.toISOString().slice(0, 10)
export const firstDay = `${FIRST_MONTH.slice(0, 4)}-${FIRST_MONTH.slice(4)}-01`
const malariaFilter = `${DE.testType}:in:${Object.keys(MALARIA_TESTS).join(';')}`
const medFilter = `${DE.medicine}:in:${Object.keys(ANTIMALARIALS).join(';')}`
const labParams = (district: string, today: string) => ({ program: PROGRAM, programStage: STAGES.lab, orgUnit: district, orgUnitMode: 'DESCENDANTS', occurredAfter: firstDay, occurredBefore: today, filter: malariaFilter, fields: evFields })
const medParams = (district: string, today: string) => ({ program: PROGRAM, programStage: STAGES.medicine, orgUnit: district, orgUnitMode: 'DESCENDANTS', occurredAfter: firstDay, occurredBefore: today, filter: medFilter, fields: evFields })

export interface DistrictRecords {
    district: string
    tests: Test[]
    meds: Med[]
    warnings: string[]
    fromCache: boolean
}

/** Patient records for one district: from the encrypted cache plus changes since the last sync, or a full pull. */
export async function loadDistrictRecords(eng: DataEngineLike, district: string, today: string, cache: PatientCache | null, onProgress: (label: string, frac: number) => void = () => {}, signal?: AbortSignal): Promise<DistrictRecords> {
    const warnings: string[] = []
    const tomorrow = iso(new Date(Date.parse(today) + 86400000))
    const started = new Date().toISOString()
    const cached = cache ? await cache.read(district) : null
    if (cached) {
        try {
            onProgress('Checking for new and corrected records', 0.2)
            const since = new Date(Date.parse(cached.syncedAt) - 86400000).toISOString() // one-day overlap
            const [lab, med] = await Promise.all([
                pullEvents(eng, { ...labParams(district, tomorrow), updatedAfter: since }, signal),
                pullEvents(eng, { ...medParams(district, tomorrow), updatedAfter: since }, signal),
            ])
            const tests = new Map(cached.tests.map((t) => [t.id, t]))
            for (const e of lab.rows) {
                const t = toTest(e)
                if (t) tests.set(t.id, t)
                else tests.delete(e.event)
            }
            const meds = new Map(cached.meds.map((m) => [m.id, m]))
            for (const e of med.rows) {
                const m = toMed(e)
                if (m) meds.set(m.id, m)
                else meds.delete(e.event)
            }
            onProgress('Confirming record totals', 0.6)
            // deletions do not appear as updates: the merged set must equal the server's totals, otherwise reload
            const [lt, mt] = await Promise.all([
                get(eng, 'tracker/events', { ...labParams(district, tomorrow), fields: 'event', pageSize: 1, totalPages: true }, signal),
                get(eng, 'tracker/events', { ...medParams(district, tomorrow), fields: 'event', pageSize: 1, totalPages: true }, signal),
            ])
            if (lab.complete && med.complete && lt?.pager?.total === tests.size && mt?.pager?.total === meds.size) {
                const out = { district, tests: [...tests.values()], meds: [...meds.values()], syncedAt: started, from: firstDay }
                await cache!.write(out)
                return { district, tests: out.tests, meds: out.meds, warnings, fromCache: true }
            }
        } catch (e: any) {
            if (signal?.aborted) throw e
        }
    }
    onProgress('Malaria tests', 0.05)
    const lab = await pullEvents(eng, labParams(district, tomorrow), signal, (d, n) => onProgress('Malaria tests', 0.05 + 0.6 * (d / n)))
    onProgress('Antimalarial medicines', 0.65)
    const med = await pullEvents(eng, medParams(district, tomorrow), signal, (d, n) => onProgress('Antimalarial medicines', 0.65 + 0.33 * (d / n)))
    if (!lab.complete) warnings.push(`Malaria tests: eRegisters returned ${lab.rows.length} of ${lab.total} records (data were being entered while loading). Figures may be slightly incomplete; reload to refresh.`)
    if (!med.complete) warnings.push(`Antimalarial medicines: eRegisters returned ${med.rows.length} of ${med.total} records. Treatment figures may be slightly incomplete; reload to refresh.`)
    const tests = lab.rows.map(toTest).filter((t): t is Test => !!t)
    const meds = med.rows.map(toMed).filter((m): m is Med => !!m)
    if (cache && lab.complete && med.complete) await cache.write({ district, tests, meds, syncedAt: started, from: firstDay })
    return { district, tests, meds, warnings, fromCache: false }
}

const STOCK_DX: [string, StockKey][] = [
    [STOCK.al.daysOut, 'al_out'], [STOCK.al.consumed, 'al_cons'], [STOCK.al.onHand, 'al_soh'],
    [STOCK.artesunate.daysOut, 'art_out'], [STOCK.artesunate.consumed, 'art_cons'], [STOCK.artesunate.onHand, 'art_soh'],
    [STOCK.rdt.daysOut, 'rdt_out'], [STOCK.rdt.consumed, 'rdt_cons'], [STOCK.rdt.onHand, 'rdt_soh'],
]

export interface LoadResult {
    ds: Dataset
    warnings: string[]
    /** 'district': patient records loaded at start-up; 'wide': patient records load when a district is opened */
    mode: 'district' | 'wide'
}

export async function loadDataset(eng: DataEngineLike, scope: UserScope, onProgress: Progress = () => {}, signal?: AbortSignal, opts: { cache?: PatientCache | null; forceWide?: boolean; now?: Date } = {}): Promise<LoadResult> {
    const now = opts.now || new Date()
    const today = iso(now)
    const months = dataMonths(now)
    const warnings: string[] = []
    const rootIds = scope.roots.map((r) => r.id)
    const steps = 6
    let step = 0
    const tick = (label: string) => onProgress(++step, steps + 1, label)

    // ---- organisation units and facility locations
    const unitRows: any[] = []
    for (const r of rootIds) {
        const res = await get(eng, 'organisationUnits', { filter: `path:like:${r}`, fields: 'id,displayName~rename(name),level,parent[id]', paging: false }, signal)
        unitRows.push(...(res.organisationUnits || []))
    }
    const units = buildUnits(unitRows)
    let root = rootIds.length === 1 ? rootIds[0] : '__mine__'
    if (root === '__mine__') {
        units[root] = { id: root, name: 'My organisation units', level: 0, parent: null, children: rootIds.filter((id) => units[id]) }
        rootIds.forEach((id) => units[id] && (units[id].parent = root))
    }
    const points: Dataset['points'] = {}
    for (const r of rootIds) {
        const res = await get(eng, 'organisationUnits', { filter: [`path:like:${r}`, 'level:eq:6'], fields: 'id,geometry', paging: false }, signal)
        for (const o of res.organisationUnits || []) if (o.geometry?.type === 'Point') points[o.id] = o.geometry.coordinates
    }
    tick('Health facilities')

    // ---- server-side counts (Tier 1)
    const ou = `ou:${rootIds.join(';')};LEVEL-6`
    const pe = `pe:${months.join(';')}`
    const retry = async <T,>(f: () => Promise<T>): Promise<T> => {
        try {
            return await f()
        } catch (e) {
            if (signal?.aborted) throw e
            return await f() // one retry: most failures are transient
        }
    }
    const ev = (stage: string, filter: string[]) => retry(() => get(eng, `analytics/events/aggregate/${PROGRAM}`, { stage, dimension: [ou, pe], filter, outputType: 'EVENT', skipMeta: true }, signal)).then((g: AnalyticsGrid) => toCounts(g))
    const tt = (f: string) => `${STAGES.lab}.${DE.testType}:${f}`
    const rs = (f: string) => `${STAGES.lab}.${DE.result}:${f}`
    const empty: CountTable = {}
    let counts: ServerCounts = { tests: empty, rdt: empty, bs: empty, pos: empty, neg: empty, visits: empty }
    let countsAsOf: string | null = null
    try {
        const [tests, rdt, bs, pos, neg, visits, sys] = await Promise.all([
            ev(STAGES.lab, [tt(`IN:${Object.keys(MALARIA_TESTS).join(';')}`)]),
            ev(STAGES.lab, [tt('EQ:Malaria Test RDT')]),
            ev(STAGES.lab, [tt('EQ:Malaria Test Microscopy Bs')]),
            ev(STAGES.lab, [tt(`IN:${Object.keys(MALARIA_TESTS).join(';')}`), rs('LIKE:Positive')]),
            ev(STAGES.lab, [tt(`IN:${Object.keys(MALARIA_TESTS).join(';')}`), rs('EQ:Negative')]),
            ev(STAGES.visit, []),
            get(eng, 'system/info', { fields: 'lastAnalyticsTableSuccess' }, signal).catch(() => null),
        ])
        counts = { tests, rdt, bs, pos, neg, visits }
        countsAsOf = sys?.lastAnalyticsTableSuccess ? String(sys.lastAnalyticsTableSuccess).slice(0, 10) : null
    } catch (e: any) {
        if (signal?.aborted) throw e
        warnings.push(`Summary counts could not be loaded from eRegisters (${e?.message || 'error'}). Districts without loaded patient records show no figures (—), not zero.`)
    }
    tick('Malaria test counts')

    // ---- HMIS 105 stock (monthly reports), with which facilities reported the commodities section
    const stock: Dataset['stock'] = {}
    const stockIssues: Dataset['stockIssues'] = []
    const hmis105: Dataset['hmis105'] = {}
    try {
        const g = await retry(() => get(eng, 'analytics', { dimension: [`dx:${STOCK_DX.map((x) => x[0]).join(';')};${HMIS105.commoditiesDataset}.ACTUAL_REPORTS;${HMIS105.confirmed}`, ou, pe], skipMeta: true }, signal))
        const t = toDxTable(g)
        for (const [f, byM] of Object.entries(t))
            for (const [m, vals] of Object.entries(byM)) {
                if (vals[HMIS105.confirmed] != null) ((hmis105[f] = hmis105[f] || {})[m] = vals[HMIS105.confirmed])
                const reported = (vals[`${HMIS105.commoditiesDataset}.ACTUAL_REPORTS`] || 0) > 0
                const anyValue = STOCK_DX.some(([dx]) => vals[dx] != null)
                if (!reported && !anyValue) continue
                const row: Partial<Record<StockKey, number>> = {}
                // a submitted report with an empty "days out of stock" means none: DHIS2 does not store zeros
                const dim = new Date(Date.UTC(+m.slice(0, 4), +m.slice(4), 0)).getUTCDate()
                for (const [dx, k] of STOCK_DX) {
                    if (vals[dx] == null && !(reported && k.endsWith('_out'))) continue
                    const v = vals[dx] ?? 0
                    // more days out of stock than the month has, or a negative quantity: a keying error, excluded and listed
                    if ((k.endsWith('_out') && v > dim) || v < 0) stockIssues.push({ ou: f, m, key: k, value: v })
                    else row[k] = v
                }
                ;(stock[f] = stock[f] || {})[m] = row
            }
    } catch (e: any) {
        if (signal?.aborted) throw e
        warnings.push('HMIS 105 stock data could not be loaded. Stock panels show "not reported".')
    }
    tick('Stock reports')

    const ds: Dataset = { months, units, root, patientDistricts: [], tests: [], meds: [], counts, countsAsOf, stock, stockIssues, hmis105, points, subcountyShapes: {}, today }
    const districts = Object.values(units).filter((u) => u.level === 3).map((u) => u.id)
    const mode: LoadResult['mode'] = !opts.forceWide && districts.length <= STARTUP_PATIENT_DISTRICTS ? 'district' : 'wide'
    if (mode === 'district' && scope.patients) {
        for (const d of districts) {
            const rec = await loadDistrictRecords(eng, d, today, opts.cache || null, (label, f) => onProgress(step + f, steps + 1, `${label} · ${units[d].name}`), signal)
            Object.assign(ds, addDistrict(ds, rec))
            warnings.push(...rec.warnings)
            ds.subcountyShapes = { ...ds.subcountyShapes, ...(await loadShapes(eng, d, signal)) }
        }
    }
    step = steps
    tick('Done')
    return { ds, warnings, mode }
}

/** A new dataset with one district's patient records added (replacing any earlier copy). */
export function addDistrict(ds: Dataset, rec: DistrictRecords): Dataset {
    const isIn = (ou: string) => {
        let u = ds.units[ou]
        while (u && u.level > 3) u = ds.units[u.parent || '']
        return u?.id === rec.district
    }
    return {
        ...ds,
        patientDistricts: [...new Set([...ds.patientDistricts, rec.district])],
        tests: [...ds.tests.filter((t) => !isIn(t.ou)), ...rec.tests.filter((t) => ds.units[t.ou])],
        meds: [...ds.meds.filter((m) => !isIn(m.ou)), ...rec.meds.filter((m) => ds.units[m.ou])],
    }
}

export async function loadShapes(eng: DataEngineLike, district: string, signal?: AbortSignal): Promise<Dataset['subcountyShapes']> {
    const out: Dataset['subcountyShapes'] = {}
    try {
        const res = await get(eng, 'organisationUnits', { filter: [`path:like:${district}`, 'level:eq:5'], fields: 'id,geometry', paging: false }, signal)
        for (const o of res.organisationUnits || []) if (o.geometry && /Polygon/.test(o.geometry.type)) out[o.id] = o.geometry
    } catch (e: any) {
        if (signal?.aborted) throw e
    }
    return out
}

/** All events of one person (patient journey), on demand. Event envelopes only: no names or contact details. */
export async function loadJourney(eng: DataEngineLike, person: string, signal?: AbortSignal): Promise<RawEvent[] & { stage?: string }[]> {
    const r = await get(eng, 'tracker/events', { program: PROGRAM, trackedEntity: person, fields: 'event,programStage,orgUnit,occurredAt,dataValues[dataElement,value]', pageSize: 500 }, signal)
    return (r?.instances ?? r?.events ?? []) as any
}
