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

describe('reporting dates in Uganda time', async () => {
    const { kampalaDay, dataMonths, customPeriod } = await import('../src/engine/periods')
    it('the reporting day follows East Africa Time, whatever the browser time zone', () => {
        expect(kampalaDay(new Date('2026-11-30T22:30:00Z'))).toBe('2026-12-01')
        expect(kampalaDay(new Date('2026-11-30T20:59:00Z'))).toBe('2026-11-30')
        expect(dataMonths(new Date('2026-11-30T22:30:00Z')).slice(-1)[0]).toBe('202612')
    })
    it('a custom range that reaches the current month is marked partial', () => {
        const M = ['202607', '202608', '202609']
        expect(customPeriod(M, '202608', '202609')).toMatchObject({ partial: true, label: 'Aug 2026 – Sep 2026 (to date)' })
        expect(customPeriod(M, '202607', '202608').partial).toBe(false)
    })
})

describe('antimalarial codes', async () => {
    const { medicineGroup, ANTIMALARIALS } = await import('../src/config/eregisters')
    it('counts the older DHA-PPQ code still entered by facilities (outside the current option set)', () => {
        const m = toMed({ event: 'M9', trackedEntity: 'TE1', orgUnit: 'F1', occurredAt: '2026-10-12', dataValues: [{ dataElement: 'ZDN18IlfOGh', value: 'M030190701E' }, { dataElement: 'Wx7x4sMAa62', value: 'V1' }] })
        expect(m?.code).toBe('M030190701E')
        expect(medicineGroup('M030190701E')).toBe('Dihydroartemisinin/piperaquine (DHA-PPQ)')
    })
    it('treatment antimalarials are included; prevention-only SP regimens are not', () => {
        for (const code of ['M04A03304A458E', 'M04A03307A464E', 'M04A03505A741E', 'M04A03301A449P']) expect(ANTIMALARIALS[code]).toBeTruthy()
        for (const code of ['M04A03510A753E', 'M04A03509A752E', 'M04A03306A463E']) expect(ANTIMALARIALS[code]).toBeUndefined()
    })
})
