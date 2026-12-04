import { useState } from 'react'
import { DataTable } from '../charts'
import { PageHead } from '../common'
import { fint, fmt } from '../format'
import { Panel } from '../Layout'
import { mapAreas, MapView, METRICS, metricValue, RAG, ragOf, type MapMetric } from '../maps'
import { useStore } from '../store'

export function MapPage() {
    const { eng, ds, st, CUR, select } = useStore()
    const [k, setK] = useState<MapMetric>(() => (eng.patientCoverage(st.unit) === 'none' ? 'positivity' : 'suspected'))
    const { ids, level } = mapAreas(eng, st.unit)
    const m = METRICS[k]
    const rows = ids
        .map((id) => ({ id, v: metricValue(eng, id, CUR, k) }))
        .sort((a, b) => (b.v ?? -1) - (a.v ?? -1))
    const rag = k === 'suspected' ? ragOf(rows.map((r) => r.v)) : null
    return (
        <div className="page">
            <PageHead
                title="Map"
                lede={`By ${level === 'subcounty' ? 'sub-county' : level}, with health facilities as circles. ${rag ? 'Red: most patients positive again; yellow: fewer; green: none' : 'Darker means more, not worse'}. Grey means no data.`}
            />
            <div className="grid3 g-two">
                <Panel
                    title={m.label}
                    name={`Map ${m.label}`}
                    extra={
                        <select className="insel no-export" value={k} onChange={(e) => setK(e.target.value as MapMetric)} aria-label="Map measure">
                            {Object.entries(METRICS).map(([key, x]) => (
                                <option key={key} value={key}>
                                    {x.label}
                                </option>
                            ))}
                        </select>
                    }
                >
                    <MapView metric={k} per={CUR} H={560} />
                </Panel>
                <Panel title="Ranked" sub="same figures as the map" name="Map ranking">
                    <DataTable
                        head={[level === 'facility' ? 'Facility' : level === 'subcounty' ? 'Sub-county' : 'District', m.label]}
                        num={[1]}
                        rows={rows.map((r) => [
                            <span className="click" onClick={() => select(r.id)}>
                                {rag && <i className="rag-dot" style={{ background: RAG[rag(r.v)] }} />}
                                {ds.units[r.id]?.name}
                            </span>,
                            r.v == null ? '—' : m.unit === '%' ? fmt(r.v) : fint(r.v),
                        ])}
                    />
                </Panel>
            </div>
        </div>
    )
}
