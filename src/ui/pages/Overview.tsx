import { StackedMonths, LineChart } from '../charts'
import { Caution, Findings, Kpi, monthPers, PageHead } from '../common'
import { fint, fmt } from '../format'
import { findings, SUSPECTED_DEF, topFacilities } from '../insights'
import { Panel, SourceNote } from '../Layout'
import { MapView } from '../maps'
import { useStore } from '../store'

export function Overview() {
    const { eng, st, CUR, M, select, go } = useStore()
    const u = st.unit
    const t = eng.testing(u, CUR)
    const p = eng.patients(u, CUR)
    const s = eng.stock(u, CUR)
    const pers = monthPers(M)
    const monthly = pers.map((x) => eng.testing(u, x))
    const top = p ? topFacilities(eng, u, CUR, 6) : []
    return (
        <div className="page">
            <PageHead title="Overview" lede="Malaria testing, patients who test positive again, treatment and stock, from eRegisters patient records." />
            <div className="kpis">
                <Kpi label="Malaria tests" value={fint(t.tests)} sub={`${fmt(t.rdtShare)}% RDT · ${fint(t.bs)} microscopy`} page="testing" />
                <Kpi label="Positive tests" value={fint(t.pos)} sub={`${fmt(t.positivity)}% of tests with a result`} page="testing" />
                <Kpi label="People who tested positive" value={p ? fint(p.positivePatients) : '—'} sub={p ? `${fint(p.encounters)} positive visits` : 'open a district'} page="journeys" />
                <Kpi label="Positive again within 7–28 days" value={p ? fint(p.suspectedPatients) : '—'} sub={p ? `${fmt(p.suspectedPct)}% of people who tested positive` : 'open a district'} page="repeats" tip={SUSPECTED_DEF} />
                <Kpi label="Antimalarial recorded" value={p?.treatedPct != null ? `${fmt(p.treatedPct)}%` : '—'} sub={p ? `of positive visits · AL ${fmt(p.alPct)}%` : 'open a district'} page="treatment" />
                <Kpi label="AL stock-outs" value={s.reporters.al ? fint(s.out.al) : '—'} sub={s.reporters.al ? `of ${fint(s.reporters.al)} facilities with valid AL data` : 'AL stock-out figures unavailable'} page="treatment" />
            </div>
            <SourceNote source={t.source} />
            <div className="grid3">
                <Panel title="Malaria tests by month" sub="positive and negative" name="Malaria tests by month" details="testing">
                    <StackedMonths months={M} selected={CUR.months} series={[monthly.map((x) => x.pos), monthly.map((x) => x.neg)]} colors={['#c0392b', '#9fb7cc']} names={['Positive', 'Negative']} />
                    <div className="legend">
                        <span><i style={{ background: '#c0392b' }} />Positive</span>
                        <span><i style={{ background: '#9fb7cc' }} />Negative</span>
                        <span className="muted">shaded = selected period</span>
                    </div>
                </Panel>
                <Panel title="Test positivity by month" sub="%" name="Test positivity by month" details="testing">
                    <LineChart pers={pers} series={[{ name: 'Positivity', vals: monthly.map((x) => x.positivity) }]} selected={CUR.months} unit="%" aria="Malaria test positivity by month" h={230} />
                </Panel>
                <Panel title="Places to look at" sub="most patients positive again" name="Places to look at" details="repeats">
                    {!p ? (
                        <p className="muted">Open a district to see patient-level findings.</p>
                    ) : top.length === 0 ? (
                        <p className="muted">No patient tested positive again within 7–28 days in this place and period.</p>
                    ) : (
                        <table className="mini-tbl">
                            <thead>
                                <tr>
                                    <th style={{ textAlign: 'left' }}>Health facility</th>
                                    <th>Patients</th>
                                </tr>
                            </thead>
                            <tbody>
                                {top.map((f) => (
                                    <tr key={f.id}>
                                        <td className="click" style={{ textAlign: 'left' }} onClick={() => (select(f.id), go('repeats'))}>
                                            {f.name}
                                        </td>
                                        <td>{fint(f.n)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    <Caution />
                </Panel>
            </div>
            <div className="grid3 g-two">
                <Panel title="Key findings" name="Key findings" details="report">
                    <Findings items={findings(eng, u, CUR, M)} />
                </Panel>
                <Panel title="Test positivity by area" name="Positivity map" details="map">
                    <MapView metric="positivity" per={CUR} H={380} />
                </Panel>
            </div>
        </div>
    )
}
