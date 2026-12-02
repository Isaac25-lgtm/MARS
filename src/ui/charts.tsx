// Charts ported from the signed-off mock-up (same geometry, colours and behaviour), as React SVG.
import React, { type ReactNode } from 'react'
import { MON, mlab } from '../engine/periods'
import type { Band, Period } from '../engine/types'
import { bandVar, fint, fmt } from './format'
import { useTip } from './Tip'

export const SER_COL = ['var(--s1)', 'var(--s2)', 'var(--s3)', '#f2a600']

export function nice(max: number, n = 4): { step: number; top: number } {
    const raw = max / n
    const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)))
    const f = raw / mag
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag
    return { step, top: Math.ceil(max / step) * step || step }
}
const ticks = (max: number, step: number) => {
    const out: number[] = []
    for (let v = 0; v <= max + 1e-9; v += step) out.push(+v.toFixed(6))
    return out
}

export function Legend({ names, note = 'shaded = selected period' }: { names: string[]; note?: string }) {
    return (
        <div className="legend">
            {names.map((n, k) => (
                <span key={n}>
                    <i style={{ background: SER_COL[k] }} />
                    {n}
                </span>
            ))}
            {note && <span className="muted">{note}</span>}
        </div>
    )
}

export interface LineSeries {
    name: string
    vals: (number | null)[]
}
export function LineChart(props: {
    pers: (Period & { short: string })[]
    series: LineSeries[]
    selected: string[]
    line?: number
    band?: [number, number]
    label?: string
    unit: string
    w?: number
    h?: number
    aria: string
}) {
    const tip = useTip()
    const { pers, series, selected } = props
    const Wc = props.w || 640
    const H = props.h || 260
    const pad = { l: 40, r: 14, t: 16, b: 30 }
    const n = pers.length
    const vals = series.flatMap((s) => s.vals).filter((v): v is number => v != null)
    const nk = nice(Math.max(props.line || 0, props.band ? props.band[1] : 0, ...vals, 1) * 1.05)
    const max = nk.top
    const x = (i: number) => pad.l + (n === 1 ? (Wc - pad.l - pad.r) / 2 : ((Wc - pad.l - pad.r) * i) / (n - 1))
    const y = (v: number) => H - pad.b - ((H - pad.t - pad.b) * v) / max
    const sel = new Set(selected)
    const colW = n > 1 ? (Wc - pad.l - pad.r) / (n - 1) : 40
    // x labels: spacing from the longest label (≈6.6 px per character at 12 px), never closer than one label width
    const labW = Math.max(40, Math.max(0, ...pers.map((p) => String(p.short).length)) * 6.6 + 14)
    const step = Math.max(1, Math.ceil((n * labW) / (Wc - pad.l - pad.r)))
    const endY: number[] = []
    const unitS = props.unit === '%' ? '%' : ' ' + props.unit
    return (
        <svg viewBox={`0 0 ${Wc} ${H}`} width="100%" role="img" aria-label={props.aria}>
            {pers.map((p, i) =>
                p.months.some((m) => sel.has(m)) ? <rect key={'s' + i} x={x(i) - colW / 2} y={pad.t} width={colW} height={H - pad.t - pad.b} fill="var(--hover)" /> : null
            )}
            {ticks(max, nk.step).map((v) => (
                <g key={'g' + v}>
                    <line x1={pad.l} x2={Wc - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
                    <text x={pad.l - 6} y={y(v) + 4} textAnchor="end">
                        {+v.toFixed(2)}
                    </text>
                </g>
            ))}
            {props.band && (
                <>
                    <rect x={pad.l} y={y(props.band[1])} width={Wc - pad.l - pad.r} height={y(props.band[0]) - y(props.band[1])} fill="var(--band)" />
                    <text x={Wc - pad.r - 4} y={y(props.band[1]) - 4} textAnchor="end" style={{ fill: 'var(--ink)' }}>
                        {props.label}
                    </text>
                </>
            )}
            {props.line != null && (
                <>
                    <line x1={pad.l} x2={Wc - pad.r} y1={y(props.line)} y2={y(props.line)} stroke="var(--ink)" strokeDasharray="5 4" />
                    {props.label && (
                        <text x={Wc - pad.r - 4} y={y(props.line) - 5} textAnchor="end" style={{ fill: 'var(--ink)' }}>
                            {props.label}
                        </text>
                    )}
                </>
            )}
            {pers.map((p, i) =>
                (i % step === 0 && (i === n - 1 || n - 1 - i >= step)) || i === n - 1 ? (
                    <text key={'x' + i} x={x(i)} y={H - 10} textAnchor={n > 1 && i === n - 1 ? 'end' : n > 1 && i === 0 ? 'start' : 'middle'}>
                        {p.short}
                    </text>
                ) : null
            )}
            {series.map((sr, k) => {
                let d = ''
                let pen = false
                sr.vals.forEach((v, i) => {
                    if (v == null) {
                        pen = false
                        return
                    }
                    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
                    pen = true
                })
                const li = sr.vals.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop()
                let ly = 0
                if (li != null && li >= 0 && series.length <= 4) {
                    ly = y(sr.vals[li]!) - 6
                    while (endY.some((e) => Math.abs(e - ly) < 12)) ly += 13
                    endY.push(ly)
                }
                return (
                    <g key={'l' + k}>
                        <path d={d} fill="none" stroke={SER_COL[k]} strokeWidth={k === 0 ? 2.5 : 2} strokeLinejoin="round" strokeLinecap="round" />
                        {sr.vals.map((v, i) =>
                            v != null && (n <= 16 || i === n - 1) ? (
                                <circle key={i} cx={x(i)} cy={y(v)} r={k === 0 ? 3.5 : 2.5} fill={SER_COL[k]} stroke="var(--surface)" strokeWidth={1.5} />
                            ) : null
                        )}
                        {li != null && li >= 0 && series.length <= 4 && (
                            <text x={Math.min(x(li) + 6, Wc - 60)} y={ly} style={{ fill: 'var(--ink)', fontWeight: 600 }}>
                                {fmt(sr.vals[li])}
                            </text>
                        )}
                    </g>
                )
            })}
            {pers.map((p, i) => (
                <rect
                    key={'h' + i}
                    x={x(i) - colW / 2}
                    y={pad.t}
                    width={colW}
                    height={H - pad.t - pad.b}
                    fill="transparent"
                    {...tip(
                        <>
                            <b>{p.label}</b>
                            {series.map((sr, k) => (
                                <div key={k}>
                                    <span style={{ color: SER_COL[k] }}>●</span> {sr.name}: {sr.vals[i] == null ? '—' : fmt(sr.vals[i]) + unitS}
                                </div>
                            ))}
                        </>
                    )}
                />
            ))}
        </svg>
    )
}

export interface BarItem {
    label: string
    value: number | null
    cls?: Band | null
    tip?: ReactNode
    self?: boolean
    onClick?: () => void
}
export function HBars(props: { items: BarItem[]; target?: number; targetLabel?: string; band?: [number, number]; status?: boolean; pct?: boolean; aria: string }) {
    const tip = useTip()
    const W = 620
    const rowH = 20
    const pad = { l: 130, r: 52, t: 20, b: 24 }
    const H = pad.t + pad.b + props.items.length * rowH
    const nk = nice(Math.max(props.target || 0, ...props.items.map((d) => d.value || 0)) * 1.02 || 1)
    const max = nk.top
    const x = (v: number) => pad.l + ((W - pad.l - pad.r) * v) / max
    return (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={props.aria}>
            {ticks(max, nk.step).map((v) => (
                <g key={v}>
                    <line x1={x(v)} x2={x(v)} y1={pad.t} y2={H - pad.b} stroke="var(--grid)" />
                    <text x={x(v)} y={H - 8} textAnchor="middle">
                        {+v.toFixed(2)}
                    </text>
                </g>
            ))}
            {props.band && <rect x={x(props.band[0])} y={pad.t} width={x(props.band[1]) - x(props.band[0])} height={H - pad.t - pad.b} fill="var(--band)" />}
            {props.items.map((d, i) => {
                const yy = pad.t + i * rowH + 3
                const w = d.value == null ? 0 : Math.max(2, x(d.value) - pad.l)
                return (
                    <g key={i} style={{ cursor: d.onClick ? 'pointer' : 'default' }} {...tip(d.tip ?? <b>{d.label}</b>, d.onClick)}>
                        <rect x={0} y={yy - 3} width={W} height={rowH} fill="transparent" />
                        <text x={pad.l - 6} y={yy + 10} textAnchor="end" style={{ fill: 'var(--ink)' }}>
                            {d.label.length > 20 ? d.label.slice(0, 19) + '…' : d.label}
                        </text>
                        <rect x={pad.l} y={yy} width={w} height={rowH - 7} rx={3} fill={props.status ? bandVar(d.cls) : 'var(--s1)'} {...(d.self ? { stroke: 'var(--ink)', strokeWidth: 1.5 } : {})} />
                        <text x={pad.l + w + 4} y={yy + 10}>
                            {d.value == null ? '—' : fmt(d.value) + (props.pct === false ? '' : '%')}
                        </text>
                    </g>
                )
            })}
            {props.target != null && (
                <>
                    <line x1={x(props.target)} x2={x(props.target)} y1={pad.t - 4} y2={H - pad.b} stroke="var(--ink)" strokeDasharray="4 3" />
                    <text x={x(props.target) + 3} y={pad.t - 7} style={{ fill: 'var(--ink)' }}>
                        {props.targetLabel}
                    </text>
                </>
            )}
        </svg>
    )
}

export function VBars({ items, line }: { items: BarItem[]; line?: number }) {
    const tip = useTip()
    const Wc = 560
    const H = 230
    const pad = { l: 34, r: 8, t: 22, b: 26 }
    const n = items.length
    const nk = nice(Math.max(line || 0, ...items.map((i) => i.value || 0)) * 1.08)
    const max = nk.top
    const bw = (Wc - pad.l - pad.r) / n
    const y = (v: number) => H - pad.b - ((H - pad.t - pad.b) * v) / max
    return (
        <svg viewBox={`0 0 ${Wc} ${H}`} width="100%" role="img" aria-label="bars">
            {ticks(max, nk.step).map((v) => (
                <g key={v}>
                    <line x1={pad.l} x2={Wc - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
                    <text x={pad.l - 4} y={y(v) + 4} textAnchor="end">
                        {+v.toFixed(1)}
                    </text>
                </g>
            ))}
            {items.map((it, i) => {
                const x0 = pad.l + i * bw + 6
                const w = bw - 12
                const v = it.value || 0
                return (
                    <g key={i}>
                        <g {...tip(<><b>{it.label}</b><br />{it.value == null ? 'no doses' : fmt(it.value) + '%'}</>)}>
                            <rect x={x0} y={y(v)} width={w} height={Math.max(0, y(0) - y(v))} rx={4} fill={bandVar(it.cls)} />
                            <text x={x0 + w / 2} y={y(v) - 5} textAnchor="middle" style={{ fill: 'var(--ink)', fontWeight: 700 }}>
                                {it.value == null ? '—' : fmt(it.value)}
                            </text>
                        </g>
                        <text x={x0 + w / 2} y={H - 9} textAnchor="middle">
                            {it.label}
                        </text>
                    </g>
                )
            })}
            {line != null && (
                <>
                    <line x1={pad.l} x2={Wc - pad.r} y1={y(line)} y2={y(line)} stroke="var(--ink)" strokeDasharray="5 4" />
                    <text x={Wc - pad.r} y={y(line) - 4} textAnchor="end" style={{ fill: 'var(--ink)' }}>
                        {line}% (provisional)
                    </text>
                </>
            )}
        </svg>
    )
}

/** Stacked monthly counts over the selected months (or the 12 months ending at the period end). */
export function StackedMonths({ months, selected, series, colors, names, missing }: { months: string[]; selected: string[]; series: (number | null)[][]; colors: string[]; names: string[]; missing?: ReadonlySet<string> }) {
    const tip = useTip()
    const W = 620
    const H = 230
    const pad = { l: 44, r: 10, t: 10, b: 26 }
    const sel = new Set(selected)
    const tot = months.map((m, i) => missing?.has(m) ? 0 : series.reduce((a, s) => a + (s[i] ?? 0), 0))
    const nk = nice(Math.max(...tot, 1) * 1.02)
    const max = nk.top
    const bw = (W - pad.l - pad.r) / months.length
    const y = (v: number) => H - pad.b - ((H - pad.t - pad.b) * v) / max
    return (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Monthly counts">
            {ticks(max, nk.step).map((v) => (
                <g key={v}>
                    <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
                    <text x={pad.l - 5} y={y(v) + 4} textAnchor="end">
                        {+v.toFixed(2)}
                    </text>
                </g>
            ))}
            {months.map((m, i) => {
                let acc = 0
                const x0 = pad.l + i * bw + 3
                const w = Math.max(2, bw - 6)
                const on = sel.has(m)
                const unavailable = missing?.has(m) || series.every((s) => s[i] == null)
                return (
                    <g key={m}>
                        <g
                            opacity={on ? 1 : 0.35}
                            {...tip(
                                <>
                                    <b>{mlab(m)}</b>
                                    {unavailable ? <div>Data not available</div> : names.map((n, k) => (
                                        <div key={k}>
                                            {n}: {fint(series[k][i])}
                                        </div>
                                    ))}
                                    {!unavailable && names.length > 1 && <div>Total: {fint(tot[i])}</div>}
                                    {!on && <i>outside selected period</i>}
                                </>
                            )}
                        >
                            <rect x={x0 - 2} y={pad.t} width={w + 4} height={H - pad.t - pad.b} fill="transparent" />
                            {unavailable && <text x={x0 + w / 2} y={H - pad.b - 4} textAnchor="middle">—</text>}
                            {!unavailable && series.map((sr, k) => {
                                const v = sr[i]
                                if (!v) return null
                                const yt = y(acc + v)
                                const yb = y(acc)
                                acc += v
                                return <rect key={k} x={x0} y={yt} width={w} height={Math.max(0, yb - yt - (k < series.length - 1 ? 2 : 0))} fill={colors[k]} rx={k === series.length - 1 ? 3 : 0} />
                            })}
                        </g>
                        {(months.length <= 18 || i % 2 === 0) && (
                            <text x={x0 + w / 2} y={H - 8} textAnchor="middle">
                                {MON[+m.slice(4) - 1]}
                                {m.slice(4) === '01' || i === 0 ? ' ' + m.slice(2, 4) : ''}
                            </text>
                        )}
                    </g>
                )
            })}
        </svg>
    )
}

/** 100% stacked bars by FY quarter. */
export function Composition({ pers, parts, colors, names, selected }: { pers: (Period & { short: string })[]; parts: (number[] | null)[]; colors: string[]; names: string[]; selected: string[] }) {
    const tip = useTip()
    const Wc = 640
    const H = 240
    const pad = { l: 40, r: 10, t: 10, b: 30 }
    const bw = (Wc - pad.l - pad.r) / pers.length
    const sel = new Set(selected)
    const yy = (v: number) => H - pad.b - ((H - pad.t - pad.b) * v) / 100
    return (
        <svg viewBox={`0 0 ${Wc} ${H}`} width="100%" role="img" aria-label="Composition">
            {[0, 25, 50, 75, 100].map((v) => (
                <g key={v}>
                    <line x1={pad.l} x2={Wc - pad.r} y1={yy(v)} y2={yy(v)} stroke="var(--grid)" />
                    <text x={pad.l - 5} y={yy(v) + 4} textAnchor="end">
                        {v}
                    </text>
                </g>
            ))}
            {pers.map((p, i) => {
                const pr = parts[i]
                const tot = pr?.reduce((a, b) => a + b, 0) || 1
                let acc = 0
                const x0 = pad.l + i * bw + 5
                const w = bw - 10
                const on = p.months.some((m) => sel.has(m))
                return (
                    <g key={i}>
                        <g
                            opacity={on ? 1 : 0.55}
                            {...tip(
                                <>
                                    <b>{p.label}</b>
                                    {!pr ? <div>Data not available</div> : names.map((n, k) => (
                                        <div key={k}>
                                            {n}: {fint(pr[k])} ({fmt((100 * pr[k]) / tot)}%)
                                        </div>
                                    ))}
                                </>
                            )}
                        >
                            {!pr && <text x={x0 + w / 2} y={H - pad.b - 4} textAnchor="middle">—</text>}
                            {pr?.map((v, k) => {
                                const h = (100 * v) / tot
                                const yt = yy(acc + h)
                                const yb = yy(acc)
                                acc += h
                                return <rect key={k} x={x0} y={yt} width={w} height={Math.max(0, yb - yt - (k < pr.length - 1 ? 1.5 : 0))} fill={colors[k]} />
                            })}
                        </g>
                        <text x={x0 + w / 2} y={H - 10} textAnchor="middle">
                            {p.short}
                        </text>
                    </g>
                )
            })}
        </svg>
    )
}

export function Spark({ vals }: { vals: (number | null)[] }) {
    const w = 156
    const h = 30
    const v = vals.filter((x): x is number => x != null)
    if (v.length < 2) return null
    const mn = Math.min(...v)
    const mx = Math.max(...v)
    const sx = (i: number) => 2 + ((w - 4) * i) / (vals.length - 1)
    const sy = (x: number) => h - 3 - (h - 6) * (mx === mn ? 0.5 : (x - mn) / (mx - mn))
    let d = ''
    let pen = false
    vals.forEach((x, i) => {
        if (x == null) {
            pen = false
            return
        }
        d += `${pen ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(x).toFixed(1)}`
        pen = true
    })
    return (
        <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} aria-hidden="true">
            <path d={d} fill="none" stroke="#0b0b0b" strokeOpacity=".55" strokeWidth={1.6} />
        </svg>
    )
}

/** Indicator-card trend: shaded area + smoothed line, quarter dots with the latest highlighted, first/last quarter
 *  labels, and the change versus the same quarter a year earlier (green when better, red when worse). Drawn in the card's
 *  text colour (white on green/red/blue cards, black on yellow). */
export function TrendSpark({ vals, labels, unit, lowerBetter, flagged = false, range }: { vals: (number | null)[]; labels: string[]; unit: string; lowerBetter: boolean; flagged?: boolean; range?: [number, number] }) {
    const pts = vals.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null)
    if (pts.length < 2) return null
    const w = 170
    const h = 54
    const top = 13 // room for the value labels
    const mn = Math.min(...pts.map((p) => p.v))
    const mx = Math.max(...pts.map((p) => p.v))
    const pad = (mx - mn) * 0.15 || 1
    const sx = (i: number) => 6 + ((w - 14) * i) / Math.max(1, vals.length - 1)
    const sy = (v: number) => h - 4 - (h - 4 - top) * ((v - (mn - pad)) / (mx + pad - (mn - pad)))
    const vtxt = (v: number) => fmt(v) + (unit === '%' ? '%' : '')
    const xy = pts.map((p) => [sx(p.i), sy(p.v)] as const)
    // smooth path (cardinal-like with gentle tension)
    let d = `M${xy[0][0].toFixed(1)},${xy[0][1].toFixed(1)}`
    for (let k = 1; k < xy.length; k++) {
        const [x0, y0] = xy[k - 1]
        const [x1, y1] = xy[k]
        const cx = (x0 + x1) / 2
        d += ` C${cx.toFixed(1)},${y0.toFixed(1)} ${cx.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`
    }
    const area = `${d} L${xy[xy.length - 1][0].toFixed(1)},${h} L${xy[0][0].toFixed(1)},${h} Z`
    const last = pts[pts.length - 1]
    const yearAgo = pts.find((p) => p.i === last.i - 4)
    const delta = yearAgo ? Math.round((last.v - yearAgo.v) * 10) / 10 : null
    // range indicators (desired band, e.g. C-section 5–15%): better = closer to the band; changes within the band are neutral
    const dist = (v: number) => (!range ? 0 : v < range[0] ? range[0] - v : v > range[1] ? v - range[1] : 0)
    const better =
        flagged || delta == null || delta === 0
            ? null
            : range
              ? dist(last.v) === dist(yearAgo!.v)
                  ? null
                  : dist(last.v) < dist(yearAgo!.v)
              : lowerBetter
                ? delta < 0
                : delta > 0
    const gid = 'tsg' + Math.round(Math.random() * 1e9)
    return (
        <div className="tspark">
            <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} aria-hidden="true">
                <defs>
                    <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="currentColor" stopOpacity=".32" />
                        <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                    </linearGradient>
                </defs>
                <path d={area} fill={`url(#${gid})`} />
                <path d={d} fill="none" stroke="currentColor" strokeOpacity=".9" strokeWidth={2} strokeLinecap="round" />
                {xy.slice(0, -1).map(([x, y], k) => (
                    <circle key={k} cx={x} cy={y} r={1.8} fill="currentColor" fillOpacity=".6">
                        <title>{`${labels[pts[k].i]}: ${vtxt(pts[k].v)}`}</title>
                    </circle>
                ))}
                <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r={5.5} fill="currentColor" fillOpacity=".25" />
                <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r={3.2} fill="currentColor">
                    <title>{`${labels[last.i]}: ${vtxt(last.v)}`}</title>
                </circle>
                <text x={xy[0][0]} y={Math.max(9, xy[0][1] - 6)} textAnchor="start" className="ts-val">
                    {vtxt(pts[0].v)}
                </text>
                <text x={xy[xy.length - 1][0]} y={Math.max(9, xy[xy.length - 1][1] - 7)} textAnchor="end" className="ts-val ts-last">
                    {vtxt(last.v)}
                </text>
            </svg>
            {delta != null && (
                <div className="ts-foot">
                    <span className={`ts-chip ${better ? 'up' : better === false ? 'dn' : ''}`} title={`Change from ${labels[yearAgo!.i]} to ${labels[last.i]}`}>
                        {delta > 0 ? '▲' : delta < 0 ? '▼' : '■'} {Math.abs(delta).toFixed(1)}
                        {unit === '%' ? ' pts' : ''} vs a year ago
                    </span>
                </div>
            )}
            <div className="ts-range">
                Quarterly · {labels[pts[0].i]} → {labels[last.i]}
            </div>
        </div>
    )
}

