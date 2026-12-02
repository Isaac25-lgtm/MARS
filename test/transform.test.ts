import { describe, expect, it } from 'vitest'
import { classifyResult } from '../src/config/eregisters'
import { anonId, buildUnits, toCounts, toMed, toTest } from '../src/data/transform'

describe('result rule', () => {
    it.each([
        ['Positive', 'pos', undefined],
        ['Negative', 'neg', undefined],
        ['Malaria: Positive – Plasmodium falciparum', 'pos', 'Plasmodium falciparum'],
        ['Malaria: Positive - Mixed infection', 'pos', 'Mixed infection'],
        ['Malaria: Indeterminate / Repeat required', 'ind', undefined],
        ['', 'nr', undefined],
        [null, 'nr', undefined],
        ['Occult Blood: Negative', 'unm', undefined],
    ])('%s -> %s', (raw, r, sp) => {
        expect(classifyResult(raw as any)).toEqual(sp ? { r, species: sp } : { r })
    })
})

const ev = (testType: string, result: string, extra: Record<string, string> = {}) => ({
    event: 'E1', trackedEntity: 'TE1', orgUnit: 'F1', occurredAt: '2026-08-03T10:00:00.000',
    dataValues: [{ dataElement: 'uiTFOkMMwV3', value: testType }, { dataElement: 'yzmgiNZEUCz', value: result }, { dataElement: 'Wx7x4sMAa62', value: 'V1' }, ...Object.entries(extra).map(([dataElement, value]) => ({ dataElement, value }))],
})

describe('records', () => {
    it('a malaria laboratory record becomes a test; other tests are dropped', () => {
        expect(toTest(ev('Malaria Test RDT', 'Positive'))).toEqual({ id: 'E1', p: 'TE1', ou: 'F1', d: '2026-08-03', m: 'rdt', r: 'pos', v: 'V1' })
        expect(toTest(ev('Malaria Test Microscopy Bs', 'Negative'))?.m).toBe('bs')
        expect(toTest(ev('HIV Test', 'Positive'))).toBeNull()
    })
    it('only antimalarial medicines are kept, with quantities', () => {
        const m = toMed({ event: 'M1', trackedEntity: 'TE1', orgUnit: 'F1', occurredAt: '2026-08-03', dataValues: [{ dataElement: 'ZDN18IlfOGh', value: 'M04A03501A730E' }, { dataElement: 'gJuWvi6vOdu', value: '24' }, { dataElement: 'Wx7x4sMAa62', value: 'V1' }] })
        expect(m).toMatchObject({ code: 'M04A03501A730E', qty: 24, qtyRx: null, v: 'V1' })
        expect(toMed({ event: 'M2', trackedEntity: 'TE1', orgUnit: 'F1', occurredAt: '2026-08-03', dataValues: [{ dataElement: 'ZDN18IlfOGh', value: 'M17A15701B337E' }] })).toBeNull()
    })
    it('analytics rows become facility-month counts', () => {
        expect(toCounts({ headers: [{ name: 'ou' }, { name: 'pe' }, { name: 'value' }], rows: [['F1', '202607', '3'], ['F1', '202607', '2'], ['F2', '202608', '1']] })).toEqual({ F1: { '202607': 5 }, F2: { '202608': 1 } })
    })
    it('units get sorted children', () => {
        const u = buildUnits([{ id: 'D', name: 'D', level: 3 }, { id: 'B', name: 'Beta', level: 6, parent: { id: 'D' } }, { id: 'A', name: 'Alpha', level: 6, parent: { id: 'D' } }])
        expect(u.D.children).toEqual(['A', 'B'])
    })
})

describe('anonymous ID', () => {
    it('is stable, short and never contains the eRegisters reference', () => {
        const a = anonId('vR3kZ8pLqT1')
        expect(a).toMatch(/^MARS-[A-Z2-9]{8}$/)
        expect(anonId('vR3kZ8pLqT1')).toBe(a)
        expect(a).not.toContain('vR3k')
        const ids = new Set(Array.from({ length: 20000 }, (_, i) => anonId('TE' + i.toString(36).padStart(9, '0'))))
        expect(ids.size).toBe(20000)
    })
})
