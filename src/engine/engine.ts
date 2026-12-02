// MARS calculation engine: pure functions over the loaded dataset. Every screen, map, export and Ask MARS answer uses it,
// so they cannot disagree. Rules (agreed 2 Dec 2026):
//  - a malaria positive needs a malaria test type AND a positive result (see config/eregisters.ts classifyResult);
//  - tests recorded under the same clinic visit (RDT and slide together) are ONE encounter;
//  - "suspected" = positive again 7–28 days after the previous positive encounter (exploratory, not an approved method);
//    a repeat is counted where and when the second positive happened;
//  - two or more separate visits with malaria tests by one patient on the same day are a data issue, never a repeat;
//  - positivity = positive / (positive + negative); blank results are not counted as negative;
//  - a blank result older than 7 days is a data issue; newer blanks may still be awaiting entry;
//  - treated = an antimalarial recorded on the same clinic visit as the positive test; "not recorded" is never "not treated".
import { isAL, medicineGroup } from '../config/eregisters'
import { daysBetween, monthOf } from './periods'
import type { Dataset, Encounter, Med, Period, RepeatPair, SameDayIssue, StockKey, Test } from './types'

export const REPEAT = { min: 7, max: 28 } as const
export const BLANK_GRACE_DAYS = 7
export const r1 = (v: number): number => Math.round(v * 10 + (v >= 0 ? 1e-9 : -1e-9)) / 10
export const pct = (a: number, b: number): number | null => (b > 0 ? r1((100 * a) / b) : null)

export type TestSummary = { [K in keyof Tally]: number | null } & {
    positivity: number | null
    rdtShare: number | null
    /** where the figures come from: patient records (live), server counts (as of the last eRegisters analytics run), or both */
    source: 'records' | 'server' | 'mixed' | 'none'
}

export interface PatientSummary {
    positivePatients: number
    encounters: number
    suspectedPatients: number
    suspectedPairs: number
    suspectedPct: number | null
    treated: number
    treatedPct: number | null
    al: number
    alPct: number | null
    sameDay: number
    multiFacility: number
}

type Tally = { tests: number; rdt: number; bs: number; pcr: number; pos: number; neg: number; posRdt: number; posBs: number; negRdt: number; negBs: number; ind: number; blank: number; blankOld: number; unmapped: number }
const zero = (): Tally => ({ tests: 0, rdt: 0, bs: 0, pcr: 0, pos: 0, neg: 0, posRdt: 0, posBs: 0, negRdt: 0, negBs: 0, ind: 0, blank: 0, blankOld: 0, unmapped: 0 })

export class Engine {
    readonly ds: Dataset
    readonly encounters: Encounter[] = []
    readonly repeats: RepeatPair[] = []
    readonly sameDay: SameDayIssue[] = []
    /** facility -> month -> tally, from patient records */
    private tally = new Map<string, Map<string, Tally>>()
    private patientFac = new Set<string>()
    private leafCache = new Map<string, string[]>()
    /** person -> facilities where they had malaria tests, with the month of each */
    private personFacs = new Map<string, { ou: string; m: string }[]>()
    readonly medsByVisit = new Map<string, Med[]>()

    constructor(ds: Dataset) {
        this.ds = ds
        for (const id of ds.patientDistricts) for (const f of this.facilities(id)) this.patientFac.add(f)
        this.index()
    }

