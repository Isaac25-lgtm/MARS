// Periods: months from July 2026, quarters of the Uganda financial year (Jul–Sep, Oct–Dec, Jan–Mar, Apr–Jun), all months.
import { FIRST_MONTH } from '../config/eregisters'
import type { Period } from './types'

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const mlab = (m: string): string => `${MON[+m.slice(4) - 1]} ${m.slice(0, 4)}`
export const mshort = (m: string): string => `${MON[+m.slice(4) - 1]} ${m.slice(2, 4)}`
export const monthOf = (day: string): string => day.slice(0, 4) + day.slice(5, 7)

export function monthRange(from: string, to: string): string[] {
    const out: string[] = []
    let y = +from.slice(0, 4)
    let m = +from.slice(4)
    while (y < +to.slice(0, 4) || (y === +to.slice(0, 4) && m <= +to.slice(4))) {
        out.push(`${y}${String(m).padStart(2, '0')}`)
        if (++m > 12) {
            m = 1
            y++
        }
    }
    return out
}

/** MARS reports in Uganda time (East Africa Time, UTC+3, no daylight saving): the reporting day and month do not depend
 *  on the browser's time zone, and the browser and the loader always agree on "today". */
export const KAMPALA_OFFSET_MS = 3 * 3600000
export const kampalaDay = (now = new Date()): string => new Date(now.getTime() + KAMPALA_OFFSET_MS).toISOString().slice(0, 10)

export const reportingTime = (date: Date): string => date.toLocaleString('en-GB', {
    timeZone: 'Africa/Kampala', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
}) + ' EAT'

/** Months from July 2026 to the current month in Uganda time (the current month is partial). */
export function dataMonths(today = new Date()): string[] {
    const cur = kampalaDay(today).slice(0, 4) + kampalaDay(today).slice(5, 7)
    return cur < FIRST_MONTH ? [] : monthRange(FIRST_MONTH, cur)
}

const quarterOf = (m: string) => Math.floor((+m.slice(4) - 1) / 3)

export interface PeriodSets {
    all: Period
    q: Period[]
    m: Period[]
}

export function buildPeriods(M: string[], currentMonth = M[M.length - 1]): PeriodSets {
    const m: Period[] = M.slice()
        .reverse()
        .map((x) => ({ id: x, label: mlab(x) + (x === currentMonth ? ' (to date)' : ''), months: [x], partial: x === currentMonth }))
    const qs = new Map<string, string[]>()
    for (const x of M) {
        const k = `${x.slice(0, 4)}q${quarterOf(x)}`
        qs.set(k, [...(qs.get(k) || []), x])
    }
    const q: Period[] = [...qs.entries()]
        .map(([k, ms]) => {
            const y = k.slice(0, 4)
            const first = quarterOf(ms[0]) * 3
            return {
                id: k,
                label: `${MON[first]}–${MON[first + 2]} ${y}` + (ms.length < 3 || ms.includes(currentMonth) ? ' (to date)' : ''),
                months: ms,
                partial: ms.length < 3 || ms.includes(currentMonth),
            }
        })
        .reverse()
    const all: Period = { id: 'all', label: M.length ? `${mlab(M[0])} – ${mlab(M[M.length - 1])} (all data)` : 'No data', months: M.slice() }
    return { all, q, m }
}

export function customPeriod(M: string[], from: string, to: string): Period {
    const ms = M.filter((x) => x >= from && x <= to)
    const partial = ms.length > 0 && ms[ms.length - 1] === M[M.length - 1]
    return { id: `custom:${from}:${to}`, label: ms.length ? `${mlab(ms[0])} – ${mlab(ms[ms.length - 1])}${partial ? ' (to date)' : ''}` : 'No data', months: ms, partial }
}

/** Whole days between two YYYY-MM-DD dates (b - a). */
export const daysBetween = (a: string, b: string): number => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000)
export const dayLabel = (d: string): string => `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`
