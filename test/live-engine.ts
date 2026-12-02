// A minimal stand-in for the DHIS2 App Runtime data engine, for live checks from Node: it sends the same GET requests
// the app sends through the gateway, with basic authentication. Used only by test/live.test.ts on a developer's machine.
import type { DataEngineLike } from '../src/data/loader'

export function fetchEngine(base: string, user: string, pass: string, log: { path: string; ms: number; status: number }[] = []): DataEngineLike {
    const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64')
    return {
        async query(q, opts) {
            const out: Record<string, unknown> = {}
            for (const [k, { resource, params }] of Object.entries(q)) {
                const u = new URL(`${base}/api/${resource}`)
                for (const [pk, pv] of Object.entries(params || {})) {
                    if (pv == null) continue
                    for (const v of Array.isArray(pv) ? pv : [pv]) u.searchParams.append(pk, String(v))
                }
                const t = Date.now()
                const r = await fetch(u, { headers: { authorization: auth, accept: 'application/json' }, signal: opts?.signal })
                log.push({ path: resource, ms: Date.now() - t, status: r.status })
                if (!r.ok) throw Object.assign(new Error(`${resource}: HTTP ${r.status}`), { details: { httpStatusCode: r.status } })
                out[k] = await r.json()
            }
            return out
        },
    }
}