    // ---------- hierarchy ----------
    private ancestorAt(id: string, level: number): string | null {
        let u = this.ds.units[id]
        while (u && u.level > level) u = this.ds.units[u.parent || '']
        return u && u.level === level ? u.id : null
    }
    districtOf = (id: string): string | null => (this.ds.units[id]?.level === 3 ? id : this.ancestorAt(id, 3))
    patientScopeOf = (id: string): string | null => {
        const district = this.districtOf(id)
        if (district) return district
        let u = this.ds.units[id]
        while (u) {
            if (this.ds.patientRoots?.includes(u.id)) return u.id
            u = this.ds.units[u.parent || '']
        }
        return null
    }
    /** health facilities under a unit (the unit itself if it is a facility) */
    facilities = (uid: string): string[] => {
        const hit = this.leafCache.get(uid)
        if (hit) return hit
        const u = this.ds.units[uid]
        const out = !u ? [] : u.level >= 6 ? [uid] : u.children.flatMap(this.facilities)
        this.leafCache.set(uid, out)
        return out
    }
    /** the units one level down that a person would compare: regions → districts → sub-counties → facilities */
    subunits = (uid: string): string[] => {
        const u = this.ds.units[uid]
        if (!u) return []
        if (u.level === 3 || u.level === 4) {
            const subs = u.children.flatMap((c) => (this.ds.units[c]?.level === 4 ? this.ds.units[c].children : [c])).filter((c) => this.ds.units[c])
            return subs.length ? subs : this.facilities(uid)
        }
        return u.children.filter((c) => this.ds.units[c])
    }
    /** 'all' when every facility under the unit has patient records loaded, 'some' or 'none' */
    patientCoverage = (uid: string): 'all' | 'some' | 'none' => {
        const fs = this.facilities(uid)
        const n = fs.filter((f) => this.patientFac.has(f)).length
        return !fs.length || n === 0 ? 'none' : n === fs.length ? 'all' : 'some'
    }
    hasPatientData = (f: string): boolean => this.patientFac.has(f)

    // ---------- indexing of patient records ----------
    private index(): void {
        const { tests, meds, today } = this.ds
        for (const m of meds) if (m.v) this.medsByVisit.set(m.v, [...(this.medsByVisit.get(m.v) || []), m])
        const byEnc = new Map<string, Test[]>()
        const byPersonDay = new Map<string, Set<string>>()
        const dayFacs = new Map<string, Set<string>>()
        for (const t of tests) {
            const mo = monthOf(t.d)
            let fm = this.tally.get(t.ou)
            if (!fm) this.tally.set(t.ou, (fm = new Map()))
            let x = fm.get(mo)
            if (!x) fm.set(mo, (x = zero()))
            x.tests++
            x[t.m]++
            if (t.r === 'pos') {
                x.pos++
                if (t.m === 'rdt') x.posRdt++
                if (t.m === 'bs') x.posBs++
            } else if (t.r === 'neg') {
                x.neg++
                if (t.m === 'rdt') x.negRdt++
                if (t.m === 'bs') x.negBs++
            }
            else if (t.r === 'ind') x.ind++
            else if (t.r === 'nr') {
                x.blank++
                if (daysBetween(t.d, today) > BLANK_GRACE_DAYS) x.blankOld++
            } else x.unmapped++
            const visitKey = t.v || 'test:' + t.id
            const pd = t.p + '|' + t.d
            byPersonDay.set(pd, (byPersonDay.get(pd) || new Set()).add(visitKey))
            dayFacs.set(pd, (dayFacs.get(pd) || new Set()).add(t.ou))
            this.personFacs.set(t.p, [...(this.personFacs.get(t.p) || []), { ou: t.ou, m: mo }])
            if (t.r === 'pos') {
                const k = t.p + '|' + visitKey
                byEnc.set(k, [...(byEnc.get(k) || []), t])
            }
        }
        for (const [k, ts] of byEnc) {
            ts.sort((a, b) => a.d.localeCompare(b.d))
            const v = ts[0].v
            const ms = v ? this.medsByVisit.get(v) || [] : []
            this.encounters.push({
                key: k, p: ts[0].p, ou: ts[0].ou, d: ts[0].d, v,
                methods: [...new Set(ts.map((t) => t.m))],
                species: ts.find((t) => t.sp)?.sp,
                antimalarial: ms.length > 0,
                al: ms.some((m) => isAL(m.code)),
                meds: [...new Set(ms.map((m) => medicineGroup(m.code)))],
            })
        }
        const byPerson = new Map<string, Encounter[]>()
        for (const e of this.encounters) byPerson.set(e.p, [...(byPerson.get(e.p) || []), e])
        for (const [p, es] of byPerson) {
            es.sort((a, b) => a.d.localeCompare(b.d) || a.key.localeCompare(b.key))
            for (let i = 1; i < es.length; i++) {
                const gap = daysBetween(es[i - 1].d, es[i].d)
                if (gap >= REPEAT.min && gap <= REPEAT.max) this.repeats.push({ p, first: es[i - 1], second: es[i], gap })
            }
        }
        for (const [pd, visits] of byPersonDay) {
            if (visits.size < 2) continue
            const [p, d] = pd.split('|')
            const facs = [...(dayFacs.get(pd) || [])]
            this.sameDay.push({ p, d, ou: facs[0], facilities: facs, visits: visits.size })
        }
    }

