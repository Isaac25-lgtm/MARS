import { useState } from 'react'
import { anonId } from '../../data/transform'
import { REPEAT } from '../../engine/engine'
import { dayLabel } from '../../engine/periods'
import { CountBars, DataTable } from '../charts'
import { Caution, Kpi, PageHead, TestFilterSelect } from '../common'
import { fint, fmt } from '../format'
import { matchesTest, SUSPECTED_DEF, TEST_FILTERS, testFilterCounts } from '../insights'
import { NeedsDistrict, Panel } from '../Layout'
import { useStore } from '../store'

const METHOD: Record<string, string> = { rdt: 'RDT', bs: 'Microscopy', pcr: 'PCR' }
export const methods = (ms: string[]) => ms.map((m) => METHOD[m] || m).join(' + ')

export function Repeats() {
    const { eng, ds, st, CUR, select, openJourney } = useStore()
    const [showAll, setShowAll] = useState(false)
    const u = st.unit
    const p = eng.patients(u, CUR)
    if (!p)
        return (
            <div className="page">
                <PageHead title="Positive again" lede={SUSPECTED_DEF + '.'} />
                <NeedsDistrict />
            </div>
        )
    const pairs = eng.repeatsIn(u, CUR).sort((a, b) => b.second.d.localeCompare(a.second.d))
    const gaps = [
        { label: `${REPEAT.min}–14 days`, n: pairs.filter((r) => r.gap <= 14).length },
        { label: '15–21 days', n: pairs.filter((r) => r.gap >= 15 && r.gap <= 21).length },
        { label: `22–${REPEAT.max} days`, n: pairs.filter((r) => r.gap >= 22).length },
    ]
    const second = [
        { label: 'RDT', n: pairs.filter((r) => r.second.methods.length === 1 && r.second.methods[0] === 'rdt').length },
        { label: 'Microscopy (B/s)', n: pairs.filter((r) => r.second.methods.includes('bs')).length },
        { label: 'PCR', n: pairs.filter((r) => r.second.methods.includes('pcr')).length },
    ].filter((x) => x.n)
    const treatedFirst = pairs.filter((r) => r.first.antimalarial).length
    const subs = eng.subunits(u)
    const byPlace = subs
        .map((id) => ({ id, p: eng.patients(id, CUR) }))
        .filter((x) => x.p && (x.p.positivePatients > 0 || x.p.suspectedPatients > 0))
        .sort((a, b) => (b.p!.suspectedPatients - a.p!.suspectedPatients) || (b.p!.positivePatients - a.p!.positivePatients))
    const filterCounts = testFilterCounts(pairs)
    const shownPairs = pairs.filter((r) => matchesTest(r, st.testFilter))
    const filterLabel = TEST_FILTERS.find((f) => f.id === st.testFilter)?.label || ''
    const list = showAll ? shownPairs : shownPairs.slice(0, 40)
    return (
        <div className="page">
            <PageHead title="Positive again" lede={<>{SUSPECTED_DEF}. Each patient is counted where and when the second positive test happened.</>}>
                <Caution />
            </PageHead>
            <div className="kpis">
                <Kpi label="Patients positive again" value={fint(p.suspectedPatients)} sub={`${fmt(p.suspectedPct)}% of ${fint(p.positivePatients)} people who tested positive`} />
                <Kpi label="Times it happened" value={fint(p.suspectedPairs)} sub="a patient can return more than once" />
                <Kpi label="Antimalarial recorded at the earlier visit" value={pairs.length ? `${fmt((100 * treatedFirst) / pairs.length)}%` : '—'} sub={`${fint(treatedFirst)} of ${fint(pairs.length)}`} />
                <Kpi label="Second test was an RDT" value={pairs.length ? `${fmt((100 * (second.find((x) => x.label === 'RDT')?.n || 0)) / pairs.length)}%` : '—'} sub="RDTs can stay positive after cure" />
            </div>
            <div className="grid3">
                <Panel title="Days between the two positives" name="Days between positives">
                    <CountBars items={gaps} N={pairs.length} aria="Days between the two positive tests" head="Interval" />
                </Panel>
                <Panel title="Test used for the second positive" name="Second test">
                    {second.length ? <CountBars items={second} N={pairs.length} aria="Test used for the second positive" head="Test" /> : <p className="muted">None in this period.</p>}
                </Panel>
                <Panel title="By place" sub="click a name to open it" name="Positive again by place">
                    {byPlace.length ? (
                        <table className="mini-tbl">
                            <thead>
                                <tr>
                                    <th style={{ textAlign: 'left' }}>Place</th>
                                    <th>Positive again</th>
                                    <th>People positive</th>
                                    <th>%</th>
                                </tr>
                            </thead>
                            <tbody>
                                {byPlace.slice(0, 14).map((x) => (
                                    <tr key={x.id}>
                                        <td className="click" style={{ textAlign: 'left' }} onClick={() => select(x.id)}>
                                            {ds.units[x.id].name}
                                        </td>
                                        <td>{fint(x.p!.suspectedPatients)}</td>
                                        <td>{fint(x.p!.positivePatients)}</td>
                                        <td>{fmt(x.p!.suspectedPct)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <p className="muted">No places with positive patients in this period.</p>
                    )}
                </Panel>
            </div>
            <Panel
                title="Patients positive again"
                sub={`${st.testFilter === 'all' ? fint(pairs.length) : `${fint(shownPairs.length)} of ${fint(pairs.length)}`} repeat pairs · newest first · open a journey to see every visit`}
                name="Patients positive again"
                extra={pairs.length > 0 ? <TestFilterSelect counts={filterCounts} /> : undefined}
            >
                {pairs.length === 0 ? (
                    <p className="muted">No patient tested positive again within {REPEAT.min}–{REPEAT.max} days in this place and period.</p>
                ) : shownPairs.length === 0 ? (
                    <p className="muted">No {filterLabel.toLowerCase()} among the patients positive again in this place and period.</p>
                ) : (
                    <>
                        <DataTable
                            head={['Patient', 'Health facility', 'First positive', 'Positive again', 'Days apart', 'Tests', 'Antimalarial at first visit', '']}
                            num={[4]}
                            rows={list.map((r) => [
                                <b>{anonId(r.p)}</b>,
                                ds.units[r.second.ou]?.name + (r.first.ou !== r.second.ou ? ` (first: ${ds.units[r.first.ou]?.name})` : ''),
                                dayLabel(r.first.d),
                                dayLabel(r.second.d),
                                r.gap,
                                `${methods(r.first.methods)} → ${methods(r.second.methods)}`,
                                r.first.antimalarial ? r.first.meds.join(', ') : <span className="muted">not recorded</span>,
                                <button type="button" className="more-btn" onClick={() => openJourney(r.p)}>
                                    Journey →
                                </button>,
                            ])}
                        />
                        {shownPairs.length > 40 && (
                            <button type="button" className="more-btn ghost" onClick={() => setShowAll(!showAll)}>
                                {showAll ? 'Show the newest 40' : `Show all ${fint(shownPairs.length)}`}
                            </button>
                        )}
                    </>
                )}
            </Panel>
        </div>
    )
}
