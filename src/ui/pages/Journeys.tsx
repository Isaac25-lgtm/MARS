// Patient journeys: every visit, malaria test and medicine of a patient who tested positive again, in date order.
// Anonymous IDs in the proof of concept; names appear only when identified display is switched on (MoH hosting) and
// eRegisters allows the signed-in account to see them.
import { useDataEngine } from '@dhis2/app-runtime'
import { useEffect, useMemo, useState } from 'react'
import { ANTIMALARIALS, classifyResult, DE, MALARIA_DIAGNOSES, MALARIA_TESTS, MEDICINE_OPTION_SET, patientLink, PERSON_ATTRIBUTES, PROGRAM, STAGES } from '../../config/eregisters'
import { loadJourney } from '../../data/loader'
import { anonId, type RawEvent } from '../../data/transform'
import { REPEAT } from '../../engine/engine'
import { daysBetween, dayLabel } from '../../engine/periods'
import { Caution, PageHead, TestFilterSelect } from '../common'
import { fint } from '../format'
import { matchesTest, SUSPECTED_DEF, testFilterCounts } from '../insights'
import { NeedsDistrict, Panel } from '../Layout'
import { useStore } from '../store'

const medNames = new Map<string, string>(Object.entries(ANTIMALARIALS))
const RES: Record<string, string> = { pos: 'Positive', neg: 'Negative', ind: 'Indeterminate', nr: 'No result recorded', unm: 'Other result' }

interface Visit {
    key: string
    d: string
    ou: string
    tests: { m: string; r: string; sp?: string }[]
    meds: { name: string; qty?: string; am: boolean }[]
    malariaDx: string[]
}

function buildVisits(events: (RawEvent & { programStage?: string })[]): Visit[] {
    const by = new Map<string, Visit>()
    const key = (e: RawEvent & { programStage?: string }, dv: Record<string, string | undefined>) => (e.programStage === STAGES.visit ? e.event : dv[DE.parent] || e.event)
    for (const e of events) {
        const dv: Record<string, string | undefined> = {}
        for (const x of e.dataValues || []) dv[x.dataElement] = x.value
        const k = key(e, dv)
        const d = (e.occurredAt || '').slice(0, 10)
        let v = by.get(k)
        if (!v) by.set(k, (v = { key: k, d, ou: e.orgUnit, tests: [], meds: [], malariaDx: [] }))
        if (d && d < v.d) v.d = d
        if (e.programStage === STAGES.visit) {
            v.ou = e.orgUnit
            v.malariaDx = (dv[DE.diagnosis] || '').split(',').map((s) => s.trim()).filter((s) => MALARIA_DIAGNOSES.includes(s))
        } else if (e.programStage === STAGES.lab) {
            const m = MALARIA_TESTS[(dv[DE.testType] || '').trim()]
            if (m) {
                const r = classifyResult(dv[DE.result])
                v.tests.push({ m, r: r.r, sp: r.species })
            }
        } else if (e.programStage === STAGES.medicine) {
            const code = (dv[DE.medicine] || '').trim()
            if (code) v.meds.push({ name: medNames.get(code) || code, qty: dv[DE.qtyGiven], am: !!ANTIMALARIALS[code] })
        }
    }
    return [...by.values()].filter((v) => v.tests.length || v.meds.length || v.malariaDx.length).sort((a, b) => a.d.localeCompare(b.d))
}

export function Journeys() {
    const { eng, ds, st, set, CUR, scope, config } = useStore()
    const u = st.unit
    const p = eng.patients(u, CUR)
    const allPairs = useMemo(() => eng.repeatsIn(u, CUR), [eng, u, CUR])
    const filterCounts = testFilterCounts(allPairs)
    const people = useMemo(() => {
        const m = new Map<string, { p: string; last: string; n: number; ou: string }>()
        for (const r of allPairs.filter((x) => matchesTest(x, st.testFilter))) {
            const x = m.get(r.p)
            m.set(r.p, { p: r.p, last: x && x.last > r.second.d ? x.last : r.second.d, n: (x?.n || 0) + 1, ou: r.second.ou })
        }
        return [...m.values()].sort((a, b) => b.last.localeCompare(a.last))
    }, [allPairs, st.testFilter])
    const [q, setQ] = useState('')
    const shown = people.filter((x) => !q.trim() || anonId(x.p).toLowerCase().includes(q.trim().toLowerCase()) || (ds.units[x.ou]?.name || '').toLowerCase().includes(q.trim().toLowerCase()))
    const sel = st.journey && people.some((x) => x.p === st.journey) ? st.journey : shown[0]?.p || null
    if (!p)
        return (
            <div className="page">
                <PageHead title="Patient journeys" />
                <NeedsDistrict />
            </div>
        )
    return (
        <div className="page">
            <PageHead title="Patient journeys" lede={<>Every visit, malaria test and medicine for patients who tested positive again ({SUSPECTED_DEF.toLowerCase()}).</>}>
                <Caution />
            </PageHead>
            <div className="journeys">
                <Panel title="Patients" sub={`${fint(people.length)} in this place and period`} name="Patients" extra={allPairs.length > 0 ? <TestFilterSelect counts={filterCounts} /> : undefined}>
                    <input className="j-search" placeholder="Search ID or facility…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search patients" />
                    <ul className="j-list">
                        {shown.slice(0, 300).map((x) => (
                            <li key={x.p} className={x.p === sel ? 'on' : ''} onClick={() => set({ journey: x.p })}>
                                <b>{anonId(x.p)}</b>
                                <span>
                                    {ds.units[x.ou]?.name} · last positive {dayLabel(x.last)}
                                    {x.n > 1 ? ` · ${x.n} times` : ''}
                                </span>
                            </li>
                        ))}
                        {!shown.length && <li className="muted">No patients.</li>}
                    </ul>
                </Panel>
                {sel ? <Timeline key={sel} person={sel} identified={config.identified && scope.patients} /> : <Panel title="Journey" name="Journey"><p className="muted">Choose a patient.</p></Panel>}
            </div>
        </div>
    )
}

