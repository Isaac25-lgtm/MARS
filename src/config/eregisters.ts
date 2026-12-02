// eRegisters (DHIS2 2.43) identifiers, verified against the live server on 2 December 2026.
// Every identifier MARS reads lives here, so a metadata change on eRegisters is a one-file update.
import antimalarialCodes from './antimalarials.json'

export const NATIONAL = 'akV6429SUqu'
/** Data in eRegisters starts with the July 2026 roll-out; earlier months are not loaded. */
export const FIRST_MONTH = '202607'

/** "Medical Registers" tracker programme (tracked entity type: Person). */
export const PROGRAM = 'ueBhWkWll5v'
export const STAGES = {
    visit: 'K2nxbE9ubSs', // Medical Visit
    lab: 'zKGWob5AZKP', // Laboratory Tests
    medicine: 'DA0Yt3V16AN', // Medicines and Supplies
} as const

export const DE = {
    parent: 'Wx7x4sMAa62', // "Parent Event": links lab and medicine records to their clinic visit
    testType: 'uiTFOkMMwV3', // LAB-Type of laboratory Test
    result: 'yzmgiNZEUCz', // LAB-Laboratory test result (one list shared by every lab test)
    medicine: 'ZDN18IlfOGh', // TX-Essential medicine/health supply given (product code)
    qtyGiven: 'gJuWvi6vOdu',
    qtyPrescribed: 'Xp30JeqIjSh',
    notDispensedReason: 'C7YPMRG4eVx',
    diagnosis: 'GdWHQHW4cyT', // Outpatient Diagnosis (multiple option codes)
} as const
export const MEDICINE_OPTION_SET = 'Fm205YyFeRg'
export const MALARIA_DIAGNOSES = ['Malaria', 'Malaria in Pregnancy', 'Cerebral Malaria']

/** Malaria test types (option codes) and the method each one is. */
export const MALARIA_TESTS: Record<string, 'rdt' | 'bs' | 'pcr'> = {
    'Malaria Test RDT': 'rdt',
    'Malaria Test Microscopy Bs': 'bs',
    'Malaria DNA PCR': 'pcr',
}

/**
 * Result rule (agreed 2 Dec 2026). A result means malaria only together with a malaria test type, because the result
 * list is shared with HIV, syphilis and every other laboratory test. Most positives are the plain "Positive" option;
 * a minority carry the species ("Malaria: Positive – Plasmodium falciparum", …).
 */
export type Result = 'pos' | 'neg' | 'ind' | 'nr' | 'unm'
export function classifyResult(raw: string | null | undefined): { r: Result; species?: string } {
    const v = (raw || '').trim()
    if (!v) return { r: 'nr' }
    const n = v.replace(/[–—]/g, '-').toLowerCase()
    if (n === 'positive') return { r: 'pos' }
    if (n === 'negative') return { r: 'neg' }
    const m = n.match(/^malaria: positive - (.+)$/)
    if (m) return { r: 'pos', species: v.replace(/^Malaria: Positive [–—-] /, '') }
    if (n.startsWith('malaria: indeterminate')) return { r: 'ind' }
    return { r: 'unm' }
}

/** Antimalarial medicines (code -> name), taken from the "Essential Medicines and Supplies" option set. */
export const ANTIMALARIALS: Record<string, string> = antimalarialCodes as Record<string, string>
export const isAL = (code: string) => /lumefantrine/i.test(ANTIMALARIALS[code] || '')
export const medicineGroup = (code: string): string => {
    const n = (ANTIMALARIALS[code] || '').toLowerCase()
    if (n.includes('lumefantrine')) return 'Artemether/lumefantrine (AL)'
    if (n.includes('dihydroartemisinin') || n.includes('piperaquine')) return 'Dihydroartemisinin/piperaquine (DHA-PPQ)'
    if (n.includes('artesunate') && (n.includes('injection') || n.includes('rectal'))) return 'Artesunate (severe malaria)'
    if (n.includes('artesunate')) return 'Artesunate combinations'
    if (n.includes('artemether')) return 'Artemether injection'
    if (n.includes('quinine')) return 'Quinine'
    return 'Other antimalarial'
}

/** HMIS 105 (monthly) aggregates used for stock context. */
export const STOCK = {
    al: { consumed: 'RIBMopGoWHl', daysOut: 'pDoc60OZDbH', onHand: 'fy34HLoHa0x', label: 'Artemether/lumefantrine' },
    artesunate: { consumed: 'FNT0AWnEok7', daysOut: 'eSjJv1tjFWu', onHand: 'O3hT4aIhzLi', label: 'Artesunate 60 mg' },
    rdt: { consumed: 'oCtCwUE7utd', daysOut: 'SBbhtV3VJvj', onHand: 'HhhkiZDx1vo', label: 'Malaria RDTs' },
} as const
export const HMIS105 = { confirmed: 'wUDxFVBapIc', opdDataset: 'RtEYsASU7PG', commoditiesDataset: 'VDhwrW9DiC1' } as const

/** Person attributes, requested ONLY when identified display is switched on (MoH hosting). */
export const PERSON_ATTRIBUTES = {
    firstName: 'KSq9EyZ8ZFi',
    surname: 'TWPNbc9O2nK',
    phone: 'hPGgzWsb14m',
    sex: 'bqliZKdUGMX',
    dob: 'Y3DE5CZWySr',
} as const

/**
 * "Open in eRegisters" link. Facility staff use the custom "eregisters" app; until its deep-link format is confirmed
 * with the eRegisters team, the standard DHIS2 Capture link is used. One template, changeable without code changes.
 */
export const EREGISTERS_ORIGIN = 'https://eregisters.health.go.ug'
export const PATIENT_LINK = `${EREGISTERS_ORIGIN}/apps/capture#/enrollment?programId={program}&orgUnitId={orgUnit}&teiId={person}`
export const patientLink = (person: string, orgUnit: string) =>
    PATIENT_LINK.replace('{program}', PROGRAM).replace('{orgUnit}', orgUnit).replace('{person}', person)