    // ---------- testing ----------
    testing(uid: string, per: Period): TestSummary {
        const x = zero()
        let fromRecords = 0
        let fromServer = 0
        const c = this.ds.counts
        const fs = this.facilities(uid)
        const allRecords = fs.length > 0 && fs.every((f) => this.patientFac.has(f))
        const match = ['tests', 'rdt', 'bs', 'pcr', 'pos', 'neg', 'posRdt', 'negRdt', 'posBs', 'negBs'] as const
        for (const f of fs) {
            if (this.patientFac.has(f)) {
                const fm = this.tally.get(f)
                for (const m of per.months) {
                    const t = fm?.get(m)
                    if (t) for (const k of Object.keys(x) as (keyof Tally)[]) x[k] += t[k]
                    if (t || c.visits[f]?.[m]) fromRecords++
                }
            } else {
                for (const m of per.months) {
                    if (c.tests[f]?.[m] != null || c.visits[f]?.[m]) fromServer++
                    for (const key of match) x[key] += c[key]?.[f]?.[m] ?? 0
                }
            }
        }
        const available = (fromRecords > 0 || fromServer > 0) && (!this.ds.countsFailed || allRecords)
        const count = (key: keyof Tally, known = true) => available && known ? x[key] : null
        return {
            tests: count('tests'), rdt: count('rdt'), bs: count('bs'), pcr: count('pcr', allRecords || !!c.pcr),
            pos: count('pos'), neg: count('neg'),
            posRdt: count('posRdt', allRecords || !!c.posRdt), negRdt: count('negRdt', allRecords || !!c.negRdt),
            posBs: count('posBs', allRecords || !!c.posBs), negBs: count('negBs', allRecords || !!c.negBs),
            ind: count('ind', allRecords), blank: count('blank', allRecords), blankOld: count('blankOld', allRecords), unmapped: count('unmapped', allRecords),
            positivity: available ? pct(x.pos, x.pos + x.neg) : null,
            rdtShare: available ? pct(x.rdt, x.tests) : null,
            source: !available ? 'none' : fromRecords && fromServer ? 'mixed' : fromRecords ? 'records' : 'server',
        }
    }

