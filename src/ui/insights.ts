// Plain-English findings and comparison rows, computed by the engine. The same sentences appear on screen, in exports and
// as the verified facts Ask MARS may cite. Wording rule: a repeat positive "needs a look"; it never means the medicine failed.
import { pct, REPEAT, type Engine } from '../engine/engine'
import { mlab } from '../engine/periods'
import type { Period } from '../engine/types'
import { fint, fmt } from './format'

export const CAUTION = 'Testing positive again means this needs a look, not that the medicine has failed.'
export const SUSPECTED_DEF = `Positive again ${REPEAT.min}–${REPEAT.max} days after an earlier positive (exploratory definition, until the programme approves one)`

/** The period of the same length immediately before `per`, if those months are loaded. */
export function previousPeriod(M: string[], per: Period): Period | null {
    const i = M.indexOf(per.months[0])
    const n = per.months.length
    if (i < n) return null
    const months = M.slice(i - n, i)
    return { id: 'prev', label: months.length === 1 ? mlab(months[0]) : `${mlab(months[0])} – ${mlab(months[months.length - 1])}`, months }
}

export interface UnitRow {
    id: string
    name: string
    tests: number | null
    pos: number | null
    positivity: number | null
    rdtShare: number | null
    suspected: number | null
    treatedPct: number | null
    blankOld: number | null
    sameDay: number | null
}

export function unitRows(eng: Engine, ids: string[], per: Period): UnitRow[] {
    return ids.map((id) => {
        const t = eng.testing(id, per)
        const p = eng.patients(id, per)
        return {
            id, name: eng.ds.units[id]?.name || id, tests: t.tests, pos: t.pos, positivity: t.positivity, rdtShare: t.rdtShare,
            suspected: p ? p.suspectedPatients : null, treatedPct: p ? p.treatedPct : null, blankOld: t.blankOld, sameDay: p ? p.sameDay : null,
        }
    })
}

/** Facilities with the most suspected patients in the unit and period. */
export function topFacilities(eng: Engine, uid: string, per: Period, k = 5): { id: string; name: string; n: number }[] {
    const c = new Map<string, Set<string>>()
    for (const r of eng.repeatsIn(uid, per)) c.set(r.second.ou, (c.get(r.second.ou) || new Set()).add(r.p))
    return [...c.entries()].map(([id, s]) => ({ id, name: eng.ds.units[id]?.name || id, n: s.size })).sort((a, b) => b.n - a.n).slice(0, k)
}

export function findings(eng: Engine, uid: string, per: Period, M: string[]): string[] {
    const place = eng.ds.units[uid]?.name || 'this area'
    const t = eng.testing(uid, per)
    const out: string[] = []
    if (t.tests == null) return [`Malaria testing figures are unavailable for ${place} in ${per.label}.`]
    if (!t.tests) return [`No malaria tests are recorded in eRegisters for ${place} in ${per.label}.`]
    out.push(`${fint(t.tests)} malaria tests were recorded in ${place} in ${per.label}; ${fint(t.pos)} were positive (${fmt(t.positivity)}% of tests with a result).`)
    out.push(`${fmt(t.rdtShare)}% of tests were RDTs and ${fmt(pct(t.bs ?? 0, t.tests))}% were microscopy (B/s).`)
    const prev = previousPeriod(M, per)
    if (prev) {
        const q = eng.testing(uid, prev)
        if (q.positivity != null && t.positivity != null && !per.partial) {
            const d = Math.round((t.positivity - q.positivity) * 10) / 10
            out.push(`Positivity ${d === 0 ? 'was unchanged' : `${d > 0 ? 'rose' : 'fell'} by ${fmt(Math.abs(d))} points`} compared with ${prev.label} (${fmt(q.positivity)}%).`)
        }
    }
    const p = eng.patients(uid, per)
    if (p) {
        out.push(`${fint(p.positivePatients)} people tested positive; ${fint(p.suspectedPatients)} of them (${fmt(p.suspectedPct)}%) tested positive again ${REPEAT.min}–${REPEAT.max} days after an earlier positive.`)
        const top = topFacilities(eng, uid, per, 3).filter((f) => f.id !== uid)
        if (top.length && p.suspectedPatients) out.push(`Most of these patients were seen at ${top.map((f) => `${f.name} (${fint(f.n)})`).join(', ')}.`)
        if (p.treatedPct != null) out.push(`An antimalarial was recorded for ${fmt(p.treatedPct)}% of positive visits; artemether/lumefantrine for ${fmt(p.alPct)}%.`)
        if (p.sameDay) out.push(`${fint(p.sameDay)} same-day repeat visits are flagged as possible double entries.`)
    } else {
        out.push(`Open a district to see patient-level findings (repeat positives, treatment and patient journeys).`)
    }
    if (t.blankOld) out.push(`${fint(t.blankOld)} malaria tests still have no result recorded more than 7 days later.`)
    const s = eng.stock(uid, per)
    if (s.reporters.al) out.push(`${fint(s.out.al)} of ${fint(s.reporters.al)} facilities with valid AL stock-out data reported artemether/lumefantrine stock-out days.`)
    if (s.reporters.rdt) out.push(`${fint(s.out.rdt)} of ${fint(s.reporters.rdt)} facilities with valid RDT stock-out data reported RDT stock-out days.`)
    return out
}

/** Line-list filter by the test that confirmed each positive (agreed 3 Dec 2026: microscopy clients are of most interest,
 *  because an RDT can stay positive after cure). */
export type TestFilter = 'all' | 'bs' | 'bsRepeat' | 'rdt'
export const TEST_FILTERS: { id: TestFilter; label: string }[] = [
    { id: 'all', label: 'All clients' },
    { id: 'bs', label: 'Microscopy (B/s) clients' },
    { id: 'bsRepeat', label: 'B/s at the repeat visit' },
    { id: 'rdt', label: 'RDT only' },
]
type PairLike = { first: { methods: string[] }; second: { methods: string[] } }
export const usesBs = (r: PairLike) => r.first.methods.includes('bs') || r.second.methods.includes('bs')
export function matchesTest(r: PairLike, f: TestFilter): boolean {
    if (f === 'bs') return usesBs(r)
    if (f === 'bsRepeat') return r.second.methods.includes('bs')
    if (f === 'rdt') return [...r.first.methods, ...r.second.methods].every((m) => m === 'rdt')
    return true
}
/** Number of distinct clients (people) matching each filter. */
export function testFilterCounts(pairs: (PairLike & { p: string })[]): Record<TestFilter, number> {
    const out = {} as Record<TestFilter, number>
    for (const f of TEST_FILTERS) out[f.id] = new Set(pairs.filter((r) => matchesTest(r, f.id)).map((r) => r.p)).size
    return out
}
