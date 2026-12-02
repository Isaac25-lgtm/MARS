// Maps: districts (bundled boundaries, same IDs as eRegisters) or, inside a loaded district, its sub-counties (from
// eRegisters), with health facilities as points. A neutral colour scale is used: MARS has no approved malaria targets,
// so darker means "more", never "worse". Grey = no data, never zero.
import geometry from '../assets/geometry.json'
import type { Engine } from '../engine/engine'
import type { Period } from '../engine/types'
import { fint, fmt, shortName } from './format'
import { useStore } from './store'
import { useTip } from './Tip'

interface Feature {
    id: string
    type: string
    coordinates: any
}
const GEO = geometry as unknown as { districts: Feature[] }
type Pt = [number, number]

export type MapMetric = 'positivity' | 'pos' | 'tests' | 'suspected'
export const METRICS: Record<MapMetric, { label: string; unit: string; patient?: boolean }> = {
    positivity: { label: 'Malaria test positivity', unit: '%' },
    pos: { label: 'Positive malaria tests', unit: '' },
    tests: { label: 'Malaria tests', unit: '' },
    suspected: { label: 'Patients positive again (7–28 days)', unit: '', patient: true },
}
const PALETTE = ['#e3eef4', '#b4d3e2', '#7fb1cc', '#4a88ad', '#1f5c82']

export function metricValue(eng: Engine, uid: string, per: Period, k: MapMetric): number | null {
    if (k === 'suspected') return eng.patients(uid, per)?.suspectedPatients ?? null
    const t = eng.testing(uid, per)
    if (!t.tests && t.source === 'server' && eng.facilities(uid).every((f) => !eng.ds.counts.tests[f])) return null
    return k === 'positivity' ? t.positivity : k === 'pos' ? t.pos : t.tests
}