    // ---------- patients (patient records only) ----------
    private inScope(uid: string): (ou: string) => boolean {
        const set = new Set(this.facilities(uid))
        return (ou) => set.has(ou)
    }
    private inPeriod(per: Period): (d: string) => boolean {
        const ms = new Set(per.months)
        return (d) => ms.has(monthOf(d))
    }
    encountersIn(uid: string, per: Period): Encounter[] {
        const s = this.inScope(uid)
        const t = this.inPeriod(per)
        return this.encounters.filter((e) => s(e.ou) && t(e.d))
    }
    repeatsIn(uid: string, per: Period): RepeatPair[] {
        const s = this.inScope(uid)
        const t = this.inPeriod(per)
        return this.repeats.filter((r) => s(r.second.ou) && t(r.second.d))
    }
    sameDayIn(uid: string, per: Period): SameDayIssue[] {
        const s = this.inScope(uid)
        const t = this.inPeriod(per)
        return this.sameDay.filter((x) => x.facilities.some(s) && t(x.d))
    }
    /** people with malaria tests at more than one facility in the period (shows whether patients are followed across facilities) */
    multiFacilityPeople(uid: string, per: Period): number {
        const s = this.inScope(uid)
        const ms = new Set(per.months)
        let n = 0
        for (const visits of this.personFacs.values()) {
            const fs = new Set(visits.filter((v) => ms.has(v.m)).map((v) => v.ou))
            if (fs.size > 1 && [...fs].some(s)) n++
        }
        return n
    }
    patients(uid: string, per: Period): PatientSummary | null {
        if (this.patientCoverage(uid) !== 'all') return null
        const observed = this.facilities(uid).some((f) => per.months.some((m) => this.tally.get(f)?.has(m) || this.ds.counts.visits[f]?.[m]))
        if (!observed) return null
        const enc = this.encountersIn(uid, per)
        const people = new Set(enc.map((e) => e.p))
        const rep = this.repeatsIn(uid, per)
        const repPeople = new Set(rep.map((r) => r.p))
        const treated = enc.filter((e) => e.antimalarial).length
        const al = enc.filter((e) => e.al).length
        return {
            positivePatients: people.size,
            encounters: enc.length,
            suspectedPatients: repPeople.size,
            suspectedPairs: rep.length,
            suspectedPct: pct(repPeople.size, people.size),
            treated,
            treatedPct: pct(treated, enc.length),
            al,
            alPct: pct(al, enc.length),
            sameDay: this.sameDayIn(uid, per).length,
            multiFacility: this.multiFacilityPeople(uid, per),
        }
    }

    // ---------- facility status: is the facility using eRegisters that month? ----------
    status(f: string, m: string): 'active' | 'no-tests' | 'none' {
        const tests = this.patientFac.has(f) ? this.tally.get(f)?.get(m)?.tests || 0 : this.ds.counts.tests[f]?.[m] || 0
        const visits = this.ds.counts.visits[f]?.[m] || 0
        if (tests > 0) return 'active'
        return visits > 0 ? 'no-tests' : 'none'
    }
    activeFacilities(uid: string, m: string): number {
        return this.facilities(uid).filter((f) => this.status(f, m) !== 'none').length
    }

    // ---------- treatment and stock ----------
    medsIn(uid: string, per: Period): Med[] {
        const s = this.inScope(uid)
        const t = this.inPeriod(per)
        return this.ds.meds.filter((m) => s(m.ou) && t(m.d))
    }
    medicineMix(uid: string, per: Period): { label: string; n: number }[] {
        const c = new Map<string, number>()
        for (const m of this.medsIn(uid, per)) c.set(medicineGroup(m.code), (c.get(medicineGroup(m.code)) || 0) + 1)
        return [...c.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n)
    }
    /** records where less was given than prescribed (only where both quantities are recorded) */
    underDispensed(uid: string, per: Period): { both: number; less: number; all: number } {
        const ms = this.medsIn(uid, per)
        const both = ms.filter((m) => m.qty != null && m.qtyRx != null)
        return { both: both.length, less: both.filter((m) => (m.qty as number) < (m.qtyRx as number)).length, all: ms.length }
    }
    stock(uid: string, per: Period) {
        const fs = this.facilities(uid)
        const out = { al: 0, art: 0, rdt: 0 }
        const daysOut = { al: 0, art: 0, rdt: 0 }
        const reporters = { al: 0, art: 0, rdt: 0 }
        let reporting = 0
        for (const f of fs) {
            let rep = false
            const hit = { al: false, art: false, rdt: false }
            const valid = { al: false, art: false, rdt: false }
            for (const m of per.months) {
                const v = this.ds.stock[f]?.[m]
                if (!v) continue
                rep = true
                for (const k of ['al', 'art', 'rdt'] as const) {
                    const d = v[`${k}_out` as StockKey]
                    if (d == null) continue
                    valid[k] = true
                    if (d > 0) {
                        hit[k] = true
                        daysOut[k] += d
                    }
                }
            }
            if (rep) reporting++
            for (const k of ['al', 'art', 'rdt'] as const) {
                if (valid[k]) reporters[k]++
                if (hit[k]) out[k]++
            }
        }
        return { reporting, reporters, facilities: fs.length, out, daysOut }
    }
}
