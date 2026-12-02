import { STOCK } from '../../config/eregisters'
import { DataTable, Donut, LineChart } from '../charts'
import { Kpi, monthPers, PageHead } from '../common'
import { fint, fmt } from '../format'
import { NeedsDistrict, Panel } from '../Layout'
import { useStore } from '../store'

export function Treatment() {
    const { eng, ds, st, CUR, M, select } = useStore()
    const u = st.unit
    const p = eng.patients(u, CUR)
    const s = eng.stock(u, CUR)
    const pers = monthPers(M)
    const under = eng.underDispensed(u, CUR)
    const mix = p ? eng.medicineMix(u, CUR) : []
    const facs = eng.facilities(u)
    const stockRows = facs
        .map((f) => {
            let months = 0
            const d = { al: 0, art: 0, rdt: 0 }
            for (const m of CUR.months) {
                const v = ds.stock[f]?.[m]
                if (!v) continue
                months++
                d.al += v.al_out || 0
                d.art += v.art_out || 0
                d.rdt += v.rdt_out || 0
            }
            return { f, months, ...d }
        })
        .filter((r) => r.months > 0)
        .sort((a, b) => b.al + b.rdt + b.art - (a.al + a.rdt + a.art) || ds.units[a.f].name.localeCompare(ds.units[b.f].name))
    return (
        <div className="page">
            <PageHead title="Treatment & stock" lede="Antimalarials recorded on the same clinic visit as a positive test, and stock-outs reported in HMIS 105. A recorded medicine shows what was entered, not that it was taken." />
            <div className="kpis">
                <Kpi label="Antimalarial recorded" value={p?.treatedPct != null ? `${fmt(p.treatedPct)}%` : '—'} sub={p ? `${fint(p.treated)} of ${fint(p.encounters)} positive visits` : 'open a district'} />
                <Kpi label="Artemether/lumefantrine (AL)" value={p?.alPct != null ? `${fmt(p.alPct)}%` : '—'} sub="of positive visits" />
                <Kpi label="Given less than prescribed" value={under.both ? `${fmt((100 * under.less) / under.both)}%` : '—'} sub={under.both ? `${fint(under.less)} of ${fint(under.both)} records with both quantities` : 'quantities not recorded'} />
                <Kpi label="Facilities with AL stock-outs" value={s.reporting ? fint(s.out.al) : '—'} sub={s.reporting ? `of ${fint(s.reporting)} reporting stock` : 'no stock reports'} />
                <Kpi label="Facilities with RDT stock-outs" value={s.reporting ? fint(s.out.rdt) : '—'} sub={s.reporting ? `of ${fint(s.reporting)} reporting stock` : 'no stock reports'} />
            </div>
            {!p ? (
                <NeedsDistrict />
            ) : (
                <div className="grid3 g-two">
                    <Panel title="Antimalarial recorded, by month" sub="% of positive visits" name="Antimalarial recorded by month">
                        <LineChart
                            pers={pers}
                            series={[
                                { name: 'Any antimalarial', vals: pers.map((x) => eng.patients(u, x)?.treatedPct ?? null) },
                                { name: 'AL', vals: pers.map((x) => eng.patients(u, x)?.alPct ?? null) },
                            ]}
                            selected={CUR.months}
                            unit="%"
                            aria="Antimalarial recorded by month"
                            h={230}
                        />
                        <div className="legend">
                            <span><i style={{ background: 'var(--s1)' }} />Any antimalarial</span>
                            <span><i style={{ background: 'var(--s2)' }} />AL</span>
                        </div>
                    </Panel>
                    <Panel title="Antimalarials given" sub="all records in the period" name="Antimalarials given">
                        {mix.length ? <Donut items={mix} aria="Antimalarials given" center={{ big: fint(mix.reduce((a, b) => a + b.n, 0)), small: 'records' }} /> : <p className="muted">No antimalarial records.</p>}
                    </Panel>
                </div>
            )}
            <Panel title="Stock-out days reported in HMIS 105" sub={`${fint(stockRows.length)} facilities reported · click a name to open it`} name="Stock-out days">
                {stockRows.length ? (
                    <DataTable
                        head={['Health facility', 'Months reported', `${STOCK.al.label}`, `${STOCK.rdt.label}`, `${STOCK.artesunate.label}`]}
                        num={[1, 2, 3, 4]}
                        rows={stockRows.map((r) => [<span className="click" onClick={() => select(r.f)}>{ds.units[r.f].name}</span>, r.months, r.al, r.rdt, r.art])}
                    />
                ) : (
                    <p className="muted">No HMIS 105 stock reports for this place and period.</p>
                )}
                <p className="note">Days out of stock summed over the months reported. Facilities that did not report are not listed: missing reports are not counted as "in stock".</p>
            </Panel>
        </div>
    )
}
