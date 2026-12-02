// AI client for the hosted build. The provider key lives only in the gateway (a Cloudflare secret); these calls go to the
// same origin with the user's eRegisters session. Only verified aggregate facts are sent, never patient details or IDs.
// If the gateway has no AI configured, every call reports "not available" and MARS keeps its rule-based text.

let status: Promise<boolean> | null = null
export function aiAvailable(): Promise<boolean> {
    if (!status)
        status = fetch('/ai/status', { credentials: 'same-origin' })
            .then((r) => (r.ok ? r.json() : { enabled: false }))
            .then((j) => !!j.enabled)
            .catch(() => false)
    return status
}

async function post<T>(path: string, body: unknown): Promise<T> {
    const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || (j as { error?: string }).error) throw new Error((j as { error?: string }).error || `AI request failed (${r.status})`)
    return j as T
}

/** Rewrite rule-based findings as short insights (each quantitative bullet must be a fact reference). */
export const insightsAI = (facts: string[], unit: string, period: string) => post<{ bullets: string[] }>('/ai/insights', { facts, unit, period })

/** Ask MARS: answer a question from verified facts only. */
export const askAI = (question: string, facts: string[], unit: string, period: string) => post<{ answer: string[] }>('/ai/ask', { question, facts, unit, period })
