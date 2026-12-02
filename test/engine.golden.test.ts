// Golden test: the TypeScript engine must reproduce, exactly, every figure of the independent Python reference
// (validation/mars_reference.py) on a synthetic dataset. No real data are used.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Engine } from '../src/engine/engine'
import { makeDataset } from './helpers'

const FX = join(__dirname, 'fixtures-synthetic')
const D = JSON.parse(readFileSync(join(FX, 'dataset.json'), 'utf8'))
const G = JSON.parse(readFileSync(join(FX, 'golden.json'), 'utf8'))
const rows = Object.entries<any>(D.units).map(([id, u]) => ({ id, name: u.name, level: u.level, parent: u.parent }))
const E = new Engine(makeDataset(rows, D.tests, D.meds, D.today))
const months = ['202607', '202608', '202609', '202610', '202611']

describe('engine reproduces the Python reference', () => {
    for (const [key, want] of Object.entries<any>(G.results)) {
        it(key, () => {
            const [u, pid] = key.split('|')
            const p = { id: pid, label: pid, months: pid === 'all' ? months : [pid] }
            const t = E.testing(u, p)
            const s = E.patients(u, p)!
            expect({ tests: t.tests, rdt: t.rdt, bs: t.bs, pos: t.pos, neg: t.neg, blankOld: t.blankOld, positivity: t.positivity }).toEqual({
                tests: want.tests, rdt: want.rdt, bs: want.bs, pos: want.pos, neg: want.neg, blankOld: want.blankOld, positivity: want.positivity,
            })
            expect({ encounters: s.encounters, positivePatients: s.positivePatients, suspectedPatients: s.suspectedPatients, suspectedPairs: s.suspectedPairs, treated: s.treated, al: s.al }).toEqual({
                encounters: want.encounters, positivePatients: want.positivePatients, suspectedPatients: want.suspectedPatients, suspectedPairs: want.suspectedPairs, treated: want.treated, al: want.al,
            })
        })
    }
    it('same-day issues and repeat pairs', () => {
        expect(E.sameDay.map((x) => `${x.p}|${x.d}`).sort()).toEqual(G.sameDay)
        expect(E.repeats.length).toBe(G.pairs)
    })
})
