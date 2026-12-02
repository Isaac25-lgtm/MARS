import type { Band } from '../engine/types'

export const fmt = (v: number | null | undefined, d = 1): string =>
    v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d })
export const fint = (v: number | null | undefined): string => (v == null || !Number.isFinite(Number(v)) ? '—' : Math.round(v).toLocaleString('en-GB'))
export const clsName: Record<string, string> = { G: 'Green', Y: 'Yellow', R: 'Red', B: 'Blue — data quality', N: 'No data' }
export const bandVar = (b: Band | null | undefined): string => `var(--${({ G: 'good', Y: 'warn', R: 'crit', B: 'dq' } as Record<string, string>)[b || 'N'] || 'na'})`
export const shortName = (n: string): string => n.replace(/ District$/, '').replace(/ region$/, '')
export const unitTxt = (u: string): string => (u === '%' ? '%' : ` ${u}`)
