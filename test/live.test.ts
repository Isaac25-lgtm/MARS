// Live end-to-end check against eRegisters (read-only). Runs only when MARS_LIVE_USER and MARS_LIVE_PASS are set, on a
// developer's machine; CI skips it. It prints aggregate figures and timings only, never patient details.
import { describe, expect, it } from 'vitest'
import { loadDataset, loadUserScope } from '../src/data/loader'
import { Engine } from '../src/engine/engine'
import { buildPeriods } from '../src/engine/periods'
import { fetchEngine } from './live-engine'

const USER = process.env.MARS_LIVE_USER
const PASS = process.env.MARS_LIVE_PASS
const BASE = process.env.MARS_LIVE_BASE || 'https://eregisters.health.go.ug'

describe.skipIf(!USER || !PASS)('live eRegisters', () => {
    it('loads the account scope and data, and the figures hold together', async () => {
        const log: { path: string; ms: number; status: number }[] = []
        const eng = fetchEngine(BASE, USER!, PASS!, log)
        const t0 = Date.now()
        const scope = await loadUserScope(eng)
        const steps: string[] = []
        const res = await loadDataset(eng, scope, (d, n, l) => steps.push(`${Math.round((100 * d) / n)}% ${l}`), undefined, { forceWide: process.env.MARS_LIVE_WIDE === '1' })
        const secs = (Date.now() - t0) / 1000
        const E = new Engine(res.ds)
        const P = buildPeriods(res.ds.months)
        const root = res.ds.root
        const months: Record<string, unknown> = {}
        for (const m of res.ds.months) {
            const per = { id: m, label: m, months: [m] }
            const t = E.testing(root, per)
            months[m] = { tests: t.tests, rdt: t.rdt, bs: t.bs, pos: t.pos, neg: t.neg, positivity: t.positivity, blank: t.blank, source: t.source }
        }
        const all = E.patients(root, P.all)
        const report = {
            account: scope.username, roots: scope.roots.map((r) => r.name), patients: scope.patients, mode: res.mode, seconds: secs,
            facilities: E.facilities(root).length, points: Object.keys(res.ds.points).length, subcounties: Object.keys(res.ds.subcountyShapes).length,
            records: { tests: res.ds.tests.length, meds: res.ds.meds.length }, countsAsOf: res.ds.countsAsOf, months, patientsAll: all,
            repeatGaps: E.repeats.length, sameDay: E.sameDay.length, stock: E.stock(root, P.all), warnings: res.warnings,
            requests: log.length, failed: log.filter((x) => x.status !== 200), slowest: [...log].sort((a, b) => b.ms - a.ms).slice(0, 5),
        }
        console.log(JSON.stringify(report, null, 1))
        expect(log.filter((x) => x.status !== 200)).toEqual([])
        expect(E.facilities(root).length).toBeGreaterThan(0)
    }, 900_000)
})
