// Data audit rules (owner request, 4 Dec 2026). Each rule is checked for false alarms as well as hits.
import { expect, it } from 'vitest'
import { binomialUpperTail, dataAudit, probableStrength } from '../src/engine/audit'
import { Engine } from '../src/engine/engine'
import { makeDataset, med, per, test, UNITS } from './helpers'

const ALL = per(['202607', '202608', '202609', '202610', '202611', '202612'])
const issue = (a: ReturnType<typeof dataAudit>, id: string) => a!.issues.find((i) => i.id === id)!

it('binomial upper tail matches an independent calculation', () => {
    // reference values from Python math.comb, p = 0.1
    const cases: [number, number, number][] = [[6, 8, 2.341e-5], [5, 50, 0.5688015931709391], [5, 20, 0.04317449528446341], [16, 53, 3.9400924665663e-5], [10, 20, 7.150904021083786e-6], [3, 3, 0.001]]
    for (const [k, n, want] of cases) expect(binomialUpperTail(k, n, 0.1) / want).toBeCloseTo(1, 9)
    expect(binomialUpperTail(0, 10, 0.1)).toBe(1)
    expect(binomialUpperTail(231, 260, 0.1)).toBeLessThan(1e-190)
})

it('flags species entry only when chance is very unlikely, never on small numbers', () => {
    const slides = (ou: string, mal: number, fal: number, d = '2026-08-01') => [
        ...Array.from({ length: mal }, (_, i) => test('M' + ou + i, d, 'pos', { ou, m: 'bs', sp: 'Plasmodium malariae' })),
        ...Array.from({ length: fal }, (_, i) => test('F' + ou + i, d, 'pos', { ou, m: 'bs', sp: 'Plasmodium falciparum' })),
    ]
    // F1: 10 of 20 malariae (chance 7e-6) -> flagged; F2: 5 of 50 (chance 0.57) -> not; F3: 4 of 4 (fewer than 5) -> not
    const eng = new Engine(makeDataset(UNITS, [...slides('F1', 10, 10), ...slides('F2', 5, 45), ...slides('F3', 4, 0)]))
    const a = dataAudit(eng, 'D', ALL)!
    expect([...a.speciesFlagged]).toEqual(['F1'])
    expect(issue(a, 'species').n).toBe(10)
})

it('AL above a full course is an issue; DHA-PPQ above one course is listed separately (chemoprevention exists)', () => {
    const tests = [test('A', '2026-08-01', 'pos', { v: 'V1' }), test('B', '2026-08-01', 'pos', { v: 'V2' }), test('C', '2026-08-01', 'pos', { v: 'V3' }), test('D', '2026-08-01', 'pos', { v: 'V4' })]
    const meds = [
        med('A', '2026-08-01', 'V1', 'M04A03501A730E', { qty: 144, qtyRx: 144 }), // AL 20/120 x 144
        med('B', '2026-08-01', 'V2', 'M04A03501A735E', { qty: 24, qtyRx: 24 }), // AL 80/480 x 24 = 1,920 mg
        med('C', '2026-08-01', 'V3', 'M04A03501A730E', { qty: 24, qtyRx: 24 }), // a correct adult course
        med('D', '2026-08-01', 'V4', 'M04A03507A745E', { qty: 27, qtyRx: 27 }), // DHA-PPQ 40/320 x 27 = 1,080 mg
    ]
    const a = dataAudit(new Engine(makeDataset(UNITS, tests, meds)), 'D', ALL)!
    expect([issue(a, 'overCourse').n, issue(a, 'dhaMulti').n]).toEqual([2, 1])
})

it('looks up a medicine visit test in any loaded month, and separates negative-only from untested visits', () => {
    const tests = [test('A', '2026-07-31', 'pos', { v: 'V1' }), test('B', '2026-08-02', 'neg', { v: 'V2' })]
    const meds = [med('A', '2026-08-01', 'V1'), med('B', '2026-08-02', 'V2'), med('C', '2026-08-03', 'V3'), med('E', '2026-08-03', '', undefined, { v: null })]
    const a = dataAudit(new Engine(makeDataset(UNITS, tests, meds)), 'D', per(['202608']))!
    expect([issue(a, 'noTestVisit').n, issue(a, 'negativeVisit').n, issue(a, 'unlinkedMeds').n]).toEqual([1, 1, 1])
})

it('suggests another strength only when that strength gives a full course, choosing the nearest', () => {
    // 13 kg: 120 mg DHA needed; 3 x 20 mg = 60; 3 x 40/320 = 120 exactly
    expect(probableStrength('M030190701E', 3, 120)).toBe('Dihydroartemisinin/Piperaquine 40/320mg Tablet')
    expect(probableStrength('M030190701E', 6, 120)).toBeNull() // already a full course
    expect(probableStrength('M030190701E', 1, 120)).toBeNull() // no strength fits
    expect(probableStrength('M04A03308A465E', 3, 120)).toBeNull() // quinine: not assessed
})

it('the "no patient at more than one facility" note needs enough positive patients to mean anything', () => {
    const few = new Engine(makeDataset(UNITS, [test('A', '2026-08-01', 'pos')]))
    expect(dataAudit(few, 'D', ALL)!.issues.some((i) => i.id === 'multiFacility')).toBe(false)
})