function extent(feats: Feature[], pts: Pt[]): [number, number, number, number] {
    let [minx, miny, maxx, maxy] = [999, 999, -999, -999]
    const walk = (c: any): void => {
        if (typeof c[0] === 'number') {
            minx = Math.min(minx, c[0])
            maxx = Math.max(maxx, c[0])
            miny = Math.min(miny, c[1])
            maxy = Math.max(maxy, c[1])
        } else c.forEach(walk)
    }
    feats.forEach((f) => walk(f.coordinates))
    pts.forEach(walk)
    return [minx, miny, maxx, maxy]
}
function projector(ext: [number, number, number, number], W: number, H: number, pad: number) {
    const [minx, miny, maxx, maxy] = ext
    const k = Math.cos(((miny + maxy) / 2) * (Math.PI / 180))
    const sx = Math.max(1e-6, (maxx - minx) * k)
    const sy = Math.max(1e-6, maxy - miny)
    const sc = Math.min((W - 2 * pad) / sx, (H - 2 * pad) / sy)
    const px = (x: number) => pad + (x - minx) * k * sc + (W - 2 * pad - sx * sc) / 2
    const py = (y: number) => pad + (maxy - y) * sc + (H - 2 * pad - sy * sc) / 2
    const path = (c: any): string => (typeof c[0][0] === 'number' ? 'M' + (c as Pt[]).map(([x, y]) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join('L') + 'Z' : (c as any[]).map(path).join(''))
    return { px, py, path }
}
/** Five classes from the values (equal-count breaks), so a handful of places still spread across the scale. */
function classes(vals: number[]): number[] {
    const v = [...vals].sort((a, b) => a - b)
    if (!v.length) return []
    return [1, 2, 3, 4].map((i) => v[Math.min(v.length - 1, Math.floor((i * v.length) / 5))])
}

/** Which areas to draw for the selected place. */
export function mapAreas(eng: Engine, unit: string): { level: 'subcounty' | 'district'; ids: string[]; feats: Feature[] } {
    const ds = eng.ds
    const d = eng.districtOf(unit)
    if (d && ds.patientDistricts.includes(d)) {
        const subs = eng.subunits(d).filter((s) => ds.subcountyShapes[s])
        if (subs.length) return { level: 'subcounty', ids: subs, feats: subs.map((s) => ({ id: s, ...ds.subcountyShapes[s] })) }
    }
    const scope = d ? [d] : Object.values(ds.units).filter((u) => u.level === 3).map((u) => u.id)
    const set = new Set(scope)
    const feats = GEO.districts.filter((f) => set.has(f.id))
    return { level: 'district', ids: feats.map((f) => f.id), feats }
}

export function MapView({ metric, per, H = 460, W = 640, showPoints = true }: { metric: MapMetric; per: Period; H?: number; W?: number; showPoints?: boolean }) {
    const { eng, ds, st, select } = useStore()
    const tip = useTip()
    const { ids, feats, level } = mapAreas(eng, st.unit)
    if (!feats.length) return <p className="muted">No boundaries are available for this place.</p>
    const vals = new Map(ids.map((id) => [id, metricValue(eng, id, per, metric)]))
    const nums = [...vals.values()].filter((v): v is number => v != null)
    const br = classes(nums)
    const colour = (v: number | null) => (v == null ? '#e9ebee' : PALETTE[br.filter((b) => v > b).length])
    const facs = showPoints ? ids.flatMap((id) => eng.facilities(id)).filter((f) => ds.points[f]) : []
    const pts = facs.map((f) => ds.points[f] as Pt)
    const P = projector(extent(feats, pts), W, H, 14)
    const fpos = new Map(facs.map((f) => [f, eng.testing(f, per).pos]))
    const maxPos = Math.max(1, ...fpos.values())
    const m = METRICS[metric]
    const txt = (v: number | null) => (v == null ? 'no data' : m.unit === '%' ? `${fmt(v)}%` : fint(v))
    return (
        <div className="mapwrap">
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${m.label} by ${level}`}>
                {feats.map((f) => {
                    const v = vals.get(f.id) ?? null
                    const name = ds.units[f.id]?.name || ''
                    return (
                        <path
                            key={f.id}
                            d={P.path(f.type === 'Polygon' ? f.coordinates : f.coordinates)}
                            fill={colour(v)}
                            stroke="#fff"
                            strokeWidth={1.2}
                            style={{ cursor: 'pointer' }}
                            {...tip(
                                <>
                                    <b>{name}</b>
                                    <br />
                                    {m.label}: {txt(v)}
                                </>
                            )}
                            onClick={() => select(f.id)}
                        />
                    )
                })}
                {facs.map((f) => {
                    const [x, y] = ds.points[f] as Pt
                    const n = fpos.get(f) || 0
                    return (
                        <circle
                            key={f}
                            cx={P.px(x)}
                            cy={P.py(y)}
                            r={2.5 + 9 * Math.sqrt(n / maxPos)}
                            fill="rgba(217,130,43,.55)"
                            stroke="#a35b12"
                            strokeWidth={0.8}
                            {...tip(
                                <>
                                    <b>{ds.units[f]?.name}</b>
                                    <br />
                                    Positive malaria tests: {fint(n)}
                                </>
                            )}
                            onClick={() => select(f)}
                        />
                    )
                })}
                {feats.length <= 40 &&
                    feats.map((f) => {
                        const c = labelPoint(f.coordinates)
                        return c ? (
                            <text key={'l' + f.id} x={P.px(c[0])} y={P.py(c[1])} textAnchor="middle" className="maplab">
                                {shortName(ds.units[f.id]?.name || '').replace(/ (Sub County|Town Council|Division)$/i, '')}
                            </text>
                        ) : null
                    })}
            </svg>
            <div className="legend">
                {br.length > 0 &&
                    PALETTE.map((c, i) => (
                        <span key={c}>
                            <i style={{ background: c }} />
                            {i === 0 ? `≤ ${txt(br[0])}` : i === PALETTE.length - 1 ? `> ${txt(br[br.length - 1])}` : `${txt(br[i - 1])} – ${txt(br[i])}`}
                        </span>
                    ))}
                <span>
                    <i style={{ background: '#e9ebee' }} />
                    no data
                </span>
                {showPoints && facs.length > 0 && <span className="muted">circles = health facilities, sized by positive tests</span>}
            </div>
        </div>
    )
}

/** A rough label position: the average of the largest ring's points. */
function labelPoint(c: any): Pt | null {
    let best: Pt[] = []
    const walk = (x: any): void => {
        if (typeof x[0][0] === 'number') {
            if (x.length > best.length) best = x
        } else x.forEach(walk)
    }
    try {
        walk(c)
    } catch {
        return null
    }
    if (!best.length) return null
    return [best.reduce((a, p) => a + p[0], 0) / best.length, best.reduce((a, p) => a + p[1], 0) / best.length]
}