/** Deck-style horizontal bars: "Label (n)" with the percentage of N at the end of each bar. */
/** Horizontal bars as an HTML table: full labels (they wrap, never truncated), count, % and a bar scaled to the largest
 *  value. `denom` names what the % is of; `hl` highlights rows; rows with `indent` are shown as sub-items. */
export function CountBars({ items, N, color = 'var(--s1)', aria, max, denom, head = 'Category' }: { items: { label: string; n: number; indent?: boolean; strong?: boolean; note?: string }[]; N: number; color?: string; labelW?: number; aria: string; max?: number; denom?: string; head?: string }) {
    const tip = useTip()
    if (N > 0 && N < 5) return <p className="muted">Fewer than 5 records — not shown (small numbers).</p>
    const pcts = items.map((d) => (N ? (100 * d.n) / N : 0))
    const top = max ?? Math.max(1, ...pcts)
    return (
        <table className="cb" aria-label={aria}>
            <thead>
                <tr>
                    <th className="cb-l">{head}</th>
                    <th className="cb-n">n</th>
                    <th className="cb-p">%</th>
                    <th className="cb-b" aria-hidden="true" />
                </tr>
            </thead>
            <tbody>
                {items.map((d, i) => (
                    <tr key={d.label + i} className={(d.indent ? 'cb-sub ' : '') + (d.strong ? 'cb-strong' : '')} {...tip(<><b>{d.label}</b><br />{fint(d.n)} of {fint(N)} ({fmt(pcts[i])}%){d.note ? <><br />{d.note}</> : null}</>)}>
                        <td className="cb-l">{d.label}{d.note ? <span className="cb-note"> {d.note}</span> : null}</td>
                        <td className="cb-n">{fint(d.n)}</td>
                        <td className="cb-p">{fmt(pcts[i])}%</td>
                        <td className="cb-b">
                            <i style={{ width: `${Math.min(100, (100 * pcts[i]) / top)}%`, background: color }} />
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    )
}

/** Grouped vertical bars per category (e.g. FY quarters), one bar per series, optional target line. */
export function GroupedBars({ cats, series, target, targetLabel, aria }: { cats: string[]; series: { name: string; values: (number | null)[]; color: string }[]; target?: number; targetLabel?: string; aria: string }) {
    const tip = useTip()
    const W = 640
    const H = 270
    const pad = { l: 36, r: 10, t: 18, b: 30 }
    const vals = series.flatMap((s) => s.values).filter((v): v is number => v != null)
    const nk = nice(Math.max(target || 0, 100, ...vals) * 1.02)
    const top = nk.top
    const y = (v: number) => H - pad.b - ((H - pad.t - pad.b) * v) / top
    const gw = (W - pad.l - pad.r) / Math.max(1, cats.length)
    const bw = (gw - 16) / Math.max(1, series.length)
    return (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={aria}>
            {ticks(top, nk.step).map((v) => (
                <g key={v}>
                    <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
                    <text x={pad.l - 5} y={y(v) + 4} textAnchor="end" style={{ fontSize: 13 }}>
                        {+v.toFixed(1)}
                    </text>
                </g>
            ))}
            {cats.map((c, i) => (
                <g key={c}>
                    {series.map((s, k) => {
                        const v = s.values[i]
                        const x0 = pad.l + i * gw + 8 + k * bw
                        return (
                            <g key={k} {...tip(<><b>{c}</b><br />{s.name}: {v == null ? '—' : fmt(v) + '%'}</>)}>
                                <rect x={x0} y={v == null ? y(0) : y(v)} width={bw - 2} height={v == null ? 0 : Math.max(0, y(0) - y(v))} fill={s.color} rx={2} />
                                {v != null && cats.length <= 6 && (
                                    <text x={x0 + (bw - 2) / 2} y={y(v) - 4} textAnchor="middle" style={{ fontSize: 12.5, fill: '#111', fontWeight: 700 }}>
                                        {fmt(v)}
                                    </text>
                                )}
                            </g>
                        )
                    })}
                    <text x={pad.l + i * gw + gw / 2} y={H - 8} textAnchor="middle" style={{ fontSize: 14, fill: 'var(--ink)', fontWeight: 600 }}>
                        {c}
                    </text>
                </g>
            ))}
            {target != null && (
                <>
                    <line x1={pad.l} x2={W - pad.r} y1={y(target)} y2={y(target)} stroke="#c0392b" strokeWidth={1.6} strokeDasharray="7 5" />
                    <text x={W - pad.r - 4} y={y(target) - 5} textAnchor="end" style={{ fill: '#c0392b', fontWeight: 700, fontSize: 13 }}>
                        {targetLabel}
                    </text>
                </>
            )}
        </svg>
    )
}


/** Loading ring: a progress arc filled to `pct`, an accent arc that keeps circling, and the percentage in the middle. */
export function LoadRing({ pct, label, size = 76 }: { pct: number; label?: string; size?: number }) {
    const p = Math.max(0, Math.min(100, Math.round(pct)))
    const r = 30
    const C = 2 * Math.PI * r
    return (
        <div className="load-ring" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label={label || 'Loading'}>
            <svg viewBox="0 0 76 76" width={size} height={size}>
                <circle cx={38} cy={38} r={r} fill="none" stroke="#e3e9f0" strokeWidth={7} />
                <circle cx={38} cy={38} r={r} fill="none" stroke="#1f7a6d" strokeWidth={7} strokeLinecap="round" strokeDasharray={`${(C * p) / 100} ${C}`} transform="rotate(-90 38 38)" style={{ transition: 'stroke-dasharray .35s ease' }} />
                <g className="load-spin">
                    <circle cx={38} cy={38} r={r + 6.5} fill="none" stroke="#d9b25f" strokeWidth={2.6} strokeLinecap="round" strokeDasharray={`${C * 0.22} ${C * 2}`} />
                </g>
                <text x={38} y={43} textAnchor="middle" style={{ fontSize: 16, fontWeight: 800, fill: '#13294b' }}>
                    {p}%
                </text>
            </svg>
            {label && <span className="load-label">{label}</span>}
        </div>
    )
}

/** Distinct categorical palette (fixed order). */
export const PAL = ['#2e5fa8', '#d9822b', '#2f8f5b', '#8e5bb5', '#c0392b', '#4fa3c7', '#b8860b', '#7f8c8d', '#a0522d', '#5d6d7e']

/** Donut chart for parts of a whole (categories must not overlap). Large fixed-size ring + HTML legend with n and %. */
export function Donut({ items, colors = PAL, aria, center, size = 210 }: { items: { label: string; n: number }[]; colors?: string[]; aria: string; center?: { big: string; small: string }; size?: number }) {
    const tip = useTip()
    const total = items.reduce((a, b) => a + b.n, 0)
    if (total > 0 && total < 5) return <p className="muted">Fewer than 5 records — not shown (small numbers).</p>
    const r = 80
    const C = 2 * Math.PI * r
    let off = 0
    return (
        <div className="donut">
            <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-label={aria} style={{ flex: `0 0 ${size}px` }}>
                <circle cx={100} cy={100} r={r} fill="none" stroke="#eef2f6" strokeWidth={34} />
                {total > 0 &&
                    items.map((d, i) => {
                        const len = (C * d.n) / total
                        const seg = (
                            <circle
                                key={d.label}
                                cx={100}
                                cy={100}
                                r={r}
                                fill="none"
                                stroke={colors[i % colors.length]}
                                strokeWidth={34}
                                strokeDasharray={`${Math.max(0, len - (items.length > 1 && len > 3 ? 1.5 : 0))} ${C}`}
                                strokeDashoffset={-off}
                                transform="rotate(-90 100 100)"
                                {...tip(<><b>{d.label}</b><br />{fint(d.n)} of {fint(total)} ({fmt((100 * d.n) / total)}%)</>)}
                            />
                        )
                        off += len
                        return seg
                    })}
                {center && (
                    <>
                        <text x={100} y={100} textAnchor="middle" style={{ fontSize: 30, fontWeight: 800, fill: '#13294b' }}>
                            {center.big}
                        </text>
                        <text x={100} y={122} textAnchor="middle" style={{ fontSize: 13, fill: '#3d4f66' }}>
                            {center.small}
                        </text>
                    </>
                )}
            </svg>
            <table className="donut-leg">
                <tbody>
                    {items.map((d, i) => (
                        <tr key={d.label}>
                            <td>
                                <i style={{ background: colors[i % colors.length] }} />
                            </td>
                            <td className="dl-l">{d.label}</td>
                            <td className="dl-n">{fint(d.n)}</td>
                            <td className="dl-p">{total ? fmt((100 * d.n) / total) : '—'}%</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}

export const TYPE_LABEL: Record<string, string> = { 'Neonatal Death': 'Neonatal deaths', 'Fresh Still Birth': 'Fresh stillbirths', 'Macerated still Birth': 'Macerated stillbirths', 'Type not recorded': 'Type not recorded' }

export interface XTabLike {
    cols: string[]
    colN: Record<string, number>
    rows: { label: string; n: Record<string, number>; total: number; strong?: boolean }[]
}
/** Cross-tabulation table: categories (rows) x columns, each cell "n" and "% of the column", shaded by %. */
export function XTable({ x, head, overlap, colLabel = (c: string) => TYPE_LABEL[c] || c, total = true }: { x: XTabLike; head: string; overlap?: boolean; colLabel?: (c: string) => string; total?: boolean }) {
    const tip = useTip()
    const N = x.cols.reduce((a, c) => a + (x.colN[c] || 0), 0)
    const cell = (n: number, d: number, what: string) => {
        const p = d ? (100 * n) / d : null
        return (
            <>
                <td className="xt-n">{fint(n)}</td>
                <td className="xt-p" style={{ background: p == null || p === 0 ? undefined : `rgba(46,95,168,${Math.min(0.55, 0.05 + (p / 100) * 0.8)})` }} {...tip(<>{what}<br />{fint(n)} of {fint(d)} ({p == null ? '—' : fmt(p)}%)</>)}>
                    {p == null ? '—' : fmt(p) + '%'}
                </td>
            </>
        )
    }
    return (
        <div className="hscroll">
            <table className="xt">
                <thead>
                    <tr>
                        <th rowSpan={2} className="xt-h">
                            {head}
                        </th>
                        {x.cols.map((c) => (
                            <th key={c} colSpan={2}>
                                {colLabel(c)}
                                <span className="xt-cn">n = {fint(x.colN[c] || 0)}</span>
                            </th>
                        ))}
                        {total && (
                            <th colSpan={2}>
                                All reviews<span className="xt-cn">n = {fint(N)}</span>
                            </th>
                        )}
                    </tr>
                    <tr>
                        {[...x.cols, ...(total ? ['_all'] : [])].map((c) => (
                            <React.Fragment key={c}>
                                <th className="xt-sub">n</th>
                                <th className="xt-sub">%</th>
                            </React.Fragment>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {x.rows.map((r) => (
                        <tr key={r.label} className={r.strong ? 'xt-strong' : ''}>
                            <td className="xt-l">{r.label}</td>
                            {x.cols.map((c) => (
                                <React.Fragment key={c}>{cell(r.n[c] || 0, x.colN[c] || 0, `${r.label} — ${colLabel(c)}`)}</React.Fragment>
                            ))}
                            {total && cell(r.total, N, `${r.label} — all reviews`)}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}

/** Plain data table with consistent readable styling. */
export function DataTable({ head, rows, num = [], strongRows = [] }: { head: string[]; rows: (string | number | null | React.ReactNode)[][]; num?: number[]; strongRows?: number[] }) {
    return (
        <div className="hscroll">
            <table className="dt">
                <thead>
                    <tr>
                        {head.map((h, i) => (
                            <th key={i} className={num.includes(i) ? 'r' : ''}>
                                {h}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r, j) => (
                        <tr key={j} className={strongRows.includes(j) ? 'dt-strong' : ''}>
                            {r.map((c, i) => (
                                <td key={i} className={num.includes(i) ? 'r' : ''}>
                                    {typeof c === 'number' ? fint(c) : c ?? '—'}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}