function Timeline({ person, identified }: { person: string; identified: boolean }) {
    const engine = useDataEngine()
    const { ds } = useStore()
    const [events, setEvents] = useState<(RawEvent & { programStage?: string })[] | null>(null)
    const [who, setWho] = useState<{ name: string; phone?: string } | null>(null)
    const [err, setErr] = useState('')
    useEffect(() => {
        const ac = new AbortController()
        setEvents(null)
        setErr('')
        setWho(null)
        loadJourney(engine as any, person, ac.signal)
            .then(async (evs) => {
                const codes = [...new Set(evs.flatMap((e) => (e.dataValues || []).filter((x) => x.dataElement === DE.medicine).map((x) => String(x.value || '').trim())))].filter((c) => c && !medNames.has(c))
                if (codes.length) {
                    try {
                        const r = await (engine as any).query({ o: { resource: 'options', params: { filter: [`optionSet.id:eq:${MEDICINE_OPTION_SET}`, `code:in:[${codes.join(',')}]`], fields: 'code,name', paging: false } } }, { signal: ac.signal })
                        for (const o of r.o.options || []) medNames.set(o.code, o.name)
                    } catch {
                        /* names stay as product codes */
                    }
                }
                if (!ac.signal.aborted) setEvents(evs)
            })
            .catch((e) => !ac.signal.aborted && setErr(e?.message || 'The journey could not be loaded.'))
        if (identified)
            (engine as any)
                .query({ t: { resource: `tracker/trackedEntities/${person}`, params: { program: PROGRAM, fields: 'attributes[attribute,value]' } } }, { signal: ac.signal })
                .then((r: any) => {
                    const a = Object.fromEntries((r.t.attributes || []).map((x: any) => [x.attribute, x.value]))
                    const name = [a[PERSON_ATTRIBUTES.firstName], a[PERSON_ATTRIBUTES.surname]].filter(Boolean).join(' ')
                    if (name && !ac.signal.aborted) setWho({ name, phone: a[PERSON_ATTRIBUTES.phone] })
                })
                .catch(() => {})
        return () => ac.abort()
    }, [person, engine, identified])
    const visits = events ? buildVisits(events) : []
    let lastPos: string | null = null
    const firstOu = visits[0]?.ou || ''
    return (
        <Panel
            title={who ? `${who.name}${who.phone ? ` · ${who.phone}` : ''}` : anonId(person)}
            sub={identified ? '' : 'anonymous ID'}
            name={`Journey ${anonId(person)}`}
            imageExport={false}
            extra={
                <a className="det no-export" href={patientLink(person, firstOu)} target="_blank" rel="noopener noreferrer">
                    Open in eRegisters ↗
                </a>
            }
        >
            {err && <p className="muted">{err}</p>}
            {!events && !err && <p className="muted">Loading this patient's visits…</p>}
            {events && !visits.length && <p className="muted">No malaria tests or medicines recorded for this patient.</p>}
            <ol className="timeline">
                {visits.map((v) => {
                    const pos = v.tests.some((t) => t.r === 'pos')
                    const gap = pos && lastPos ? daysBetween(lastPos, v.d) : null
                    if (pos) lastPos = v.d
                    const flag = gap != null && gap >= REPEAT.min && gap <= REPEAT.max
                    return (
                        <li key={v.key} className={pos ? 'pos' : ''}>
                            <div className="t-date">{dayLabel(v.d)}</div>
                            <div className="t-body">
                                <div className="t-fac">{ds.units[v.ou]?.name || 'Health facility'}</div>
                                {v.malariaDx.length > 0 && <div>Diagnosis: {v.malariaDx.join(', ')}</div>}
                                {v.tests.map((t, i) => (
                                    <div key={i} className={t.r === 'pos' ? 't-pos' : ''}>
                                        {t.m === 'rdt' ? 'RDT' : t.m === 'bs' ? 'Microscopy (B/s)' : 'PCR'}: <b>{RES[t.r]}</b>
                                        {t.sp ? ` (${t.sp})` : ''}
                                    </div>
                                ))}
                                {v.meds.length > 0 && (
                                    <div className="t-meds">
                                        {v.meds.map((m, i) => (
                                            <span key={i} className={m.am ? 'am' : ''}>
                                                {m.name}
                                                {m.qty ? ` × ${m.qty}` : ''}
                                            </span>
                                        ))}
                                    </div>
                                )}
                                {flag && <div className="t-flag">⚠ Positive again after {gap} days</div>}
                                {gap === 0 && <div className="t-flag dq">Same-day repeat visit: possible double entry</div>}
                            </div>
                        </li>
                    )
                })}
            </ol>
            <p className="note">Highlighted medicines are antimalarials. A recorded medicine shows what was entered, not that it was taken.</p>
        </Panel>
    )
}
