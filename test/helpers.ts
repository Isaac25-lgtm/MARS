import type { Dataset, Med, OrgUnit, Test } from '../src/engine/types'
import { buildUnits } from '../src/data/transform'

export const emptyCounts = () => ({ tests: {}, rdt: {}, bs: {}, pos: {}, neg: {}, visits: {} })

/** A dataset from plain unit rows and records (patient records loaded for every district). */
export function makeDataset(unitRows: { id: string; name: string; level: number; parent?: string | null }[], tests: Test[], meds: Med[] = [], today = '2026-12-02', extra: Partial<Dataset> = {}): Dataset {
    const units: Record<string, OrgUnit> = buildUnits(unitRows.map((u) => ({ id: u.id, name: u.name, level: u.level, parent: u.parent ? { id: u.parent } : null })))
    const root = unitRows.find((u) => !u.parent)!.id
    return {
        months: ['202607', '202608', '202609', '202610', '202611', '202612'], units, root,
        patientDistricts: Object.values(units).filter((u) => u.level === 3).map((u) => u.id),
        tests, meds, counts: emptyCounts(), countsAsOf: null, stock: {}, stockIssues: [], hmis105: {}, points: {}, subcountyShapes: {}, today, ...extra,
    }
}

/** District D with two sub-counties and three facilities. */
export const UNITS = [
    { id: 'D', name: 'District', level: 3, parent: null },
    { id: 'S1', name: 'Sub-county 1', level: 5, parent: 'D' },
    { id: 'S2', name: 'Sub-county 2', level: 5, parent: 'D' },
    { id: 'F1', name: 'Facility 1', level: 6, parent: 'S1' },
    { id: 'F2', name: 'Facility 2', level: 6, parent: 'S1' },
    { id: 'F3', name: 'Facility 3', level: 6, parent: 'S2' },
]

let n = 0
export const test = (p: string, d: string, r: Test['r'], o: Partial<Test> = {}): Test => ({ id: `T${n++}`, p, ou: 'F1', d, m: 'rdt', r, v: `V${n}`, ...o })
export const med = (p: string, d: string, v: string, code = 'M04A03501A730E', o: Partial<Med> = {}): Med => ({ id: `M${n++}`, p, ou: 'F1', d, v, code, qty: 24, qtyRx: 24, ...o })
export const per = (months: string[]) => ({ id: months.join(','), label: months.join(','), months })
